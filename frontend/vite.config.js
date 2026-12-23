import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const frontendPort = 50000;
const backendPort = process.env.AUDIO_BACKEND_PORT || 50001;

// React và các thư viện nền hiếm khi đổi so với mã ứng dụng, nên tách riêng để
// trình duyệt giữ được bản cache sau mỗi lần sửa tính năng.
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
