import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { readVenues } from '@ssd/codec'
import { readTranslated, sameFiles, overwrite } from '../src/linked.ts'
import { BlockedError, readFolder, readSource, translateFor, Workspace, writeFolder } from './helpers.ts'
import { showFiles, writeFiles } from '../../../testkit/show.ts'
import { ssdIn } from '../../../testkit/ssd.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'ssd-linked-')))
beforeAll(() => { process.env.SSD_TRASH = join(root, 'trash'); process.env.SSD_SOUNDSWITCH_CLOSED = '1' })
afterAll(() => rmSync(root, { recursive: true, force: true }))
let n = 0
/** A SoundSwitch project of its own, with a file this app must never touch. */
const setup = () => {
  const base = join(root, String(++n)), project = join(base, 'Show.ssproj'), data = join(base, 'data')
  mkdirSync(base); writeFiles(project, showFiles()); writeFileSync(join(project, 'Track.mp4'), 'video')
  return { base, project, ws: new Workspace(data), data }
}
const rename = (ws: Workspace, id: string, name: string) => { ws.begin(id, name); ws.apply(id, { rename: { 'loop-001': name } }) }
const nameIn = (dir: string) => readSource(readTranslated(dir)).project.autoloops.find((l) => l.slot === 1)!.name
/** As if the user had renamed a loop in SoundSwitch. */
const editOutside = (dir: string, name: string) => writeFolder(dir, translateFor(readTranslated(dir), (p) => { p.autoloops[0]!.name = name }))

it('opens a project where it is, saves over it with a backup, and keeps its own files', () => {
  const { project, ws } = setup(), before = readTranslated(project), id = ws.open(project), ours = join(project, 'ss-designer')
  expect([ws.path(id), ws.soundSwitch(id)!.unsaved, sameFiles(readTranslated(project), before)]).toEqual([ours, false, true])
  expect(ws.open(ours)).toBe(id)
  rename(ws, id, 'Mine')
  ws.apply(id, { delete: ['loop-002'] })
  expect([nameIn(project) === 'Mine', ws.soundSwitch(id)!.unsaved]).toEqual([false, true])
  const r = ws.save(id)
  expect([nameIn(project), r.deleted, sameFiles(readTranslated(r.backup), before)]).toEqual(['Mine', 1, true])
  expect(readFileSync(join(project, 'Track.mp4'), 'utf8')).toBe('video')
  expect(readdirSync(project).filter((f) => f.startsWith('.ss-designer'))).toEqual([])
  expect(ws.soundSwitch(id)).toMatchObject({ changed: false, unsaved: false })
  expect([ws.load(id).autoloops[0]!.name, ws.changeSets(id).map((c) => c.request), ws.load(id).staticLooks.length, ws.export(id).cleaned]).toEqual(['Mine', ['Mine', 'Cleaned up on export'], 17, []])
  // Saving again changes nothing, and undo followed by a save brings the old show back.
  expect(ws.save(id)).toMatchObject({ written: 0, deleted: 0 })
  ws.undo(id); ws.undo(id); ws.save(id)
  const old = readSource(readTranslated(r.backup)).project
  expect(readSource(readTranslated(project)).project).toEqual({ ...old, staticLooks: old.staticLooks.filter((l) => l.fixtures.length) })
})

it('exports to a separate project without touching this one or calling it exported', () => {
  const { base, project, ws } = setup(), id = ws.open(project), to = join(base, 'Other.ssproj')
  rename(ws, id, 'Mine')
  ws.apply(id, { delete: ['loop-002'] })
  const files = readFolder(project), status = ws.soundSwitch(id)
  expect(status).toMatchObject({ unsaved: true, savedAt: undefined })
  expect(ws.exportCopy(id, join(base, 'Other')).path).toBe(to)
  expect([nameIn(to), readSource(readTranslated(to)).project.autoloops.length === ws.load(id).autoloops.length, readFileSync(join(to, 'Track.mp4'), 'utf8'), existsSync(join(to, 'ss-designer'))]).toEqual(['Mine', true, 'video', false])
  expect(sameFiles(readTranslated(to), ws.export(id).files)).toBe(true)
  // Everything of the original is byte for byte what it was, this app's own files too.
  expect([sameFiles(readFolder(project), files), ws.soundSwitch(id), ws.list().length]).toEqual([true, status, 1])
  expect(() => ws.exportCopy(id, to)).toThrow(/already exists/)
  expect(() => ws.exportCopy(id, join(project, 'Inside'))).toThrow(/inside the original/)
  // Also with news in SoundSwitch: the copy has the version here, and the news is still offered.
  editOutside(project, 'Theirs')
  ws.exportCopy(id, join(base, 'Third'))
  expect([nameIn(join(base, 'Third.ssproj')), nameIn(project), ws.soundSwitch(id)!.changed]).toEqual(['Mine', 'Theirs', true])
  expect(readdirSync(base).sort()).toEqual(['Other.ssproj', 'Show.ssproj', 'Third.ssproj', 'data'])
  // The copy is a project like any other, and the original can still be exported.
  expect(ws.load(ws.open(to)).autoloops[0]!.name).toBe('Mine')
  expect(ws.save(id, { changed: true }).written).toBeGreaterThan(0)
})

it('never overwrites changes made in SoundSwitch without being told to', () => {
  const { project, ws } = setup(), id = ws.open(project)
  rename(ws, id, 'Mine'); ws.apply(id, { learned: { 'fx-31': { context: 'Gobo: 86 star' } } })
  editOutside(project, 'Theirs')
  const outside = readTranslated(project)
  expect(ws.soundSwitch(id)!.changed).toBe(true)
  expect(() => ws.save(id)).toThrow(BlockedError)
  expect(sameFiles(readTranslated(project), outside)).toBe(true)
  ws.import(id, { 'autoloop:loop-001': 'soundswitch' })
  expect([ws.load(id).autoloops[0]!.name, ws.load(id).context.fixtures['fx-31']!.context, ws.soundSwitch(id)!.changed]).toEqual(['Theirs', 'Gobo: 86 star', false])
  ws.undo(id)
  expect([ws.load(id).autoloops[0]!.name, ws.soundSwitch(id)!.changed]).toEqual(['Mine', true])
  const r = ws.save(id, { changed: true })
  expect([nameIn(project), nameIn(r.backup)]).toEqual(['Mine', 'Theirs'])
})

it.skipIf(process.platform === 'win32')('stops while SoundSwitch is running, or when that cannot be found out', () => {
  const { project, ws } = setup(), id = ws.open(project), bin = join(root, 'bin'), path = process.env.PATH
  mkdirSync(bin); writeFileSync(join(bin, 'pgrep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  delete process.env.SSD_SOUNDSWITCH_CLOSED; process.env.PATH = `${bin}:${path}`
  try {
    expect(() => ws.save(id)).toThrow(/SoundSwitch is running/)
    writeFileSync(join(bin, 'pgrep'), '#!/bin/sh\nexit 3\n', { mode: 0o755 })
    expect(() => ws.save(id)).toThrow(/could not find out/)
    expect(ws.save(id, { running: true }).path).toBe(project)
    writeFileSync(join(bin, 'pgrep'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    expect(ws.save(id).path).toBe(project)
  } finally { process.env.PATH = path; process.env.SSD_SOUNDSWITCH_CLOSED = '1' }
})

it('puts everything back when a save fails half way', () => {
  const { project, base } = setup(), before = readTranslated(project), next = new Map(before)
  next.set('SSAutoLoop1.ssfile', new Uint8Array([1])); next.delete('SSAutoLoop3.ssfile')
  mkdirSync(join(project, 'SSAutoLoop999.ssfile')); next.set('SSAutoLoop999.ssfile', new Uint8Array([2]))
  expect(() => overwrite(project, next, join(base, 'backup'))).toThrow(/put back/)
  expect(sameFiles(readTranslated(project), before)).toBe(true)
})

it('opens only .ssproj folders, and lists them again after a restart', () => {
  const { base, project, ws, data } = setup(), id = ws.open(project), plain = join(base, 'Plain')
  writeFiles(plain, showFiles())
  expect(() => ws.open(base)).toThrow(/ends in .ssproj/)
  expect(() => ws.open(plain)).toThrow(/ends in .ssproj/)
  expect(() => ws.open(join(base, 'None.ssproj'))).toThrow(/no folder/)
  expect(new Workspace(data).list().map((p) => [p.id, p.soundSwitch])).toEqual([[id, project]])
  expect(readdirSync(data)).toEqual(['projects.json'])
})

it('ssd works from the folder inside the SoundSwitch project', () => {
  const { project, data } = setup(), kit = join(import.meta.dirname, '../../..'), id = new Workspace(data, kit).open(project), cwd = join(project, 'ss-designer')
  const ssd = ssdIn(cwd)
  expect(statSync(join(cwd, '.claude/skills/light-designer/SKILL.md')).isFile()).toBe(true)
  ssd('begin', 'x'); writeFileSync(join(root, 'c.json'), '{"rename":{"loop-001":"Agent"}}'); ssd('apply', join(root, 'c.json'))
  const help = ssd('--help')
  expect(help).toContain('ssd describe'); expect(help).toContain('ssd update-skills'); expect(help).not.toMatch(/ssd (open|projects|remove|status|export|import)|SoundSwitch|--overwrite|--copy/)
  expect(ssd('status')).toContain('not been exported'); expect(ssd('export')).toContain('previous version')
  expect([nameIn(project), new Workspace(data).load(id).autoloops[0]!.name]).toEqual(['Agent', 'Agent'])
}, 20_000)

it('removes only the readable version, to the Trash, and can bring it back', () => {
  const { project, ws } = setup(), before = readTranslated(project), id = ws.open(project)
  const trashed = () => readdirSync(join(root, 'trash')).length, dir = join(project, 'ss-designer')
  rename(ws, id, 'Mine')
  ws.remove(id, { keepFiles: true })
  expect([ws.list().map((p) => p.id), existsSync(dir)]).toEqual([[], true])
  expect(ws.load(ws.open(project)).autoloops[0]!.name).toBe('Mine')
  expect(ws.remove(id)).toEqual({ path: dir, soundSwitch: project })
  expect([existsSync(dir), sameFiles(readTranslated(project), before), readFileSync(join(project, 'Track.mp4'), 'utf8'), trashed()]).toEqual([false, true, 'video', 1])
  cpSync(join(root, 'trash', readdirSync(join(root, 'trash'))[0]!), dir, { recursive: true, verbatimSymlinks: true })
  expect(ws.load(ws.open(project)).autoloops[0]!.name).toBe('Mine')
  ws.remove(ws.list()[0]!.id)
  expect(() => ws.remove(id)).toThrow(/no project/)
  expect(() => ws.remove('../data')).toThrow(/no project/)
})

it('makes a full copy to work on, and leaves the original alone', () => {
  const { base, project, ws } = setup(), before = readFolder(project)
  const g = ws.glance(project)
  expect(g).toMatchObject({ name: 'Show', copyName: 'Show copy', autoloops: 108, staticLooks: 27, openAs: undefined, hasWork: false })
  expect([g.fixtures!.reduce((x, f) => x + f.count, 0), g.fixtures!.find((f) => f.name === 'Chauvet Kinta FX ILS')!.count]).toEqual([7, 1])
  const first = ws.open(project); rename(ws, first, 'Only here')
  const id = ws.copy(project, join(base, 'Show copy')), copy = join(base, 'Show copy.ssproj')
  expect([ws.path(id), sameFiles(readFolder(copy, 'ss-designer'), before), ws.changeSets(id).length]).toEqual([join(copy, 'ss-designer'), true, 0])
  rename(ws, id, 'In the copy'); ws.save(id)
  expect([nameIn(copy), sameFiles(readFolder(project, 'ss-designer'), before)]).toEqual(['In the copy', true])
  expect(ws.glance(project)).toMatchObject({ copyName: 'Show copy 2', openAs: first, hasWork: true })
  expect(() => ws.copy(project, copy)).toThrow(/already exists/)
  expect(() => ws.copy(project, join(project, 'x'))).toThrow(/inside the original/)
  expect(readdirSync(base).filter((n) => n.startsWith('.'))).toEqual([])
})

it('teaches agents the readable project only', () => {
  const at = join(import.meta.dirname, '../../..')
  for (const f of ['skills/soundswitch-project/SKILL.md', 'skills/light-designer/SKILL.md', 'rules/shared-rules.md', 'rules/project-template.md'])
    expect(readFileSync(join(at, f), 'utf8'), f).not.toMatch(/\.bin\b|\.ssfile|\.ssproj|ssd (export|import|status|open|remove)|original\/|saved\/|backups\/|\bdata\//)
})

const lookIn = (dir: string, slot: number) => readSource(readTranslated(dir)).project.staticLooks.find((l) => l.slot === slot)?.name
it('moves looks to other slots, also when they switch, and exports each with what the app does not show', () => {
  const { project, ws } = setup(), id = ws.open(project), raw = () => readVenues(readTranslated(project).get('SoundSwitchVenues.bin')!)[0]!.looks.map(({ start: _s, end: _e, ...l }) => l), before = raw()
  ws.begin(id, 'move')
  ws.apply(id, { moveLooks: [{ look: 'look-002', slot: 3 }, { look: 'look-003', slot: 2 }, { look: 'look-010', slot: 128 }] })
  expect(ws.diff(id).map((d) => [d.name, d.details])).toEqual([['RGB Multicolor', ['moved from slot 3 to slot 2']], ['Strobe 20%', ['moved from slot 2 to slot 3']], ['Strobe 50%', ['moved from slot 10 to slot 128']]])
  expect(ws.soundSwitch(id)!.unsaved).toBe(true)
  for (const bad of [{ look: 'look-002', slot: 4 }, { look: 'look-002', slot: 129 }, { look: 'nope', slot: 40 }]) expect(() => ws.apply(id, { moveLooks: [bad] })).toThrow()
  ws.save(id)
  const after = raw()
  expect([after[1], after[2], after[127], after[9]!.attributes]).toEqual([before[2], before[1], before[9], []])
  expect([ws.soundSwitch(id)!.unsaved, ws.save(id).written]).toEqual([false, 0])
})
it('keeps a move made here when something else changed in SoundSwitch, and gives way when the slot is taken there', () => {
  const { project, ws } = setup(), id = ws.open(project), outside = (f: Parameters<typeof translateFor>[1]) => writeFolder(project, translateFor(readTranslated(project), f))
  ws.begin(id, 'move'); ws.apply(id, { moveLooks: [{ look: 'look-002', slot: 3 }, { look: 'look-003', slot: 2 }, { look: 'look-010', slot: 50 }] })
  outside((p) => {
    p.staticLooks.find((l) => l.slot === 2)!.name = 'Renamed there'
    p.staticLooks.push({ ...structuredClone(p.staticLooks.find((l) => l.slot === 11)!), id: 'made-there', slot: 50, name: 'Made there' })
  })
  const notes = ws.import(id)
  const at = (slot: number) => ws.load(id).staticLooks.find((l) => l.slot === slot)?.name
  expect([at(2), at(3), at(50), at(10)]).toEqual(['RGB Multicolor', 'Renamed there', 'Made there', 'Strobe 50%'])
  expect(notes.join()).toContain('"Strobe 50%" was placed in slot 10')
  ws.save(id)
  expect([lookIn(project, 2), lookIn(project, 3), lookIn(project, 50)]).toEqual(['RGB Multicolor', 'Renamed there', 'Made there'])
})
it('a look that moves keeps the button it only had in SoundSwitch', () => {
  const { project, ws } = setup(), id = ws.open(project)
  ws.begin(id, 'buttons'); ws.apply(id, { buttonColours: { 'look-002': '#FF0000' }, buttonModes: { 'look-002': 'toggle' } }); ws.save(id)
  // Forgotten here, so only SoundSwitch knows of them.
  ws.begin(id, 'forget'); ws.apply(id, { buttonColours: { 'look-002': null }, buttonModes: { 'look-002': null } })
  ws.begin(id, 'move'); ws.apply(id, { moveLooks: [{ look: 'look-002', slot: 3 }, { look: 'look-003', slot: 2 }] })
  const shown = () => { const { colours, modes } = ws.shownButtons(id); return [colours['look-002'], modes['look-002'], modes['look-003']] }
  expect(shown()).toEqual(['#FF0000', 'toggle', 'press'])
  ws.save(id)
  expect(shown()).toEqual(['#FF0000', 'toggle', 'press'])
})
