import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4193'

export default defineConfig({
  testDir: './tests',
  webServer: { command: 'npm run preview -- --port 4193', url: baseURL },
  use: { baseURL, locale: 'es-CL', reducedMotion: 'reduce' },
  projects: [
    { name: 'escritorio', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'móvil', use: { viewport: { width: 390, height: 844 } } },
  ],
})
