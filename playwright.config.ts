import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

const port = 4173

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['github']] : 'list',
  use: {
    baseURL: process.env.BASE_URL ?? `http://localhost:${port}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Theme switching is tested on desktop; the switcher itself is unit-tested.
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: /theme\.spec\.ts/ },
  ],
  // BASE_URL lets the same tests run against a deployed preview or staging URL.
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: `pnpm run build-only && pnpm run preview --port ${port} --strictPort`,
        port,
        reuseExistingServer: !process.env.CI,
      },
})
