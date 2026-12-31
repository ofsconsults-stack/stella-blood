import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  outputDir: '../test-results',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    // The screen in a browser, with a pretend model. Set BROWSER_CHANNEL=msedge to use an installed browser.
    { name: 'screen', testMatch: 'screen.test.ts', fullyParallel: true, use: { baseURL: 'http://localhost:5173', channel: process.env.BROWSER_CHANNEL } },
    // The real Windows app with a real model.
    { name: 'app', testMatch: 'app.test.ts', timeout: 240_000, use: { actionTimeout: 15_000, trace: 'off' } },
  ],
  webServer: process.argv.includes('--project=app') ? undefined : { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: !process.env.CI },
})
