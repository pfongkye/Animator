import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 5173, proxy: {
      // The server accepts only its own Host and Origin.
      '/api': {
        target: 'http://localhost:5174',
        changeOrigin: true,
        configure: (proxy) => proxy.on('proxyReq', (r) => { if (r.getHeader('origin')) r.setHeader('origin', 'http://localhost:5174'); }),
      },
    } },
});
