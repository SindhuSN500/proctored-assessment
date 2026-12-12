import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Two servers: one with the real 15-minute clock (happy path), one with an
// 8-second clock so the hard-expiry test runs quickly. Settings go through
// `env` rather than shell syntax so this also works on Windows.
const server = (port, extraEnv = {}) => {
  const db = `data/e2e-${port}.db`;
  for (const f of [db, `${db}-wal`, `${db}-shm`]) fs.rmSync(f, { force: true });
  return {
    command: 'node server/index.js',
    url: `http://localhost:${port}/api/health`,
    env: { ...process.env, ...extraEnv, DB_FILE: db, PORT: String(port), REVIEWER_KEY: 'e2e-key' },
    reuseExistingServer: false,
    timeout: 30_000,
  };
};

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
  webServer: [server(4173), server(4174, { ASSESSMENT_DURATION_MS: '8000' })],
});