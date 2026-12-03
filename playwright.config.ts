import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  use: { baseURL: 'http://127.0.0.1:5187', viewport: { width: 1366, height: 850 }, headless: true, launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  // --bypass-lock so the suite can run while a developer's own dev server is up.
  webServer: { command: 'npm run dev -- --port 5187 --bypass-lock', url: 'http://127.0.0.1:5187', reuseExistingServer: !process.env.CI, timeout: 30_000 },
});
