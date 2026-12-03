import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

// Forbidden private GM terms / source leakage patterns inside frontend src & public manifest
const FORBIDDEN_PATTERNS = [
  /02_原作文本/i,
  /ai主持人私读/i,
  /场景插图私用索引/i,
  /future_events/i,
  /private_gm_notes/i,
  /reflection_internal/i,
  /cg_private_triggers/i,
  /sk-[a-zA-Z0-9]{20,}/
];

const scanRoots = [
  path.join(frontendRoot, 'src'),
  path.join(frontendRoot, 'public', 'media', 'v0.1', 'manifest.demo.json')
];

let violations = [];

function scanFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const stat = fs.statSync(filePath);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(filePath)) {
      scanFile(path.join(filePath, entry));
    }
    return;
  }
  if (!/\.(ts|tsx|json|css|html)$/i.test(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.test(text)) {
      violations.push({ file: path.relative(frontendRoot, filePath), pattern: String(pat) });
    }
  }
}

for (const root of scanRoots) scanFile(root);

if (violations.length > 0) {
  console.error('PUBLIC BOUNDARY VIOLATIONS FOUND:');
  for (const v of violations) console.error(`  - ${v.file}: matched ${v.pattern}`);
  process.exit(1);
}
console.log('Public boundary check PASSED: 0 private GM/source/key leaks found.');
