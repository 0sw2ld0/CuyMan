import {defineConfig} from '@playwright/test'

const port = Number(process.env.CUYMAN_E2E_PORT || 4191)

export default defineConfig({
  testDir: 'e2e',
  // Un solo servidor comparte los flujos guardados, así que las pruebas van en serie.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // En local usa Google Chrome; en el CI, el Chromium que instala Playwright.
    channel: process.env.CI ? undefined : 'chrome',
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'node e2e/server.js',
    url: `http://127.0.0.1:${port}/api/uuid`,
    env: {CUYMAN_E2E_PORT: String(port)},
    reuseExistingServer: false,
    // Deja que e2e/server.js borre su carpeta temporal al terminar.
    gracefulShutdown: {signal: 'SIGTERM', timeout: 5000},
    timeout: 30_000
  }
})
