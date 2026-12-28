import { defineConfig } from 'vite';

// Relative base in production so the built site works from any sub-path
// (for example https://<user>.github.io/blacksite-protocol/) as well as a domain root.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? './' : '/',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
  },
}));
