import { createHash } from 'node:crypto';
import { defineConfig } from '@playwright/test';

/*
 * One port per checkout.
 *
 * The port used to be a constant, and reuseExistingServer will happily reuse
 * whatever is already listening on it. With several git worktrees of this repo
 * open at once, a run in one checkout silently attached to a dev server from
 * another and tested that worktree's source instead of its own: the suite
 * passed, the screenshots looked plausible, and they were of somebody else's
 * code. Deriving the port from the checkout path keeps each one isolated
 * without anyone having to coordinate.
 */
const port = 5200 + (createHash('sha256').update(process.cwd()).digest()[0]! % 400);

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  use: { baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1366, height: 850 }, headless: true, launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  // --bypass-lock so the suite can run while a developer's own dev server is up.
  webServer: { command: `npm run dev -- --port ${port} --bypass-lock`, url: `http://127.0.0.1:${port}`, reuseExistingServer: !process.env.CI, timeout: 30_000 },
});
