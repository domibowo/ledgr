import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { webAliases, webLogPlugin } from './web/aliases'

// The web edition: the same renderer, with the main-process handlers running in a Web Worker on SQLite
// compiled to WebAssembly (data in the browser's private file system). See web/README.md.
//
//   yarn dev:web      yarn build:web  (output: dist-web/, a plain static site)

// SQLite's WebAssembly needs 'wasm-unsafe-eval'; the worker is our own file. Still no network and no inline script.
const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'self'",
].join('; ')

// Cloudflare Pages reads these two files from the output folder; other static hosts ignore them (Vercel: vercel.json).
const staticHostFiles = {
  name: 'ledgr-web-host-files',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_redirects', source: '/*  /index.html  200\n' })
    this.emitFile({
      type: 'asset', fileName: '_headers',
      source: [
        '/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: no-referrer', '  Permissions-Policy: camera=(), microphone=(), geolocation=()', '',
        '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', '',
      ].join('\n'),
    })
  },
}

export default defineConfig({
  define: { __LEDGR_WEB__: true },
  plugins: [
    webLogPlugin,
    staticHostFiles,
    tailwindcss(),
    react(),
    {
      name: 'ledgr-web-csp',
      apply: 'build',
      transformIndexHtml: { order: 'post', handler: html => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`) },
    },
  ],
  resolve: { alias: webAliases },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es', plugins: () => [webLogPlugin] },
  build: { outDir: 'dist-web', emptyOutDir: true, target: 'es2022' },
})
