// Minimal Playwright config for CI
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.js',
  testIgnore: ['**/unit/**'],
  timeout: 60_000,
  expect: { timeout: 20_000 },
  use: {
    headless: true,
    viewport: { width: 1280, height: 720 },
    actionTimeout: 30_000,
    ignoreHTTPSErrors: true
  },
  webServer: {
    command: 'npx http-server -p 3000 -c-1',
    port: 3000,
    reuseExistingServer: true
  },
  workers: process.env.CI ? 4 : undefined,
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } }
  ]
});
