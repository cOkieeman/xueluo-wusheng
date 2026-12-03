/**
 * Stages optional private built-in model config from `frontend/.env.builtin.local`
 * into build-time host artifacts (never committed to Git).
 *
 * - Default (Electron PC): writes `frontend/electron/builtin-model.local.json`
 * - `--android`: also writes `frontend/dist/builtin-model.local.json` for local Android APK builds
 * - If `.env.builtin.local` is missing or empty, removes stale staged files cleanly.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeBuiltinPayload, loadBuiltinFromEnvFile } from '../server/builtinModelLoader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const envPath = path.join(frontendRoot, '.env.builtin.local');
const electronTarget = path.join(frontendRoot, 'electron', 'builtin-model.local.json');
const androidTarget = path.join(frontendRoot, 'dist', 'builtin-model.local.json');
const includeAndroid = process.argv.includes('--android');

const entry = loadBuiltinFromEnvFile(envPath);

if (!entry) {
  fs.rmSync(electronTarget, { force: true });
  fs.rmSync(androidTarget, { force: true });
  console.log('[builtin-model] No .env.builtin.local key found — building clean public package (0 built-in keys).');
  process.exit(0);
}

const encoded = JSON.stringify(encodeBuiltinPayload(entry));
fs.writeFileSync(electronTarget, encoded, { encoding: 'utf8', mode: 0o600 });
console.log(
  `[builtin-model] Staged private built-in profile "${entry.label}" (${entry.provider} / ${entry.model}) -> electron/builtin-model.local.json`
);

if (includeAndroid && fs.existsSync(path.join(frontendRoot, 'dist'))) {
  fs.writeFileSync(androidTarget, encoded, { encoding: 'utf8', mode: 0o600 });
  console.log('[builtin-model] Staged private built-in profile -> dist/builtin-model.local.json (local Android APK)');
}
