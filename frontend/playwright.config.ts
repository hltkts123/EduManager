import os from 'os';
import path from 'path';
import { defineConfig, devices } from '@playwright/test';

// SAFETY GUARD: Prevent Playwright from running against production database
// Use one isolated temp SQLite file per Playwright invocation so both
// webServer (run_e2e_backend.py) and globalSetup inspect the exact same DB.
const e2eRunId = (process.env.E2E_RUN_ID || `${Date.now()}-${process.pid}`).replace(/[^a-zA-Z0-9_-]/g, '_');
const defaultTempDbPath = path.join(os.tmpdir(), `edumanager_e2e_${e2eRunId}.db`).replace(/\\/g, '/');
const dbUrl = process.env.DATABASE_URL || `sqlite:///${defaultTempDbPath}`;
process.env.DATABASE_URL = dbUrl;

const frontendPort = Number(process.env.E2E_FRONTEND_PORT || 5173);
const backendPort = Number(process.env.E2E_BACKEND_PORT || 8000);
process.env.E2E_BACKEND_PORT = String(backendPort);
const baseURL = process.env.E2E_BASE_URL || `http://localhost:${frontendPort}`;
const pythonCmd = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const frontendCommand = process.platform === 'win32'
  ? `cmd /c npm run dev -- --port ${frontendPort}`
  : `npm run dev -- --port ${frontendPort}`;

if (dbUrl.includes('edumanager.db') && !dbUrl.includes('edumanager_e2e')) {
  console.error('\nCRITICAL SAFETY ABORT: Playwright is configured to use the production database!');
  console.error(`DATABASE_URL resolved to: ${dbUrl}`);
  process.exit(1);
}
if (!dbUrl.includes('_e2e') && !dbUrl.includes('_test')) {
  console.error('\nCRITICAL SAFETY ABORT: Playwright must use an explicitly approved E2E database.');
  console.error(`Unapproved DATABASE_URL: ${dbUrl}`);
  process.exit(1);
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1, // isolated DB requires serial tests or careful data generation
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: frontendCommand,
      port: frontendPort,
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: `${pythonCmd} scripts/run_e2e_backend.py --host 127.0.0.1 --port ${backendPort}`,
      cwd: '../backend',
      env: {
        ...process.env,
        DATABASE_URL: dbUrl,
        DEMO_MODE: 'false',
      },
      port: backendPort,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
