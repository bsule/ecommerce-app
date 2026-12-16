import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  workers: 2,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  use: { baseURL: 'http://localhost:3001' },
  webServer: [
    {
      command: 'uv run --project ../../backend python scripts/e2e-backend.py',
      url: 'http://127.0.0.1:8001/api/health/',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
      reuseExistingServer: false,
    },
    {
      command: 'npm run build && npm start',
      env: {
        DJANGO_API_URL: 'http://127.0.0.1:8001',
        COOKIE_SECURE: 'false',
        PORT: '3001',
      },
      url: 'http://localhost:3001/api/health',
      reuseExistingServer: false,
    },
    {
      // The same build with the services homepage switched on.
      command: 'npm start',
      env: {
        DJANGO_API_URL: 'http://127.0.0.1:8001',
        COOKIE_SECURE: 'false',
        PORT: '3002',
        SERVICES_HOME: 'true',
      },
      url: 'http://localhost:3002/api/health',
      reuseExistingServer: false,
    },
  ],
})
