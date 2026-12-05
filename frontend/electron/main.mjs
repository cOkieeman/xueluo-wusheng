import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  net,
  protocol,
  safeStorage,
  screen,
  shell
} from 'electron';
import {
  loadBuiltinProfiles,
  resolveBuiltinProfile,
  toPublicBuiltinStatus,
  toSaveModelConfigInput
} from '../server/builtinModelLoader.mjs';
import {
  collectSqliteCampaignDiagnostics,
  redactSecrets
} from '../server/diagnosticsCollector.mjs';
import { fetchAvailableModels } from '../server/modelListFetcher.mjs';

// Capture main-process engine warnings/errors (redacted) for playtest diagnostic log exports
const hostConsoleLogs = [];
const origMainWarn = console.warn.bind(console);
const origMainError = console.error.bind(console);
function pushHostLog(level, args) {
  const msg = redactSecrets(
    args
      .map((a) => (typeof a === 'string' ? a : a instanceof Error ? `${a.name}: ${a.message}` : String(a)))
      .join(' ')
  );
  hostConsoleLogs.push({ at: new Date().toISOString(), level, message: msg });
  if (hostConsoleLogs.length > 200) hostConsoleLogs.splice(0, hostConsoleLogs.length - 200);
}
console.warn = (...args) => {
  origMainWarn(...args);
  pushHostLog('warn', args);
};
console.error = (...args) => {
  origMainError(...args);
  pushHostLog('error', args);
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendRoot, '..');

const dataDir = app.isPackaged
  ? path.join(app.getPath('userData'), 'xueluo-data')
  : path.join(frontendRoot, '.local-data');
const dbPath = path.join(dataDir, 'xueluo.sqlite');
const secretsPath = path.join(dataDir, 'secrets.dpapi.json');
const legacySecretsPath = path.join(dataDir, 'secrets.json');
const windowStatePath = path.join(dataDir, 'window-state.json');

// One-time seamless migration when switching from dev `.cmd` launch to packaged `.exe` on this PC
if (app.isPackaged && !fs.existsSync(dbPath)) {
  const devDataDir = path.resolve(process.execPath, '..', '..', '..', '.local-data');
  if (fs.existsSync(path.join(devDataDir, 'xueluo.sqlite'))) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      for (const fname of ['xueluo.sqlite', 'secrets.dpapi.json', 'secrets.json', 'window-state.json']) {
        const src = path.join(devDataDir, fname);
        const dst = path.join(dataDir, fname);
        if (fs.existsSync(src) && !fs.existsSync(dst)) {
          fs.copyFileSync(src, dst);
        }
      }
    } catch {
      // non-fatal: starts clean if copy fails
    }
  }
}
const storyRoot = app.isPackaged
  ? path.join(process.resourcesPath, '哀鸿·雪落无声_v20.0')
  : path.join(repoRoot, '哀鸿·雪落无声_v20.0');
const engineBundlePath = path.join(frontendRoot, 'dist-electron', 'engine.mjs');
const distRoot = path.join(frontendRoot, 'dist');
const appIconPath = path.join(__dirname, 'icon.png');

const ALLOWED_RPC_METHODS = new Set([
  'listCampaigns',
  'createCampaign',
  'renameCampaign',
  'deleteCampaign',
  'createCheckpointCampaign',
  'getPlayerState',
  'getHistory',
  'getTurn',
  'listBranches',
  'submitCommand',
  'recordCgExposure',
  'saveReadingCursor',
  'exportSaveArchive',
  'importSaveArchive',
  'exportNovelMarkdown',
  'getModelConfig',
  'saveModelConfig',
  'testModelConnection'
]);

function toSqlParams(params = []) {
  return params.map((value) => {
    if (
      value === null ||
      typeof value === 'number' ||
      typeof value === 'string' ||
      typeof value === 'bigint' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    throw new TypeError(`Unsupported SQLite parameter type: ${typeof value}`);
  });
}

class ElectronSqliteDriver {
  constructor(filePath) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.tail = Promise.resolve();
  }

  serialize(work) {
    const prev = this.tail;
    let release;
    this.tail = new Promise((r) => {
      release = r;
    });
    return prev.then(async () => {
      try {
        return await work();
      } finally {
        release();
      }
    });
  }

  rawTx() {
    return {
      exec: async (sql) => {
        this.db.exec(sql);
      },
      run: async (sql, params) => {
        const res = this.db.prepare(sql).run(...toSqlParams(params));
        return {
          changes: Number(res.changes),
          lastInsertRowid:
            typeof res.lastInsertRowid === 'bigint'
              ? res.lastInsertRowid.toString()
              : res.lastInsertRowid
        };
      },
      query: async (sql, params) => this.db.prepare(sql).all(...toSqlParams(params))
    };
  }

  exec(sql) {
    return this.serialize(() => this.rawTx().exec(sql));
  }

  run(sql, params) {
    return this.serialize(() => this.rawTx().run(sql, params));
  }

  query(sql, params) {
    return this.serialize(() => this.rawTx().query(sql, params));
  }

  transaction(fn) {
    return this.serialize(async () => {
      this.db.exec('BEGIN IMMEDIATE');
      let committed = false;
      try {
        const result = await fn(this.rawTx());
        this.db.exec('COMMIT');
        committed = true;
        return result;
      } finally {
        if (!committed) {
          this.db.exec('ROLLBACK');
        }
      }
    });
  }

  close() {
    this.db.close();
  }
}

/**
 * OS-encrypted SecretStore backed by Electron safeStorage (Windows DPAPI / macOS Keychain).
 */
class DesktopSecretStore {
  constructor(filePath, fallbackPath) {
    this.filePath = filePath;
    this.fallbackPath = fallbackPath;
    this.cache = null;
  }

  async load() {
    if (this.cache) return this.cache;
    try {
      const raw = await fsp.readFile(this.filePath, 'utf8');
      this.cache = JSON.parse(raw);
    } catch {
      // One-time import from dev plain file if present
      try {
        const legacy = JSON.parse(await fsp.readFile(this.fallbackPath, 'utf8'));
        this.cache = {};
        for (const [k, v] of Object.entries(legacy)) {
          if (typeof v === 'string') {
            this.cache[k] = this.seal(v);
          }
        }
        await this.flush();
      } catch {
        this.cache = {};
      }
    }
    return this.cache;
  }

  seal(plain) {
    if (safeStorage.isEncryptionAvailable()) {
      return { enc: 'dpapi', v: safeStorage.encryptString(plain).toString('base64') };
    }
    return { enc: 'plain', v: plain };
  }

  unseal(entry) {
    if (!entry) return null;
    if (typeof entry === 'string') return entry;
    if (entry.enc === 'dpapi' && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(entry.v, 'base64'));
    }
    return typeof entry.v === 'string' ? entry.v : null;
  }

  async flush() {
    await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
    await fsp.writeFile(this.filePath, JSON.stringify(this.cache ?? {}, null, 2), {
      encoding: 'utf8',
      mode: 0o600
    });
  }

  async get(key) {
    const map = await this.load();
    try {
      return this.unseal(map[key]);
    } catch {
      return null;
    }
  }

  async set(key, value) {
    const map = await this.load();
    map[key] = this.seal(value);
    await this.flush();
  }

  async delete(key) {
    const map = await this.load();
    delete map[key];
    await this.flush();
  }
}

const nativeHttpTransport = {
  async request(req) {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      signal: req.signal
    });
    const headers = {};
    res.headers.forEach((v, k) => {
      headers[k] = v;
    });
    const text = await res.text();
    return { status: res.status, headers, text };
  }
};

function createReadOnlyStoryLoader(root) {
  const safePath = (rel) => {
    const resolved = path.resolve(root, rel);
    if (!resolved.startsWith(path.resolve(root) + path.sep)) {
      throw new Error('STORY_PATH_OUT_OF_BOUNDS');
    }
    return resolved;
  };
  return {
    readText: (rel) => fsp.readFile(safePath(rel), 'utf8'),
    readBytes: async (rel) => {
      const buf = await fsp.readFile(safePath(rel));
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
  };
}

let sqliteDriver = null;
let secretStoreInstance = null;
let runtime = null;
let mainWindow = null;
const activeSubscriptions = new Map();

function getSecretStore() {
  if (!secretStoreInstance) {
    secretStoreInstance = new DesktopSecretStore(secretsPath, legacySecretsPath);
  }
  return secretStoreInstance;
}

async function ensureRuntime() {
  if (runtime) return runtime;
  if (!fs.existsSync(engineBundlePath)) {
    throw new Error('Engine bundle missing. Run `npm run build:engine` first.');
  }
  const mod = await import(pathToFileURL(engineBundlePath).href);
  sqliteDriver = new ElectronSqliteDriver(dbPath);
  runtime = await mod.createDevelopmentGameRuntime({
    sqlite: sqliteDriver,
    http: nativeHttpTransport,
    secrets: getSecretStore(),
    storySource: createReadOnlyStoryLoader(storyRoot)
  });

  // Auto-activate default built-in experience model on first launch when no API key is saved yet
  const builtin = resolveBuiltinProfile(loadBuiltinProfiles(frontendRoot));
  if (builtin) {
    try {
      const current = await runtime.getModelConfig();
      if (!current?.has_api_key) {
        await runtime.saveModelConfig(toSaveModelConfigInput(builtin));
        console.log('[xueluo-desktop] auto-activated built-in model:', builtin.label);
      }
    } catch (err) {
      console.warn('[xueluo-desktop] built-in auto-activation skipped:', err?.message || err);
    }
  }
  return runtime;
}

function getWinState(win) {
  return {
    maximized: win.isMaximized(),
    alwaysOnTop: win.isAlwaysOnTop()
  };
}

function broadcastWinState(win) {
  if (!win.isDestroyed()) {
    win.webContents.send('xueluo:win:state-changed', getWinState(win));
  }
}

function loadSavedWindowBounds() {
  const fallback = { width: 1360, height: 860, maximized: false };
  try {
    const raw = fs.readFileSync(windowStatePath, 'utf8');
    const saved = JSON.parse(raw);
    const width = Math.max(980, Number(saved.width) || fallback.width);
    const height = Math.max(660, Number(saved.height) || fallback.height);
    const x = typeof saved.x === 'number' ? saved.x : undefined;
    const y = typeof saved.y === 'number' ? saved.y : undefined;
    const maximized = Boolean(saved.maximized);

    if (typeof x === 'number' && typeof y === 'number') {
      const display = screen.getDisplayMatching({ x, y, width, height });
      const wa = display.workArea;
      const clampedW = Math.min(width, wa.width);
      const clampedH = Math.min(height, wa.height);
      const clampedX = Math.max(wa.x, Math.min(x, wa.x + wa.width - clampedW));
      const clampedY = Math.max(wa.y, Math.min(y, wa.y + wa.height - clampedH));
      return { x: clampedX, y: clampedY, width: clampedW, height: clampedH, maximized };
    }
    return { width, height, maximized };
  } catch {
    return fallback;
  }
}

function saveWindowBounds(win) {
  if (!win || win.isDestroyed()) return;
  try {
    fs.mkdirSync(path.dirname(windowStatePath), { recursive: true });
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      windowStatePath,
      JSON.stringify(
        {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
          maximized
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // ignore bounds persistence error
  }
}

function createMainWindow() {
  Menu.setApplicationMenu(null);

  const savedBounds = loadSavedWindowBounds();
  const hasPosition = typeof savedBounds.x === 'number' && typeof savedBounds.y === 'number';

  const win = new BrowserWindow({
    x: savedBounds.x,
    y: savedBounds.y,
    width: savedBounds.width,
    height: savedBounds.height,
    minWidth: 980,
    minHeight: 660,
    title: '哀鸿 · 雪落无声',
    icon: fs.existsSync(appIconPath) ? appIconPath : undefined,
    frame: false,
    backgroundColor: '#15231B',
    autoHideMenuBar: true,
    show: false,
    center: !hasPosition,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (savedBounds.maximized) {
    win.maximize();
  }

  let saveBoundsTimer = null;
  const scheduleBoundsSave = () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => saveWindowBounds(win), 350);
  };
  win.on('resize', scheduleBoundsSave);
  win.on('move', scheduleBoundsSave);
  win.on('close', () => saveWindowBounds(win));

  // Clean Chinese native right-click context menu for reader selection & text inputs
  win.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: '剪切', role: 'cut', enabled: params.editFlags.canCut },
        { label: '复制', role: 'copy', enabled: params.editFlags.canCopy },
        { label: '粘贴', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: '全选', role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push(
        { label: '复制', role: 'copy' },
        { label: '全选', role: 'selectAll' }
      );
    }
    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: win });
    }
  });

  let windowShown = false;
  const revealWindow = () => {
    if (windowShown || win.isDestroyed()) return;
    windowShown = true;
    win.show();
    win.focus();
  };

  win.once('ready-to-show', () => {
    console.log('[xueluo-desktop] window ready-to-show');
    revealWindow();
  });

  // Safety fallback in case ready-to-show is delayed on headless/slow GPU
  setTimeout(revealWindow, 1800);

  win.webContents.on('did-fail-load', (_event, errorCode, errorDesc, validatedURL) => {
    console.error('[xueluo-desktop] did-fail-load:', errorCode, errorDesc, validatedURL);
  });

  win.webContents.on('did-finish-load', () => {
    console.log('[xueluo-desktop] did-finish-load:', win.webContents.getURL());
  });

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) {
      console.error('[xueluo-renderer]', message);
    }
  });

  win.on('maximize', () => broadcastWinState(win));
  win.on('unmaximize', () => broadcastWinState(win));
  win.on('always-on-top-changed', () => broadcastWinState(win));

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.XUELUO_DEV_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadURL('app://xueluo/index.html');
  }

  mainWindow = win;
}

ipcMain.handle('xueluo:health', async () => {
  try {
    await ensureRuntime();
    return {
      ok: true,
      engine: '@xueluo/engine@0.2.0',
      sqlite_file: app.isPackaged ? dbPath : path.relative(repoRoot, dbPath)
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Engine boot failed'
    };
  }
});

ipcMain.handle('xueluo:rpc', async (_event, method, args = []) => {
  if (!ALLOWED_RPC_METHODS.has(method)) {
    return {
      ok: false,
      error: {
        code: 'UNSUPPORTED_OPERATION',
        retryable: false,
        message: `不支持的方法：${String(method)}`,
        recovery: 'none'
      }
    };
  }
  try {
    const rt = await ensureRuntime();
    if (typeof rt[method] !== 'function') {
      return {
        ok: false,
        error: {
          code: 'UNSUPPORTED_OPERATION',
          retryable: false,
          message: `当前引擎尚未支持方法：${String(method)}`,
          recovery: 'none'
        }
      };
    }
    const data = await rt[method](...(Array.isArray(args) ? args : []));
    return { ok: true, data };
  } catch (err) {
    const detail =
      err && typeof err === 'object' && 'detail' in err
        ? err.detail
        : {
            code: 'STORAGE_ERROR',
            retryable: true,
            message: err instanceof Error ? err.message : '本地引擎调用失败',
            recovery: 'get_player_state'
          };
    return { ok: false, error: detail };
  }
});

ipcMain.handle('xueluo:list-models', async (_event, input = {}) => {
  return fetchAvailableModels({
    provider: input.provider || 'openai_compatible',
    baseUrl: input.base_url || '',
    apiKey: input.api_key,
    secretStore: getSecretStore()
  });
});

ipcMain.handle('xueluo:builtin-status', async () => {
  const profiles = loadBuiltinProfiles(frontendRoot);
  if (profiles.length === 0) return toPublicBuiltinStatus(profiles, null);
  try {
    const rt = await ensureRuntime();
    const cur = await rt.getModelConfig();
    return toPublicBuiltinStatus(profiles, cur);
  } catch {
    return toPublicBuiltinStatus(profiles, null);
  }
});

ipcMain.handle('xueluo:activate-builtin', async (_event, profileId) => {
  const profiles = loadBuiltinProfiles(frontendRoot);
  const builtin = resolveBuiltinProfile(profiles, typeof profileId === 'string' ? profileId : undefined);
  if (!builtin) {
    return {
      ok: false,
      error: {
        code: 'MODEL_NOT_CONFIGURED',
        retryable: false,
        message: '此安装包未内置体验模型，请在「自定义 API」中填写你自己的接口。',
        recovery: 'model_config'
      }
    };
  }
  try {
    const rt = await ensureRuntime();
    const saved = await rt.saveModelConfig(toSaveModelConfigInput(builtin));
    return { ok: true, data: saved };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_ERROR',
        retryable: true,
        message: err instanceof Error ? err.message : '启用内置模型失败',
        recovery: 'none'
      }
    };
  }
});

ipcMain.handle('xueluo:diagnostics:export', async (_event, campaignId) => {
  try {
    await ensureRuntime();
    if (!sqliteDriver) {
      return { ok: false, error: 'SQLite driver not ready' };
    }
    return await collectSqliteCampaignDiagnostics(sqliteDriver, campaignId, hostConsoleLogs);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Diagnostics export failed'
    };
  }
});

ipcMain.handle('xueluo:subscribe', async (event, subId, campaignId, afterCursor) => {
  try {
    const rt = await ensureRuntime();
    const unsub = rt.subscribeEvents(campaignId, Number(afterCursor || 0), (ev) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(`xueluo:event:${subId}`, ev);
      }
    });
    activeSubscriptions.set(subId, unsub);
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle('xueluo:unsubscribe', async (_event, subId) => {
  const unsub = activeSubscriptions.get(subId);
  if (unsub) {
    unsub();
    activeSubscriptions.delete(subId);
  }
  return { ok: true };
});

ipcMain.handle('xueluo:win:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('xueluo:win:toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return getWinState(mainWindow);
});

ipcMain.handle('xueluo:win:close', () => {
  mainWindow?.close();
});

ipcMain.handle('xueluo:win:toggle-pin', () => {
  if (!mainWindow) return;
  mainWindow.setAlwaysOnTop(!mainWindow.isAlwaysOnTop());
  broadcastWinState(mainWindow);
  return getWinState(mainWindow);
});

ipcMain.handle('xueluo:win:state', () => {
  return mainWindow ? getWinState(mainWindow) : { maximized: false, alwaysOnTop: false };
});

ipcMain.handle('xueluo:fs:save-text', async (_event, opts = {}) => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: opts.title || '保存文件',
    defaultPath: opts.defaultName || 'export.txt',
    filters: Array.isArray(opts.filters) ? opts.filters : undefined
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  await fsp.writeFile(result.filePath, String(opts.content ?? ''), 'utf8');
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle('xueluo:fs:save-binary', async (_event, opts = {}) => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: opts.title || '保存图片',
    defaultPath: opts.defaultName || 'xueluo-cg.webp',
    filters: Array.isArray(opts.filters) ? opts.filters : undefined
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  const buf = Buffer.from(String(opts.base64 ?? ''), 'base64');
  await fsp.writeFile(result.filePath, buf);
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle('xueluo:fs:open-text', async (_event, opts = {}) => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || '选择文件',
    properties: ['openFile'],
    filters: Array.isArray(opts.filters) ? opts.filters : undefined
  });
  if (result.canceled || !result.filePaths?.[0]) {
    return { canceled: true };
  }
  const filePath = result.filePaths[0];
  const content = await fsp.readFile(filePath, 'utf8');
  return { canceled: false, filePath, content };
});

ipcMain.handle('xueluo:fs:open-data-folder', async () => {
  await fsp.mkdir(dataDir, { recursive: true });
  await shell.openPath(dataDir);
  return { ok: true, path: dataDir };
});

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    console.log('[xueluo-desktop] app ready, registering app:// protocol');
    protocol.handle('app', (request) => {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      if (!rel || rel.endsWith('/')) rel = 'index.html';
      const target = path.resolve(distRoot, rel);
      const safeTarget =
        target.startsWith(path.resolve(distRoot) + path.sep) || target === path.resolve(distRoot)
          ? target
          : path.join(distRoot, 'index.html');
      return net.fetch(pathToFileURL(safeTarget).toString());
    });

    await ensureRuntime()
      .then(() => console.log('[xueluo-desktop] Codex local SQLite engine ready:', dbPath))
      .catch((err) => {
        console.error('[xueluo-desktop] runtime init warning:', err);
      });
    createMainWindow();
  });

  app.on('window-all-closed', () => {
    for (const unsub of activeSubscriptions.values()) unsub();
    activeSubscriptions.clear();
    sqliteDriver?.close();
    sqliteDriver = null;
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
