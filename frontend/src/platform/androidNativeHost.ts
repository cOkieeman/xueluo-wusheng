import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

/**
 * Local-First Android Native Host Ports for Codex's @xueluo/engine.
 *
 * Implements the exact 4 platform-neutral ports from @xueluo/contracts/ports
 * (`SqliteDriver`, `HttpTransport`, `SecretStore`, `StorySourceLoader`) on top of
 * Capacitor Android plugins so the standalone APK runs 100% locally with zero backend server.
 */

export interface AndroidSqliteTx {
  exec(sql: string): Promise<void>;
  run(
    sql: string,
    params?: unknown[]
  ): Promise<{ changes: number; lastInsertRowid?: string | number }>;
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface AndroidSqliteDriver extends AndroidSqliteTx {
  transaction<T>(fn: (tx: AndroidSqliteTx) => Promise<T>): Promise<T>;
}

export interface AndroidHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AndroidHttpTransport {
  request(
    req: AndroidHttpRequest
  ): Promise<{ status: number; headers: Record<string, string>; text: string }>;
}

export interface AndroidSecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface AndroidStorySourceLoader {
  readText(relPath: string): Promise<string>;
  readBytes?(relPath: string): Promise<Uint8Array>;
}

interface CapacitorSqlitePluginLike {
  createConnection(opts: {
    database: string;
    version: number;
    encrypted: boolean;
    mode: string;
    readonly?: boolean;
  }): Promise<void>;
  open(opts: { database: string; readonly?: boolean }): Promise<void>;
  beginTransaction?(opts: { database: string }): Promise<{ changes?: { changes?: number } }>;
  commitTransaction?(opts: { database: string }): Promise<{ changes?: { changes?: number } }>;
  rollbackTransaction?(opts: { database: string }): Promise<{ changes?: { changes?: number } }>;
  execute(opts: {
    database: string;
    statements: string;
    transaction?: boolean;
  }): Promise<{ changes?: { changes?: number } }>;
  run(opts: {
    database: string;
    statement: string;
    values?: unknown[];
    transaction?: boolean;
  }): Promise<{ changes?: { changes?: number; lastId?: number } }>;
  query(opts: {
    database: string;
    statement: string;
    values?: unknown[];
  }): Promise<{ values?: unknown[] }>;
}

interface CapacitorSecureStoragePluginLike {
  get(opts: { key: string }): Promise<{ value: string }>;
  set(opts: { key: string; value: string }): Promise<{ value: boolean }>;
  remove(opts: { key: string }): Promise<{ value: boolean }>;
}

interface CapacitorPreferencesPluginLike {
  get(opts: { key: string }): Promise<{ value: string | null }>;
  set(opts: { key: string; value: string }): Promise<void>;
  remove(opts: { key: string }): Promise<void>;
}

const registeredPluginCache = new Map<string, unknown>();

function getCapacitorPlugin<T>(name: string): T | null {
  if (!Capacitor.isPluginAvailable(name)) return null;
  if (!registeredPluginCache.has(name)) {
    registeredPluginCache.set(name, registerPlugin<T>(name));
  }
  return registeredPluginCache.get(name) as T;
}

export function isAndroidNativeHostReady(): boolean {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  return Capacitor.isPluginAvailable('CapacitorSQLite');
}

/**
 * Serialized SQLite driver backed by @capacitor-community/sqlite on Android.
 * Ensures single-writer ordering and BEGIN IMMEDIATE / COMMIT / ROLLBACK semantics.
 */
export async function createCapacitorSqliteDriver(
  dbName = 'xueluo_local'
): Promise<AndroidSqliteDriver> {
  const plugin = getCapacitorPlugin<CapacitorSqlitePluginLike>('CapacitorSQLite');
  if (!plugin) {
    throw new Error('CapacitorSQLite plugin is not registered in this Android shell.');
  }

  await plugin.createConnection({
    database: dbName,
    version: 1,
    encrypted: false,
    mode: 'no-encryption',
    readonly: false
  });
  await plugin.open({ database: dbName, readonly: false });
  // Foreign keys are enabled natively on open; PRAGMA journal_mode returns a row so MUST use query() on Android SQLite
  await plugin
    .query({ database: dbName, statement: 'PRAGMA journal_mode = WAL;', values: [] })
    .catch(() => undefined);

  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  const rawTx: AndroidSqliteTx = {
    async exec(sql: string) {
      await plugin.execute({ database: dbName, statements: sql, transaction: false });
    },
    async run(sql: string, params: unknown[] = []) {
      const res = await plugin.run({
        database: dbName,
        statement: sql,
        values: params,
        transaction: false
      });
      return {
        changes: Number(res.changes?.changes ?? 0),
        lastInsertRowid: res.changes?.lastId
      };
    },
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await plugin.query({
        database: dbName,
        statement: sql,
        values: params
      });
      return (res.values ?? []) as T[];
    }
  };

  return {
    exec: (sql) => serialize(() => rawTx.exec(sql)),
    run: (sql, params) => serialize(() => rawTx.run(sql, params)),
    query: <T>(sql: string, params?: unknown[]) => serialize(() => rawTx.query<T>(sql, params)),
    transaction: <T>(fn: (tx: AndroidSqliteTx) => Promise<T>) =>
      serialize(async () => {
        if (typeof plugin.beginTransaction === 'function') {
          await plugin.beginTransaction({ database: dbName });
        } else {
          await rawTx.exec('BEGIN IMMEDIATE');
        }
        let committed = false;
        try {
          const result = await fn(rawTx);
          if (typeof plugin.commitTransaction === 'function') {
            await plugin.commitTransaction({ database: dbName });
          } else {
            await rawTx.exec('COMMIT');
          }
          committed = true;
          return result;
        } finally {
          if (!committed) {
            if (typeof plugin.rollbackTransaction === 'function') {
              await plugin.rollbackTransaction({ database: dbName }).catch(() => undefined);
            } else {
              await rawTx.exec('ROLLBACK').catch(() => undefined);
            }
          }
        }
      })
  };
}

/**
 * CORS-free direct LLM transport powered by CapacitorHttp on Android.
 * Never depends on a relay server; communicates directly from the player's phone to their chosen LLM provider.
 */
export function createCapacitorHttpTransport(): AndroidHttpTransport {
  return {
    async request(req: AndroidHttpRequest) {
      if (req.signal?.aborted) {
        throw new DOMException('Request aborted', 'AbortError');
      }

      const response = await CapacitorHttp.request({
        url: req.url,
        method: req.method,
        headers: req.headers,
        data: req.body,
        connectTimeout: req.timeoutMs ?? 45_000,
        readTimeout: req.timeoutMs ?? 60_000,
        responseType: 'text'
      });

      if (req.signal?.aborted) {
        throw new DOMException('Request aborted', 'AbortError');
      }

      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(response.headers ?? {})) {
        headers[k.toLowerCase()] = String(v);
      }

      const text =
        typeof response.data === 'string'
          ? response.data
          : response.data == null
            ? ''
            : JSON.stringify(response.data);

      return {
        status: response.status,
        headers,
        text
      };
    }
  };
}

/**
 * Device-local SecretStore for Android APK.
 * Uses Android Keystore-backed SecureStoragePlugin when installed, with app-private Preferences fallback.
 */
export function createAndroidSecretStore(): AndroidSecretStore {
  const secure = getCapacitorPlugin<CapacitorSecureStoragePluginLike>('SecureStoragePlugin');
  const prefs = getCapacitorPlugin<CapacitorPreferencesPluginLike>('Preferences');

  return {
    async get(key: string): Promise<string | null> {
      if (secure) {
        try {
          const res = await secure.get({ key });
          return res.value ?? null;
        } catch {
          return null;
        }
      }
      if (prefs) {
        const res = await prefs.get({ key: `sec_${key}` });
        return res.value ?? null;
      }
      return null;
    },
    async set(key: string, value: string): Promise<void> {
      if (secure) {
        await secure.set({ key, value });
        return;
      }
      if (prefs) {
        await prefs.set({ key: `sec_${key}`, value });
      }
    },
    async delete(key: string): Promise<void> {
      if (secure) {
        await secure.remove({ key }).catch(() => undefined);
        return;
      }
      if (prefs) {
        await prefs.remove({ key: `sec_${key}` });
      }
    }
  };
}

/**
 * Read-only story source loader for Android APK private staged assets.
 */
export function createAndroidStorySourceLoader(
  baseAssetPrefix = './xueluo-story/'
): AndroidStorySourceLoader {
  const resolveAssetUrl = (relPath: string): string => {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (clean.includes('..')) {
      throw new Error('STORY_PATH_OUT_OF_BOUNDS');
    }
    return `${baseAssetPrefix}${clean}`;
  };

  return {
    async readText(relPath: string): Promise<string> {
      const res = await fetch(resolveAssetUrl(relPath));
      if (!res.ok) {
        throw new Error(`Story asset unreadable (${res.status}): ${relPath}`);
      }
      return res.text();
    },
    async readBytes(relPath: string): Promise<Uint8Array> {
      const res = await fetch(resolveAssetUrl(relPath));
      if (!res.ok) {
        throw new Error(`Story asset unreadable (${res.status}): ${relPath}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    }
  };
}

type DynamicCodexRuntime = Record<string, (...args: unknown[]) => unknown>;

let androidRuntimePromise: Promise<DynamicCodexRuntime> | null = null;
let androidSqliteSingleton: AndroidSqliteDriver | null = null;

export function getAndroidSqliteDriver(): AndroidSqliteDriver | null {
  return androidSqliteSingleton;
}
let androidSecretStoreSingleton: AndroidSecretStore | null = null;

function getAndroidSecretStoreSingleton(): AndroidSecretStore {
  if (!androidSecretStoreSingleton) {
    androidSecretStoreSingleton = createAndroidSecretStore();
  }
  return androidSecretStoreSingleton;
}

interface BuiltinModelRecord {
  id: string;
  label: string;
  provider: 'openai_compatible' | 'gemini' | 'anthropic';
  base_url: string;
  model: string;
  api_key: string;
  extractor_model?: string;
  timeout_seconds?: number;
  is_default?: boolean;
}

let cachedAndroidBuiltins: BuiltinModelRecord[] | undefined;

function normalizeAndroidBuiltinEntry(
  decoded: Partial<BuiltinModelRecord> | null | undefined,
  index: number
): BuiltinModelRecord | null {
  if (!decoded || !decoded.base_url || !decoded.model || !decoded.api_key) return null;
  const provider =
    decoded.provider === 'gemini' || decoded.provider === 'anthropic'
      ? decoded.provider
      : 'openai_compatible';
  const defaultLabel = index === 1 ? '内置体验模型' : `内置体验线路 ${index}`;
  const rawTimeout = decoded.timeout_seconds;
  const timeout_seconds =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout >= 10 && rawTimeout <= 300
      ? Math.round(rawTimeout)
      : undefined;
  return {
    id: String(decoded.id || `builtin_${index}`).trim() || `builtin_${index}`,
    label: String(decoded.label || defaultLabel).trim() || defaultLabel,
    provider,
    base_url: decoded.base_url.replace(/\/+$/, ''),
    model: decoded.model.trim(),
    api_key: decoded.api_key.trim(),
    ...(decoded.extractor_model?.trim() ? { extractor_model: decoded.extractor_model.trim() } : {}),
    ...(timeout_seconds !== undefined ? { timeout_seconds } : {}),
    ...(decoded.is_default ? { is_default: true } : {})
  };
}

async function loadAndroidBuiltinProfiles(): Promise<BuiltinModelRecord[]> {
  if (cachedAndroidBuiltins !== undefined) return cachedAndroidBuiltins;
  try {
    const res = await fetch('./builtin-model.local.json');
    if (!res.ok) {
      cachedAndroidBuiltins = [];
      return [];
    }
    const obj = (await res.json()) as { v?: number; d?: string };
    if ((obj?.v !== 1 && obj?.v !== 2) || typeof obj.d !== 'string') {
      cachedAndroidBuiltins = [];
      return [];
    }
    const bin = atob(obj.d);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i) ^ ((0x5a + i * 17) & 0xff);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as
      | Partial<BuiltinModelRecord>
      | { profiles?: Array<Partial<BuiltinModelRecord>> };
    const rawList =
      obj.v === 1
        ? [parsed as Partial<BuiltinModelRecord>]
        : Array.isArray(parsed)
          ? parsed
          : Array.isArray((parsed as { profiles?: unknown[] })?.profiles)
            ? (parsed as { profiles: Array<Partial<BuiltinModelRecord>> }).profiles
            : [];
    const list: BuiltinModelRecord[] = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const normalized = normalizeAndroidBuiltinEntry(rawList[i], i + 1);
      if (normalized) list.push(normalized);
    }
    cachedAndroidBuiltins = list;
    return list;
  } catch {
    cachedAndroidBuiltins = [];
    return [];
  }
}

function resolveAndroidBuiltin(
  profiles: BuiltinModelRecord[],
  profileId?: string
): BuiltinModelRecord | null {
  if (profiles.length === 0) return null;
  if (profileId) {
    const hit = profiles.find((p) => p.id === profileId);
    if (hit) return hit;
  }
  return profiles.find((p) => p.is_default) || profiles[0];
}

export async function getAndroidBuiltinModelStatus(): Promise<{
  available: boolean;
  label: string;
  provider: 'openai_compatible' | 'gemini' | 'anthropic' | null;
  model: string | null;
  active: boolean;
  active_id: string | null;
  profiles: Array<{
    id: string;
    label: string;
    provider: 'openai_compatible' | 'gemini' | 'anthropic';
    model: string;
    active: boolean;
  }>;
}> {
  const profiles = await loadAndroidBuiltinProfiles();
  if (profiles.length === 0) {
    return {
      available: false,
      label: '',
      provider: null,
      model: null,
      active: false,
      active_id: null,
      profiles: []
    };
  }
  const fallbackPrimary = resolveAndroidBuiltin(profiles)!;
  try {
    const rt = await getOrCreateAndroidEngineRuntime();
    const cur = (await rt.getModelConfig()) as {
      has_api_key?: boolean;
      provider?: string;
      base_url?: string;
      model?: string;
    };
    const activeEntry =
      profiles.find(
        (p) =>
          Boolean(cur?.has_api_key) &&
          cur.provider === p.provider &&
          (cur.base_url || '').replace(/\/+$/, '') === p.base_url &&
          cur.model === p.model
      ) ?? null;
    const primary = activeEntry || fallbackPrimary;
    return {
      available: true,
      label: primary.label,
      provider: primary.provider,
      model: primary.model,
      active: Boolean(activeEntry),
      active_id: activeEntry ? activeEntry.id : null,
      profiles: profiles.map((p) => ({
        id: p.id,
        label: p.label,
        provider: p.provider,
        model: p.model,
        active: activeEntry?.id === p.id
      }))
    };
  } catch {
    return {
      available: true,
      label: fallbackPrimary.label,
      provider: fallbackPrimary.provider,
      model: fallbackPrimary.model,
      active: false,
      active_id: null,
      profiles: profiles.map((p) => ({
        id: p.id,
        label: p.label,
        provider: p.provider,
        model: p.model,
        active: false
      }))
    };
  }
}

export async function activateAndroidBuiltinModel(profileId?: string): Promise<{
  provider: 'openai_compatible' | 'gemini' | 'anthropic';
  base_url: string;
  model: string;
  has_api_key: boolean;
  extractor_model?: string;
  timeout_seconds?: number;
}> {
  const profiles = await loadAndroidBuiltinProfiles();
  const builtin = resolveAndroidBuiltin(profiles, profileId);
  if (!builtin) {
    throw new Error('此安装包未内置体验模型，请在「自定义 API」中填写你自己的接口。');
  }
  const rt = await getOrCreateAndroidEngineRuntime();
  return (await rt.saveModelConfig({
    provider: builtin.provider,
    base_url: builtin.base_url,
    model: builtin.model,
    api_key: builtin.api_key,
    extractor_model: builtin.extractor_model ?? null,
    ...(builtin.timeout_seconds !== undefined ? { timeout_seconds: builtin.timeout_seconds } : {})
  })) as {
    provider: 'openai_compatible' | 'gemini' | 'anthropic';
    base_url: string;
    model: string;
    has_api_key: boolean;
    extractor_model?: string;
    timeout_seconds?: number;
  };
}

/**
 * Lazily instantiates Codex's unmodified @xueluo/engine right inside Android WebView,
 * injecting the 4 Capacitor native ports (`SqliteDriver`, `HttpTransport`, `SecretStore`, `StorySourceLoader`).
 */
export function getOrCreateAndroidEngineRuntime(): Promise<DynamicCodexRuntime> {
  if (!androidRuntimePromise) {
    androidRuntimePromise = (async () => {
      const engineUrl = new URL('./android-engine.mjs', window.location.href).href;
      const mod = (await import(/* @vite-ignore */ engineUrl)) as {
        createDevelopmentGameRuntime: (ports: {
          sqlite: AndroidSqliteDriver;
          http: AndroidHttpTransport;
          secrets: AndroidSecretStore;
          storySource: AndroidStorySourceLoader;
        }) => Promise<DynamicCodexRuntime>;
      };
      const sqlite = await createCapacitorSqliteDriver('xueluo_local');
      androidSqliteSingleton = sqlite;
      const rt = await mod.createDevelopmentGameRuntime({
        sqlite,
        http: createCapacitorHttpTransport(),
        secrets: getAndroidSecretStoreSingleton(),
        storySource: createAndroidStorySourceLoader('./xueluo-story/')
      });
      const builtin = resolveAndroidBuiltin(await loadAndroidBuiltinProfiles());
      if (builtin) {
        try {
          const cur = (await rt.getModelConfig()) as { has_api_key?: boolean };
          if (!cur?.has_api_key) {
            await rt.saveModelConfig({
              provider: builtin.provider,
              base_url: builtin.base_url,
              model: builtin.model,
              api_key: builtin.api_key,
              extractor_model: builtin.extractor_model ?? null,
              ...(builtin.timeout_seconds !== undefined
                ? { timeout_seconds: builtin.timeout_seconds }
                : {})
            });
          }
        } catch {
          // ignore optional auto-activation error
        }
      }
      return rt;
    })().catch((err) => {
      androidRuntimePromise = null;
      throw err;
    });
  }
  return androidRuntimePromise;
}

/**
 * Direct CORS-free model list fetcher for Android APK via CapacitorHttp.
 */
export async function listAvailableModelsOnAndroid(input: {
  provider: string;
  base_url: string;
  api_key?: string;
}): Promise<{ ok: boolean; models: Array<{ id: string; label?: string }>; message: string }> {
  const baseUrl = input.base_url.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return { ok: false, models: [], message: '请先填写接口地址' };
  }
  const secretStore = getAndroidSecretStoreSingleton();
  let key = input.api_key?.trim() || '';
  if (!key) {
    const credId = `xueluo.model.${input.provider}.${encodeURIComponent(baseUrl)}`;
    key = (await secretStore.get(credId)) || '';
  }
  if (!key) {
    return { ok: false, models: [], message: '请先填写 API Key 再拉取模型列表' };
  }

  try {
    const transport = createCapacitorHttpTransport();
    let url = `${baseUrl}/models`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (input.provider === 'gemini') {
      headers['x-goog-api-key'] = key;
    } else if (input.provider === 'anthropic') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
    } else {
      headers.Authorization = `Bearer ${key}`;
    }

    const res = await transport.request({ url, method: 'GET', headers, timeoutMs: 20_000 });
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, models: [], message: `拉取失败（HTTP ${res.status}）` };
    }
    const parsed = JSON.parse(res.text) as {
      data?: Array<{ id?: string; display_name?: string }>;
      models?: Array<{ name?: string; displayName?: string }>;
    };
    const items: Array<{ id: string; label?: string }> = [];
    if (Array.isArray(parsed.data)) {
      for (const m of parsed.data) {
        if (m.id) items.push({ id: m.id, label: m.display_name });
      }
    } else if (Array.isArray(parsed.models)) {
      for (const m of parsed.models) {
        const cleanId = (m.name || '').replace(/^models\//, '');
        if (cleanId) items.push({ id: cleanId, label: m.displayName });
      }
    }
    items.sort((a, b) => a.id.localeCompare(b.id));
    return {
      ok: items.length > 0,
      models: items,
      message: items.length > 0 ? `已获取 ${items.length} 个模型` : '接口未返回模型列表，可手动输入'
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      message: err instanceof Error ? err.message : '拉取模型失败'
    };
  }
}
