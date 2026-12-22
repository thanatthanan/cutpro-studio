import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// import ตรง ๆ (ไม่ใช่ readFileSync) เพื่อให้ Vite เฝ้าดู package.json และรีสตาร์ตเองเมื่อเลขเวอร์ชันเปลี่ยน
import pkg from './package.json';

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
