import { _electron, expect, test, type ElectronApplication, type TestInfo } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { showFiles, writeFiles } from '../../../testkit/show.ts'
import { ssdIn } from '../../../testkit/ssd.ts'

/** These start the packaged app as a user gets it, with everything it writes in a temporary folder. */
const release = join(import.meta.dirname, '../release'), MAC = process.platform === 'darwin'
const unpacked = MAC ? (process.arch === 'arm64' ? 'mac-arm64' : 'mac') : 'win-unpacked'
const exe = join(release, unpacked, MAC ? 'SS Designer.app/Contents/MacOS/SS Designer' : 'SS Designer.exe')

let app: ElectronApplication | undefined
// Quits as a user would, so the server is stopped too. One that stays behind would keep the test run from ending.
test.afterEach(async () => { const mine = app; app = undefined; await mine?.close() })
async function start(info: TestInfo) {
  app = await _electron.launch({
    executablePath: exe, args: [`--user-data-dir=${info.outputPath('user')}`],
    env: { ...process.env as Record<string, string>, PORT: '0', SSD_DATA: info.outputPath('data'), SSD_SOUNDSWITCH_DIR: info.outputPath('soundswitch'), SSD_SOUNDSWITCH_CLOSED: '1', SSD_TRASH: info.outputPath('trash') },
  })
  const page = await app.firstWindow()
  return { app, page }
}
/** What a computer without Node.js has. */
function withoutNode<T>(work: () => T): T {
  const was = process.env.PATH
  process.env.PATH = MAC ? '/usr/bin:/bin' : `${process.env.SystemRoot}\\System32`
  try { return work() } finally { process.env.PATH = was }
}
async function openShow(info: TestInfo) {
  const show = info.outputPath("DJ's café 100%.ssproj"), started = await start(info), { page } = started
  writeFiles(show, showFiles())
  await page.getByText('Type the path instead').click()
  await page.getByLabel('Project folder path').fill(show)
  await page.getByRole('button', { name: 'Open path' }).click()
  await page.getByRole('button', { name: 'Work on this project' }).click()
  await expect(page.getByRole('heading', { name: 'Autoloops' })).toBeVisible()
  return { ...started, show, project: join(show, 'ss-designer') }
}

test('opens a project, shows the room in 3D, and keeps its list outside the app', async ({}, info) => {
  const { page } = await openShow(info)
  expect(existsSync(info.outputPath('data', 'projects.json'))).toBe(true)
  await page.getByRole('link', { name: /Live show/ }).or(page.getByRole('button', { name: /Live show/ })).first().click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect(page.locator('.room-note[role=alert]')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('live.png') })
})

test('gives a project an ssd command that works without Node.js', async ({}, info) => {
  const { project } = await openShow(info), ssd = ssdIn(project, { SSD_SOUNDSWITCH_CLOSED: '1' })
  withoutNode(() => {
    expect(ssd('describe')).toContain('Moving Head Light')
    expect(ssd('begin', 'Café, 100% "gold"'.replaceAll('"', MAC ? '"' : ''))).toContain('0001')
    const loop = readdirSync(join(project, 'project/autoloops'))[0]!.replace('.json', ''), f = info.outputPath('changes.json')
    writeFileSync(f, JSON.stringify({ rename: { [loop]: 'Gold é' } }))
    expect(ssd('apply', f)).toContain('Applied')
    expect(ssd('show', loop)).toContain('Gold é')
    writeFileSync(info.outputPath('loop.json'), ssd('show', loop))
    expect(ssd('run', '.claude/skills/light-designer/scripts/tally.mjs', 'heads=fx-31,fx-34', '--', info.outputPath('loop.json'))).toContain('groups lit')
    expect(() => ssd('run', 'nothing.mjs')).toThrow()
  })
  expect(readFileSync(join(project, 'CLAUDE.md'), 'utf8')).toBeTruthy()
})

test('asks before unsaved edits are lost, and closes when told to', async ({}, info) => {
  const { app, page } = await start(info), answer = (button: number) => app.evaluate(({ dialog }, n) => { const g = globalThis as { asked?: number }; g.asked = 0; dialog.showMessageBoxSync = () => { g.asked!++; return n } }, button)
  const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close()), asked = () => app.evaluate(() => (globalThis as { asked?: number }).asked)
  await page.getByText('Type the path instead').click() // a page nobody touched may not hold the window
  await page.evaluate(() => addEventListener('beforeunload', (e) => e.preventDefault()))
  await answer(1); await close()
  await expect.poll(asked).toBe(1)
  await expect(page.getByText('Open a SoundSwitch project')).toBeVisible()
  const closed = app.waitForEvent('close')
  await answer(0); await close().catch(() => {})
  await closed
})

test('opens links in the browser and never leaves the app', async ({}, info) => {
  const { app, page } = await start(info), here = page.url()
  await app.evaluate(({ shell }) => { const g = globalThis as { opened?: string[] }; g.opened = []; shell.openExternal = async (url) => { g.opened!.push(url) } })
  await page.evaluate(() => { window.open('https://example.com/manual'); window.open('file:///etc/hosts') })
  await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened)).toEqual(['https://example.com/manual'])
  await page.evaluate(() => { location.href = 'https://example.com/' })
  await page.waitForTimeout(500)
  expect([page.url(), app.windows().length]).toEqual([here, 1])
})
