import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

// Local FastAPI backend (127.0.0.1 only). Proxying keeps the API same-origin, so the session
// cookie stays SameSite=Strict/httpOnly and the Android app still needs only port 5173.
const API_TARGET = process.env.KS_API_TARGET ?? 'http://127.0.0.1:8000';
const apiProxy = { '/api': { target: API_TARGET, changeOrigin: false } };

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '~': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change rarely: one separate file that browsers keep cached between app updates.
        codeSplitting: { groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/ }] },
      },
    },
  },
  server: {
    proxy: apiProxy,
    // shared/representatives.json lives at the project root (read by frontend and backend).
    fs: { allow: [import.meta.dirname, path.resolve(import.meta.dirname, '../shared')] },
  },
  preview: {
    proxy: apiProxy,
  },
});
