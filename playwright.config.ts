import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// The trash is next to the projects of the tests: Windows cannot move a folder to another drive.
// Everything else goes to a temporary folder, so a running app and your projects are never touched.
const base = (process.env.SSD_E2E ??= join(tmpdir(), `ssd-e2e-${Date.now()}`))
const web = join(base, 'web')
// GitHub's computers have few processors and no graphics card, so the 3D view is drawn by the processor. Fewer tests at once, and more patience.
const ci = !!process.env.CI, patience = ci ? 3 : 1
export default defineConfig({
  // Without animations, which would only make every step wait; the motion test turns them on. MOTION=1 runs everything with them.
  testDir: 'e2e', timeout: 45_000 * patience, expect: { timeout: 10_000 * patience }, fullyParallel: true, workers: ci ? 2 : 4, use: { actionTimeout: 8_000 * patience, baseURL: 'http://localhost:4199', channel: 'chrome', contextOptions: { reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce' }, viewport: { width: 1440, height: 900 } },
  webServer: { command: `npm run build -w @ssd/web -- --outDir "${web}" --emptyOutDir && npm run serve`, url: 'http://localhost:4199', env: { PORT: '4199', SSD_DATA: join(base, 'data'), SSD_WEB: web, SSD_SOUNDSWITCH_CLOSED: '1', SSD_TRASH: join(import.meta.dirname, 'test-results/trash'), SSD_SOUNDSWITCH_DIR: join(base, 'soundswitch') }, reuseExistingServer: false },
})
