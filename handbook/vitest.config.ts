import { defineConfig } from 'vitest/config'

// The handbook has its own tests (the Shot layout, the screenshot helpers, the docs' structure). Without this file
// vitest would walk up and use the app's config, which only looks at electron/ and src/.
export default defineConfig({
  root: __dirname,
  test: {
    include: ['src/**/*.test.ts', 'shots/**/*.test.ts', '*.test.ts'],
    environment: 'node',
  },
})
