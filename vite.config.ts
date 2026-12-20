import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  root: path.resolve(__dirname, 'src'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve(__dirname, 'out/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    rollupOptions: {
      input: {
        shell: path.resolve(__dirname, 'src/shell.html'),
        overlay: path.resolve(__dirname, 'src/overlay.html'),
        toast: path.resolve(__dirname, 'src/toast.html'),
        snip: path.resolve(__dirname, 'src/snip.html'),
      },
    },
  },
});
