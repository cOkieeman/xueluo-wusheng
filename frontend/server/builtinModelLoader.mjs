import fs from 'node:fs';
import path from 'node:path';

/**
 * Loads optional build-time / local-private built-in model configuration
 * strictly inside the trusted local host (Electron main process or Vite Node host).
 *
 * SECURITY RULE: NEVER return `api_key` or raw credentials to the renderer UI.
 */

const VALID_PROVIDERS = new Set(['openai_compatible', 'gemini', 'anthropic']);

export function parseEnvFile(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const provider = VALID_PROVIDERS.has(raw.provider) ? raw.provider : 'openai_compatible';
  const base_url = String(raw.base_url || '').trim().replace(/\/+$/, '');
  const model = String(raw.model || '').trim();
  const api_key = String(raw.api_key || '').trim();
  const label = String(raw.label || '内置体验模型').trim() || '内置体验模型';
  if (!base_url || !model || !api_key) return null;
  return { label, provider, base_url, model, api_key };
}

export function encodeBuiltinPayload(entry) {
  const json = JSON.stringify(entry);
  const bytes = Buffer.from(json, 'utf8');
  const masked = Buffer.alloc(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    masked[i] = bytes[i] ^ ((0x5a + (i * 17)) & 0xff);
  }
  return {
    v: 1,
    d: masked.toString('base64')
  };
}

export function decodeBuiltinPayload(obj) {
  if (!obj || obj.v !== 1 || typeof obj.d !== 'string') return null;
  try {
    const masked = Buffer.from(obj.d, 'base64');
    const plain = Buffer.alloc(masked.length);
    for (let i = 0; i < masked.length; i += 1) {
      plain[i] = masked[i] ^ ((0x5a + (i * 17)) & 0xff);
    }
    return normalizeEntry(JSON.parse(plain.toString('utf8')));
  } catch {
    return null;
  }
}

export function loadBuiltinFromEnvFile(envFilePath) {
  if (!fs.existsSync(envFilePath)) return null;
  try {
    const env = parseEnvFile(fs.readFileSync(envFilePath, 'utf8'));
    return normalizeEntry({
      label: env.XUELUO_BUILTIN_LABEL || '内置体验模型',
      provider: env.XUELUO_BUILTIN_PROVIDER || 'openai_compatible',
      base_url: env.XUELUO_BUILTIN_BASE_URL || '',
      model: env.XUELUO_BUILTIN_MODEL || '',
      api_key: env.XUELUO_BUILTIN_API_KEY || ''
    });
  } catch {
    return null;
  }
}

export function loadBuiltinModelConfig(frontendRoot) {
  // 1. Prefer live local `.env.builtin.local` during dev
  const devEnv = loadBuiltinFromEnvFile(path.join(frontendRoot, '.env.builtin.local'));
  if (devEnv) return devEnv;

  // 2. Fall back to packaged `electron/builtin-model.local.json`
  const stagedPath = path.join(frontendRoot, 'electron', 'builtin-model.local.json');
  if (!fs.existsSync(stagedPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(stagedPath, 'utf8'));
    return decodeBuiltinPayload(parsed);
  } catch {
    return null;
  }
}

/**
 * Strictly public-safe status returned to renderer UI (ZERO api_key, ZERO raw endpoint).
 */
export function toPublicBuiltinStatus(entry) {
  if (!entry) {
    return { available: false, label: '', provider: null, model: null };
  }
  return {
    available: true,
    label: entry.label,
    provider: entry.provider,
    model: entry.model
  };
}
