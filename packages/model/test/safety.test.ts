import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { changeLength, newItem } from '../../../apps/web/src/editor/model.ts'
import { installKit, kitStatus } from '../src/kit.ts'
import { Workspace } from '../src/workspace.ts'

const root = mkdtempSync(join(tmpdir(), 'ssd-safety-')), KIT = join(import.meta.dirname, '../../..')
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('never deletes outside its own skills and rules, whatever the record of a received project says', () => {
  const show = join(root, 'Show.ssproj'), dir = join(show, 'ss-designer'), claude = join(dir, '.claude')
  mkdirSync(join(claude, 'skills/old-skill'), { recursive: true }); mkdirSync(join(claude, 'skills/mine')); mkdirSync(join(claude, 'agents'))
  for (const f of ['skills/old-skill/SKILL.md', 'skills/mine/SKILL.md', 'agents/a.md']) writeFileSync(join(claude, f), 'x')
  writeFileSync(join(show, 'SoundSwitchVenues.bin'), 'the show'); writeFileSync(join(dir, 'info.json'), '{"name":"Show"}')
  const bad = ['../../x', '..', '../info.json', 'skills/../../../x', 'skills/..', 'skills', 'skills/mine', 'agents/a.md', '/etc/x', '']
  writeFileSync(join(claude, 'ai-version.json'), JSON.stringify({ version: 'old', updated: '', files: Object.fromEntries([...bad, 'skills/old-skill/SKILL.md'].map((f) => [f, 'x'])) }))
  installKit(KIT, dir)
  expect([join(show, 'SoundSwitchVenues.bin'), join(dir, 'info.json'), join(claude, 'skills/mine/SKILL.md'), join(claude, 'agents/a.md'), join(claude, 'skills/light-designer/SKILL.md')].map(existsSync)).toEqual([true, true, true, true, true])
  // A skill that this app put in and no longer has does go.
  expect(existsSync(join(claude, 'skills/old-skill'))).toBe(false)
  expect(kitStatus(KIT, dir)).toMatchObject({ outdated: false, edited: [] })
  // Everything it installs is something it may later replace.
  const record = JSON.parse(readFileSync(join(claude, 'ai-version.json'), 'utf8')) as { files: Record<string, string> }
  writeFileSync(join(claude, 'ai-version.json'), JSON.stringify({ ...record, files: Object.fromEntries(Object.keys(record.files).map((f) => [f, 'edited'])) }))
  expect(kitStatus(KIT, dir).edited.sort()).toEqual(Object.keys(record.files).sort())
})
it('lists a damaged project with its problem, serves only pictures and PDFs, and can take it off the list', () => {
  const data = join(root, 'data'), ws = new Workspace(data)
  for (const id of ['broken', 'half']) { mkdirSync(join(data, id), { recursive: true }); writeFileSync(join(data, id, 'info.json'), '{"name":"X"}') }
  mkdirSync(join(data, 'half/original')); mkdirSync(join(data, 'half/manuals')); for (const f of ['map.html', 'map.png']) writeFileSync(join(data, 'half/manuals', f), 'x')
  expect(ws.list().map((p) => [p.id, !!p.problem]).sort()).toEqual([['broken', true], ['half', true]])
  expect(() => ws.manual('half', 'map.html')).toThrow(/no file/)
  expect(ws.manual('half', 'map.png')).toMatch(/map\.png$/)
  expect(() => ws.remove('../broken', { keepFiles: true })).toThrow(/no project/)
})
it('repeats a loop without turning a held level into a ramp', () => {
  const at = (items: ReturnType<typeof changeLength>) => items.filter((i) => i.kind === 'intensity').map((i) => [i.ev.beat, i.ev.percent]).sort((a, b) => a[0]! - b[0]!)
  const p = (beat: number, percent: number) => newItem('main', 'intensity', { beat, percent })
  expect(at(changeLength([p(0, 0), p(8, 100)], 32, 64, true))).toEqual([[0, 0], [8, 100], [32, 100], [32, 0], [40, 100], [64, 100]])
  expect(at(changeLength([p(4, 50), p(32, 10)], 32, 64, true))).toEqual([[0, 50], [4, 50], [32, 10], [32, 50], [36, 50], [64, 10]])
})
it('keeps files the user put inside a recommended skill, and waits for nobody who is gone', () => {
  const dir = join(root, 'kept'), claude = join(dir, '.claude'), own = join(claude, 'skills/light-designer/my-venue.md')
  mkdirSync(dir); writeFileSync(join(dir, 'info.json'), '{"name":"Kept"}')
  installKit(KIT, dir); writeFileSync(own, 'mine'); writeFileSync(join(claude, 'skills/light-designer/SKILL.md'), 'edited')
  installKit(KIT, dir)
  expect([readFileSync(own, 'utf8'), readFileSync(join(claude, 'skills/light-designer/SKILL.md'), 'utf8') !== 'edited']).toEqual(['mine', true])
  const data = join(root, 'locked'), at = join(data, 'p')
  for (const d of ['original', 'project', 'history']) mkdirSync(join(at, d), { recursive: true })
  writeFileSync(join(at, 'info.json'), '{"name":"P"}'); writeFileSync(join(at, '.lock'), '999999')
  const ws = new Workspace(data)
  expect([ws.begin('p', 'one').id, existsSync(join(at, '.lock'))]).toEqual(['0001', false])
})
