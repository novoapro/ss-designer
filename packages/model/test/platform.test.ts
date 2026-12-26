import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { batchFile, provide, shellScript } from '../src/kit.ts'
import { ABOUT, CHOOSE_WINDOWS, encoded, exchange, fileName, isAudioSwitcher, moveToTrash, patiently, readText, RECYCLE, soundSwitchState, taskIds, typedPath } from '../src/platform.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'ssd-platform-'))), KIT = join(import.meta.dirname, '../../..'), windows = process.platform === 'win32'
afterAll(() => rmSync(root, { recursive: true, force: true }))
const failing = (code: string) => Object.assign(new Error(code), { code })

it('finds SoundSwitch in the list of programs, in any language, but not the audio switcher of the same name', () => {
  expect(taskIds('"SoundSwitch.exe","4312","Console","1","210,004 K"\r\n"SoundSwitch 2.exe","77","Console","1","9 K"\r\n')).toEqual(['4312', '77'])
  expect(taskIds('INFORMACIÓN: no hay tareas ejecutándose que coincidan con los criterios especificados.\r\n')).toEqual([])
  expect([isAudioSwitcher('program: Antoine Aflalo Manage the default audio device.'), isAudioSwitcher('program: Copyright inMusic SoundSwitch'), isAudioSwitcher('program: ')]).toEqual([true, false, false])
})

it('reads typed and pasted paths', () => {
  const home = 'C:\\Users\\$& you', at = (p: string) => typedPath(p, true, home)
  expect([at(' "C:\\My Shows\\A.ssproj" '), at('~\\Music'), at('~/Music'), at('~'), at('C:\\~\\x')]).toEqual(['C:\\My Shows\\A.ssproj', `${home}\\Music`, `${home}/Music`, home, 'C:\\~\\x'])
  expect([typedPath(' ~/Music ', false, '/Users/you'), typedPath('"a"', false, '/Users/you')]).toEqual(['/Users/you/Music', '"a"'])
})

it('makes file names the system allows', () => {
  expect([fileName(' New Year: 23/24 ', false), fileName('What? "A" <b>|*\\', true), fileName('Party...', true)]).toEqual(['New Year- 23-24', 'What- -A- -b----', 'Party'])
  for (const bad of ['con', 'NUL.x', 'Com1', '...']) expect(() => fileName(bad, true)).toThrow(/does not allow/)
  expect(fileName('Concert', true)).toBe('Concert')
})

it('waits for a file another program holds, but not for ever and not on a Mac', () => {
  let n = 0
  const work = () => { if (++n < 3) throw failing('EPERM'); return 'done' }
  expect([patiently(work, true), n]).toEqual(['done', 3])
  n = 0; expect(() => patiently(work, false)).toThrow('EPERM'); expect(n).toBe(1)
  expect(() => patiently(() => { throw failing('EBUSY') }, true, 100)).toThrow('EBUSY')
  n = 0; expect(() => patiently(() => { n++; throw failing('ENOENT') }, true)).toThrow('ENOENT'); expect(n).toBe(1)
})

it('puts the old folder back when the new one cannot take its place', () => {
  const at = (n: string) => join(root, 'swap', n), make = (n: string) => { mkdirSync(at(n), { recursive: true }); writeFileSync(join(at(n), 'f'), n) }
  make('live'); make('next')
  const stuck = (from: string, to: string) => { if (from === at('next')) throw failing('EPERM'); renameSync(from, to) }
  expect(() => exchange(at('live'), at('next'), at('old'), stuck)).toThrow('EPERM')
  expect([readFileSync(join(at('live'), 'f'), 'utf8'), existsSync(at('old'))]).toEqual(['live', false])
  exchange(at('live'), at('next'), at('old'))
  expect([readFileSync(join(at('live'), 'f'), 'utf8'), readFileSync(join(at('old'), 'f'), 'utf8')]).toEqual(['next', 'live'])
  // Even when it cannot be put back, the message says where the work is.
  make('next')
  let calls = 0
  expect(() => exchange(at('live'), at('next'), at('older'), (a, b) => { if (calls++) throw failing('EPERM'); renameSync(a, b) })).toThrow(/Your work is safe in .*older/)
})

it('reads files written by older PowerShell', () => {
  const text = '{"rename":{"loop-001":"Café"}}', f = join(root, 'c.json')
  for (const b of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from(`\ufeff${text}`, 'utf16le')]) { writeFileSync(f, b); expect(readText(f)).toBe(text) }
})

describe('the ssd files of a project', () => {
  it('for Windows, whatever the app folder is called', () => {
    const plain = batchFile('C:\\Apps\\100% light\\ss-designer'), accent = batchFile('C:\\Users\\José\\ssd')
    expect(plain).toContain('node "C:\\Apps\\100%% light\\ss-designer\\node_modules\\tsx\\dist\\cli.mjs"')
    expect([plain.includes('chcp'), accent.includes('chcp 65001 >nul\r\n'), /[^\r]\n/.test(plain)]).toEqual([false, true, false])
    const app = batchFile('C:\\Apps\\100% light\\resources\\kit', true)
    expect([app.includes('"C:\\Apps\\100%% light\\resources\\kit\\..\\..\\SS Designer.exe" "C:\\Apps\\100%% light\\resources\\kit\\cli.mjs" %*'), app.includes('set "ELECTRON_RUN_AS_NODE=1"\r\n'), app.includes('node "')]).toEqual([true, true, false])
    expect(shellScript("C:\\It's\\app", true)).toContain("exec 'C:/It'\\''s/app/ssd'")
  })
  it('are renewed when the app moved, and never replace a file of the user', () => {
    const dir = join(root, 'project'), cmd = join(dir, 'ssd.cmd'), sh = join(dir, 'ssd')
    mkdirSync(dir); writeFileSync(join(dir, 'info.json'), '{"name":"X"}')
    provide(KIT, dir, false); expect([existsSync(sh), existsSync(cmd)]).toEqual([true, false])
    provide(KIT, dir, true); expect(readFileSync(cmd, 'utf8')).toBe(batchFile(realpathSync(KIT)))
    writeFileSync(cmd, batchFile('C:\\Old')); writeFileSync(sh, 'mine'); provide(KIT, dir, true)
    expect([readFileSync(cmd, 'utf8') === batchFile(realpathSync(KIT)), readFileSync(sh, 'utf8')]).toEqual([true, 'mine'])
  })
})

describe.runIf(windows)('on Windows itself', () => {
  const ps = (script: string, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)], { encoding: 'utf8', env: { ...process.env, ...env } })
  it('can ask whether SoundSwitch is open', () => {
    const was = process.env.SSD_SOUNDSWITCH_CLOSED; delete process.env.SSD_SOUNDSWITCH_CLOSED
    try { expect(['open', 'closed']).toContain(soundSwitchState()) } finally { if (was) process.env.SSD_SOUNDSWITCH_CLOSED = was }
    expect(ps(ABOUT, { SSD_IDS: String(process.pid) })).toMatch(/^program: .*Node/)
  })
  it('has scripts PowerShell understands', () => { for (const s of [ABOUT, RECYCLE, CHOOSE_WINDOWS]) expect(ps('[void][scriptblock]::Create($env:SSD_SCRIPT); "ok"', { SSD_SCRIPT: s }).trim()).toBe('ok') })
  it('starts ssd from PowerShell as ./ssd', () => {
    const dir = join(root, 'shell'); mkdirSync(dir); writeFileSync(join(dir, 'info.json'), '{"name":"X"}'); provide(KIT, dir)
    expect(ps('Set-Location -LiteralPath $env:SSD_AT; ./ssd --help', { SSD_AT: dir })).toContain('ssd describe')
  })
  // Only where nobody minds a folder in the Recycle Bin.
  it.runIf(process.env.CI)('moves a folder to the Recycle Bin', () => {
    const dir = join(root, 'Gone é'); mkdirSync(dir); writeFileSync(join(dir, 'a'), 'a')
    moveToTrash(dir); expect(existsSync(dir)).toBe(false)
    expect(ps("(New-Object -ComObject Shell.Application).NameSpace(10).Items() | ForEach-Object { $_.Name }")).toContain('Gone é')
  })
})
