import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

// Custom UI is served from a Forge-hosted path, so every asset URL must be relative.
// `vite --mode mock` (npm run dev:mock) swaps @forge/bridge for a local stand-in so the UI runs in a plain browser.
// `--mode demo` does the same with the guest demo's stand-in, which is what the product page embeds.
const BRIDGES = { mock: './src/dev/mockBridge.js', demo: './src/dev/demoBridge.js' };
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  // `vite build --mode demo` (npm run build:demo) writes the guest demo into the product page's /demo/ folder.
  build: { outDir: mode === 'demo' ? '../../../site/public/demo' : 'dist', emptyOutDir: true },
  // The UI shares pure modules with the backend (forge/src/graph*.js).
  server: { fs: { allow: ['..', '../..'] } },
  resolve: BRIDGES[mode] ? { alias: { '@forge/bridge': fileURLToPath(new URL(BRIDGES[mode], import.meta.url)) } } : {},
}));
