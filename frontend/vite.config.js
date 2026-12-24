import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const frontendPort = 50000;
const backendPort = process.env.AUDIO_BACKEND_PORT || 50001;

// React and the base libraries rarely change compared with app code, so they are
// split out to keep the browser cache after every feature change.
const vendorChunks = {
  'vendor-react': ['react', 'react-dom', 'react-redux', '@reduxjs/toolkit'],
  'vendor-router': ['react-router-dom'],
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: frontendPort,
    proxy: {
      '/api': `http://127.0.0.1:${backendPort}`,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const match = Object.entries(vendorChunks).find(([, packages]) =>
            packages.some((name) => id.includes(`node_modules/${name}/`)),
          );
          return match ? match[0] : undefined;
        },
      },
    },
  },
});
