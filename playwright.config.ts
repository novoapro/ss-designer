import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// Everything goes to a temporary folder, so a running app and your projects are never touched.
const base = (process.env.SSD_E2E ??= join(tmpdir(), `ssd-e2e-${Date.now()}`))
const web = join(base, 'web')
export default defineConfig({
  // Without animations, which would only make every step wait; the motion test turns them on. MOTION=1 runs everything with them.
  testDir: 'e2e', timeout: 45_000, expect: { timeout: 10_000 }, fullyParallel: true, workers: 4, use: { actionTimeout: 8_000, baseURL: 'http://localhost:4199', channel: 'chrome', contextOptions: { reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce' }, viewport: { width: 1440, height: 900 } },
  webServer: { command: `npm run build -w @ssd/web -- --outDir "${web}" --emptyOutDir && npm run serve`, url: 'http://localhost:4199', env: { PORT: '4199', SSD_DATA: join(base, 'data'), SSD_WEB: web, SSD_SOUNDSWITCH_CLOSED: '1', SSD_TRASH: join(base, 'trash'), SSD_SOUNDSWITCH_DIR: join(base, 'soundswitch') }, reuseExistingServer: false },
})
