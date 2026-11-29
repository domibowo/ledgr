import { defineConfig } from 'vitest/config'

// Kept separate from vite.config.ts on purpose: that one starts Electron through
// vite-plugin-electron, which a test run must not do. Only pure-logic modules are tested here;
// anything that needs better-sqlite3 (built against Electron's ABI, not Node's) is not.
export default defineConfig({
  test: {
    include: ['electron/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
  },
})
