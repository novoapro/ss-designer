import { defineConfig } from '@playwright/test'
// Needs the packaged app: "npm run test:desktop" in the main folder makes it first.
export default defineConfig({ testDir: 'test', timeout: 60_000, expect: { timeout: 10_000 }, workers: 2, fullyParallel: true, outputDir: '../../test-results/desktop' })
