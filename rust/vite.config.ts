import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { macText } from './src/shared/platform';

// The Mac app builds this same interface (`--mode mac`, see macos/package.json).
// Shortcut combos are stored in the Windows form on both, so their list is left alone.
const macWording = () => ({
  name: 'serica-mac-wording',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/\/src\/.*\.tsx?$/.test(id) || /\/shared\/(shortcuts|platform)\.ts$/.test(id)) return;
    return { code: macText(code), map: null };
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [...(mode === 'mac' ? [macWording()] : []), react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
}));
