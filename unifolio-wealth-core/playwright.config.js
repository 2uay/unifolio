import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for Unifolio E2E smoke tests.
 *
 * The suite boots the Vite app automatically via `webServer`. We use
 * `npm run preview` (the production build) for a deterministic, fast-loading
 * target — `webServer.command` runs `npm run build` first so a fresh `dist/`
 * is always served. Set `PW_DEV=1` to test against the dev server instead.
 */

const useDevServer = !!process.env.PW_DEV;
const PORT = useDevServer ? 5173 : 4173;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // Smoke suite — keep it quick and serial-friendly.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    command: useDevServer ? 'npm run dev' : 'npm run build && npm run preview',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
