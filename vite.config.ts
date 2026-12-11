import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import electron from 'vite-plugin-electron/simple'
import pkg from './package.json' with { type: 'json' }

// Strict Content-Security-Policy for the packaged app only; the dev server needs inline scripts for hot reload.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://cdn.21st.dev",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

function contentSecurityPolicy(): Plugin {
  return {
    name: 'abyss-csp',
    apply: 'build',
    transformIndexHtml: html => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    tailwindcss(),
    contentSecurityPolicy(),
    electron({
      main: {
        entry: 'electron/main.ts',
        vite: {
          build: {
            sourcemap: false,
            minify: true,
            // Runtime dependencies load from node_modules (they ship as CommonJS or with a .wasm file).
            // Vite 8 reads rolldownOptions; vite-plugin-electron drops rollupOptions when both exist.
            rolldownOptions: { external: Object.keys(pkg.dependencies) },
          },
        },
      },
      preload: {
        input: 'electron/preload.ts',
        vite: {
          build: {
            sourcemap: false,
            minify: true,
            rolldownOptions: {
              output: { format: 'cjs', entryFileNames: 'preload.cjs' },
            },
          },
        },
      },
    }),
  ],
  clearScreen: false,
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@shared': path.resolve(import.meta.dirname, './shared'),
    },
  },
  server: {
    port: 5183,
    strictPort: true,
    // The Rust port writes cases.jsonl while recording. Windows locks that file, and watching it kills the dev server.
    // Editors that save through a temporary file leave `.name.pid.uuid.tmpdir` folders behind for a moment; reading
    // those crashed the dev server too, so they are ignored as well.
    watch: { ignored: ['**/rust/**', '**/*.tmpdir/**', '**/*.tmp', '**/.*.tmpdir/**'] },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
})
