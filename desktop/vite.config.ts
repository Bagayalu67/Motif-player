/// <reference types="vitest" />
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // 只把首屏必需的第三方依赖合并成一个 chunk；体积大且按需加载的（如 OpenCC 字典）保持独立异步 chunk
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react-vendor';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('opencc-js')) return undefined;
          return 'vendor';
        },
      },
    },
  },
  test: {
    environment: 'node',
    // 后端（Node/CommonJS）单测无法 require('vitest')，统一使用全局 describe / it / expect
    globals: true,
    include: ['src/**/*.test.ts', 'electron/**/*.test.cjs'],
  },
});
