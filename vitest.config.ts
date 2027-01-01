import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

const include = ['packages/*/test/**/*.test.ts', 'samples/*/test/**/*.test.ts']

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'node', include: [...include, 'eng/test/**/*.test.ts'] } },
      { test: { name: 'static', include: ['samples/*/test/**/*.browser.ts'] } },
      {
        test: {
          name: 'browsers',
          include,
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright(),
            instances: [{ browser: 'chromium' }, { browser: 'firefox' }, { browser: 'webkit' }],
          },
        },
      },
    ],
  },
})
