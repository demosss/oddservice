import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig, devices } from '@playwright/test'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const backendDir = path.resolve(rootDir, '../backend')
const python =
  process.platform === 'win32'
    ? path.join('.venv', 'Scripts', 'python.exe')
    : path.join('.venv', 'bin', 'python')
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
const backendPort = Number(process.env.E2E_BACKEND_PORT ?? 8000)
const backendUrl = `http://127.0.0.1:${backendPort}`
const resetDbCommand =
  'node -e "const fs=require(\'fs\');' +
  "for(const n of ['e2e.db','e2e.db-journal','e2e.db-wal','e2e.db-shm'])" +
  "fs.rmSync('data/'+n,{force:true});" +
  "fs.rmSync('data/e2e_uploads',{recursive:true,force:true})\""

export const E2E_ADMIN_EMAIL = 'e2e-admin@example.com'
export const E2E_ADMIN_PASSWORD = 'e2e-password-123'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: [
    {
      command: `${resetDbCommand} && ${python} -m uvicorn app.main:app --host 127.0.0.1 --port ${backendPort}`,
      cwd: backendDir,
      url: `${backendUrl}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        DATABASE_URL: 'sqlite:///./data/e2e.db',
        SEED_ON_STARTUP: 'true',
        FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
        INITIAL_ADMIN_EMAIL: E2E_ADMIN_EMAIL,
        INITIAL_ADMIN_PASSWORD: E2E_ADMIN_PASSWORD,
        INITIAL_ADMIN_FULL_NAME: 'Администратор E2E',
        CELERY_BROKER_URL: 'memory://',
        CELERY_TASK_ALWAYS_EAGER: 'true',
        DOCUMENT_STORAGE_DIR: './data/e2e_uploads',
        LLM_ENDPOINT: '',
        LLM_API_KEY: '',
        LLM_MODEL: '',
      },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173',
      cwd: rootDir,
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        VITE_API_TARGET: backendUrl,
      },
    },
  ],
})
