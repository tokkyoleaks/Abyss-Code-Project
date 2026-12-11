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
    // Files that must never be watched: the Rust recorder locks cases.jsonl, the
    // build output (dist, release) locks page.html while electron-builder packs it,
    // and editors leave `.name.pid.uuid.tmpdir` folders behind. Watching any of
    // them throws EBUSY on Windows and kills the dev server.
    watch: {
      ignored: ['**/rust/**', '**/release/**', '**/dist/**', '**/dist-electron/**', '**/*.tmpdir/**', '**/*.tmp'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
})
