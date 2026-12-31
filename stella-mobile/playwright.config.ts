import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  outputDir: '../test-results/mobile',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  projects: [
    // The screens in a browser, with a pretend model. Set BROWSER_CHANNEL=msedge to use an installed browser.
    { name: 'screen', testMatch: 'screen.test.ts', fullyParallel: true, use: { baseURL: 'http://localhost:8090', channel: process.env.BROWSER_CHANNEL, viewport: { width: 393, height: 852 }, trace: 'retain-on-failure' } },
    // The real app with a real model, on an Android emulator or phone that adb can see.
    { name: 'android', testMatch: 'android.test.ts', timeout: 240_000, workers: 1 },
  ],
  webServer: process.argv.includes('--project=android') ? undefined : { command: 'npx expo export --platform web && npx expo serve --port 8090', url: 'http://localhost:8090', reuseExistingServer: !process.env.CI, timeout: 180_000 },
})
