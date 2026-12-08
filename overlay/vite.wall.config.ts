import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Build of the wall display alone (Lagezentrum fork). The dashboard, its sign-in,
// upgrade and Pro pages are separate entries of the main config and are simply
// not built here, so none of that code reaches the televisions.
//
// Development: `npx vite --config vite.wall.config.ts` and open /wall.html?wall=map.
// API calls go to the running stack; set LZ_DEV_API to point somewhere else.
export default defineConfig({
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'chrome109',
    rollupOptions: { input: { wall: resolve(__dirname, 'wall.html') } },
  },
  server: {
    proxy: { '/api': process.env.LZ_DEV_API ?? 'http://192.0.2.13:8791' },
  },
});
