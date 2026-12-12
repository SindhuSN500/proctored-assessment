import { defineConfig, devices } from '@playwright/test';

// Two production servers: one with the real 15-minute clock (happy path),
// one with an 8-second clock so the hard-expiry test runs quickly.
const server = (port, extraEnv = '') => ({
  command: `rm -f data/e2e-${port}.db* && ${extraEnv} DB_FILE=data/e2e-${port}.db PORT=${port} REVIEWER_KEY=e2e-key NODE_ENV=production node server/index.js`,
  url: `http://localhost:${port}/api/health`,
  reuseExistingServer: false,
  timeout: 30_000,
});

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    // Set PW_CHROME_PATH to use an installed Chrome instead of `npx playwright install chromium`.
    launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [server(4173), server(4174, 'ASSESSMENT_DURATION_MS=8000')],
});
