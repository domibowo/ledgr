import { defineConfig } from 'vitest/config'
import { webAliases, webLogPlugin } from './web/aliases'

// Runs the real handlers from electron/ipc on the web shims (SQLite WebAssembly, in memory), in Node.
// Separate from the default config because there `electron` and `better-sqlite3` must stay the real ones.
export default defineConfig({
  plugins: [webLogPlugin],
  resolve: { alias: webAliases },
  test: { include: ['web/**/*.webtest.ts'], environment: 'node', testTimeout: 60_000 },
})
