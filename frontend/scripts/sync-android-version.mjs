/**
 * Keeps Android Gradle `versionCode` and `versionName` synchronized with `frontend/package.json`.
 * Computes monotonic versionCode = major * 10000 + minor * 100 + patch (e.g. 0.2.1 -> 201)
 * so every bumped APK upgrades cleanly over previous Android installs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const pkgPath = path.join(frontendRoot, 'package.json');
const gradlePath = path.join(frontendRoot, 'android', 'app', 'build.gradle');

if (!fs.existsSync(gradlePath)) {
  console.log('[sync-android-version] android/app/build.gradle not found yet; skipping.');
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const versionName = String(pkg.version || '0.2.1').trim();
const match = versionName.match(/^(\d+)\.(\d+)\.(\d+)/);
const versionCode = match
  ? Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3])
  : 201;

let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log(`[sync-android-version] Synced Android build.gradle -> versionName="${versionName}", versionCode=${versionCode}`);
