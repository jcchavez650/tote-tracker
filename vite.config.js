import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from GitHub Pages at https://<user>.github.io/JC-Home/ , so assets
// must resolve under that base path.
export default defineConfig({
  base: '/tote-tracker/',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
  },
});
