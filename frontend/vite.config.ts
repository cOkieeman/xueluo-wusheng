import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { localEngineHostPlugin } from './server/localEnginePlugin';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

export default defineConfig({
  plugins: [react(), localEngineHostPlugin(repoRoot)],
  base: './',
  resolve: {
    alias: {
      '@xueluo/contracts/ports': path.join(repoRoot, 'packages', 'contracts', 'src', 'ports.ts'),
      '@xueluo/contracts/internal': path.join(
        repoRoot,
        'packages',
        'contracts',
        'src',
        'internal.ts'
      ),
      '@xueluo/contracts/fixtures': path.join(
        repoRoot,
        'packages',
        'contracts',
        'src',
        'fixtures',
        'public.ts'
      ),
      '@xueluo/contracts': path.join(repoRoot, 'packages', 'contracts', 'src', 'public.ts'),
      '@xueluo/engine': path.join(repoRoot, 'packages', 'engine', 'src', 'index.ts'),
      zod: path.join(repoRoot, 'node_modules', 'zod')
    }
  },
  server: {
    port: 5173,
    host: true,
    fs: {
      allow: [__dirname, path.join(repoRoot, 'packages'), path.join(repoRoot, 'node_modules')]
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true
  }
});
