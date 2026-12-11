import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: {
    alias: {
      'microsoft-cognitiveservices-speech-sdk': fileURLToPath(
        new URL('./src/client/tests/mocks/azureSpeechSdk.test.mock.ts', import.meta.url),
      ),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    pool: 'threads',
    maxWorkers: 1,
    isolate: false,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    passWithNoTests: true,
    environmentOptions: {
      happyDOM: {
        url: 'http://localhost/',
      },
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.test.*', 'src/**/*.d.ts'],
      reporter: ['text', 'json-summary', 'cobertura'],
      reportsDirectory: 'coverage',
    },
  },
})
