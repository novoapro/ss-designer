import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readTranslated } from '../src/linked.ts'
import { ConflictError, mergeProjects, readFolder, readSource, translateFor, usesOf, validateProject, Workspace, writeFolder, type Project } from './helpers.ts'

const HOME = join(import.meta.dirname, '../../../../Home.ssproj'), root = realpathSync(mkdtempSync(join(tmpdir(), 'ssd-merge-')))
beforeAll(() => { process.env.SSD_SOUNDSWITCH_CLOSED = '1' })
afterAll(() => rmSync(root, { recursive: true, force: true }))
const base = readSource(readTranslated(HOME)).project
const edit = (f: (p: Project) => void) => { const p = structuredClone(base); f(p); return p }
const drop = (p: Project, id: string) => { p.autoloops = p.autoloops.filter((l) => l.id !== id); for (const b of p.banks.banks) b.loops = b.loops.filter((x) => x !== id) }
const create = (p: Project, slot: number, id: string, name: string, bank: number) => { p.autoloops.push({ ...structuredClone(p.autoloops[0]!), id, slot, name }); p.autoloops.sort((a, b) => a.slot - b.slot); p.banks.banks[bank - 1]!.loops.unshift(id) }
const loop = (p: Project, name: string) => p.autoloops.find((l) => l.name === name)
const errors = (p: Project) => validateProject(p).filter((i) => i.level === 'error' && /slot|bank|already|there is no (position|attribute cue)/.test(i.message))
const freeSlot = [...Array(128)].map((_, i) => i + 1).find((s) => !base.autoloops.some((l) => l.slot === s))!

describe('merging', () => {
  it('changes nothing when only one side has work', () => {
    const p = edit((x) => { x.autoloops[0]!.name = 'A'; drop(x, 'loop-002'); x.banks.banks[0]!.loops.reverse(); x.venue.positions[0]!.name = 'Moved' })
    expect(mergeProjects(base, base, p)).toMatchObject({ project: { ...p, notes: base.notes }, conflicts: [] })
    expect(mergeProjects(base, p, base)).toMatchObject({ project: { autoloops: p.autoloops, banks: p.banks }, conflicts: [] })
  })
  it('combines edits to different things, and to different parts of one thing', () => {
    const mine = edit((p) => { p.autoloops[0]!.name = 'Mine'; p.autoloops[3]!.main.intensity = [{ beat: 0, percent: 1 }]; drop(p, 'loop-006'); p.staticLooks[0]!.name = 'My look'; p.banks.banks[0]!.name = 'My bank' })
    const theirs = edit((p) => { p.autoloops[0]!.main.intensity = [{ beat: 0, percent: 7 }]; p.autoloops[9]!.name = 'Theirs'; drop(p, 'loop-008'); p.venue.attributeCues[0]!.name = 'Their cue'; p.banks.banks[1]!.name = 'Their bank' })
    const { project: r, conflicts } = mergeProjects(base, mine, theirs)
    expect(conflicts).toEqual([])
    expect(loop(r, 'Mine')!.main.intensity).toEqual([{ beat: 0, percent: 7 }])
    expect(r.autoloops.find((l) => l.id === mine.autoloops[2]!.id)).toEqual(mine.autoloops[2])
    expect([!!loop(r, 'Theirs'), r.autoloops.some((l) => ['loop-006', 'loop-008'].includes(l.id)), r.staticLooks[0]!.name, r.venue.attributeCues[0]!.name, r.banks.banks[0]!.name, r.banks.banks[1]!.name]).toEqual([true, false, 'My look', 'Their cue', 'My bank', 'Their bank'])
    expect(errors(r)).toEqual([])
  })
  it('asks about things changed on both sides, and loses neither unless told to', () => {
    const mine = edit((p) => { p.autoloops[0]!.main.intensity = [{ beat: 0, percent: 1 }]; drop(p, p.autoloops[4]!.id); p.venue.positions[0]!.aim[0]!.pan = 1 })
    const theirs = edit((p) => { p.autoloops[0]!.main.intensity = [{ beat: 0, percent: 2 }]; p.autoloops[4]!.name = 'Still wanted'; p.venue.positions[0]!.aim[0]!.pan = 2 })
    const levels = (r: Project) => r.autoloops.filter((l) => l.name.startsWith(base.autoloops[0]!.name + ' (') || l.id === base.autoloops[0]!.id).map((l) => l.main.intensity![0]!.percent).sort()
    const all = mergeProjects(base, mine, theirs)
    expect(all.conflicts.map((c) => [c.type, c.mine, c.soundSwitch, c.suggested])).toEqual([['position', 'changed', 'changed', 'both'], ['autoloop', 'changed', 'changed', 'both'], ['autoloop', 'deleted', 'renamed to "Still wanted"', 'soundswitch']])
    expect([levels(all.project), !!loop(all.project, 'Still wanted'), all.project.venue.positions.length]).toEqual([[1, 2], true, base.venue.positions.length + 1])
    const home = all.project.banks.banks.find((b) => b.loops.includes(base.autoloops[0]!.id))!.loops, copy = all.project.autoloops.find((l) => l.name.endsWith('(my version)'))!
    expect(home.indexOf(copy.id)).toBe(home.indexOf(base.autoloops[0]!.id) + 1)
    expect(errors(all.project)).toEqual([])
    for (const [choice, level] of [['mine', 1], ['soundswitch', 2]] as const) {
      const r = mergeProjects(base, mine, theirs, Object.fromEntries(all.conflicts.map((c) => [c.key, choice]))).project
      expect([levels(r), !!loop(r, 'Still wanted'), r.venue.positions[0]!.aim[0]!.pan]).toEqual([[level], choice === 'soundswitch', level])
    }
  })
  it('keeps two new loops that landed in the same slot, and the order of the banks', () => {
    const mine = edit((p) => create(p, freeSlot, 'gold', 'Gold', 1)), theirs = edit((p) => { create(p, freeSlot, `loop-${String(freeSlot).padStart(3, '0')}`, 'Theirs', 1); p.banks.banks[1]!.loops.reverse() })
    const { project: r, conflicts } = mergeProjects(base, mine, theirs)
    expect([conflicts, loop(r, 'Theirs')!.slot, loop(r, 'Gold')!.slot !== freeSlot, r.banks.banks[1]!.loops, errors(r)]).toEqual([[], freeSlot, true, theirs.banks.banks[1]!.loops, []])
  })
  it('keeps a position or cue that the other side still uses', () => {
    const used = base.venue.positions.find((x) => usesOf(base, x.id).length)!, clean = (p: Project) => { p.venue.positions = p.venue.positions.filter((x) => x.id !== used.id); for (const l of p.autoloops) if (l.main.positions) l.main.positions = l.main.positions.filter((q) => q.position !== used.id); for (const l of p.staticLooks) for (const f of l.fixtures) if (f.position === used.id) delete f.position }
    const user = base.autoloops.findIndex((l) => l.main.positions?.some((q) => q.position === used.id))
    const editor = (p: Project) => { p.autoloops[user]!.main.intensity = [{ beat: 0, percent: 3 }] }
    for (const [m, t] of [[clean, editor], [editor, clean]] as const) {
      const r = mergeProjects(base, edit(m), edit(t))
      expect([errors(r.project), r.project.venue.positions.some((x) => x.id === used.id)]).toEqual([[], true])
    }
  })
  it('follows lights that were moved or removed in SoundSwitch', () => {
    const gone = base.venue.fixtures.find((f) => !f.capabilities.position && base.autoloops.some((l) => l.tracks.some((t) => t.fixture === f.id)))!, i = base.autoloops.findIndex((l) => l.tracks.some((t) => t.fixture === gone.id))
    const theirs = edit((p) => { p.venue.fixtures = p.venue.fixtures.filter((f) => f.id !== gone.id); p.venue.fixtures[0]!.dmx.start = 200; for (const l of p.autoloops) l.tracks = l.tracks.filter((t) => t.fixture !== gone.id); for (const l of p.staticLooks) l.fixtures = l.fixtures.filter((f) => f.fixture !== gone.id); for (const c of p.venue.attributeCues) c.settings = c.settings.filter((s) => s.fixture !== gone.id) })
    const r = mergeProjects(base, edit((p) => { p.autoloops[i]!.name = 'Mine' }), theirs).project
    expect([r.venue.fixtures, loop(r, 'Mine')!.tracks.some((t) => t.fixture === gone.id)]).toEqual([theirs.venue.fixtures, false])
    const mineToo = mergeProjects(base, edit((p) => { p.autoloops[i]!.main.intensity = [{ beat: 0, percent: 3 }] }), theirs)
    expect(mineToo.project.autoloops.every((l) => l.tracks.every((t) => t.fixture !== gone.id))).toBe(true)
  })
  it('never loses a new loop or breaks the banks, whatever both sides did', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 40; round++) {
      const change = (who: string) => edit((p) => { for (let k = 0; k < 12; k++) {
        const l = p.autoloops[rnd(p.autoloops.length)]!, from = p.banks.banks.find((b) => b.loops.includes(l.id))!, to = p.banks.banks[rnd(p.banks.banks.length)]!, what = rnd(5)
        if (what === 0) l.name = `${who} ${round}-${k}`
        else if (what === 1) l.main.intensity = [{ beat: 0, percent: rnd(100) }]
        else if (what === 2) drop(p, l.id)
        else if (what === 3 && (to === from || to.loops.length < 32)) { from.loops.splice(from.loops.indexOf(l.id), 1); to.loops.splice(rnd(to.loops.length + 1), 0, l.id) }
        else { const bank = p.banks.banks.find((b) => b.loops.length < 32), slot = [...Array(128)].map((_, i) => i + 1).find((s) => !p.autoloops.some((x) => x.slot === s) && !base.autoloops.some((x) => x.slot === s)); if (bank && slot) create(p, slot, who === 'm' ? `new-${k}` : `loop-${String(slot).padStart(3, '0')}`, `${who} new ${k}`, bank.number) }
      } })
      const mine = change('m'), theirs = change('t'), { project: r } = mergeProjects(base, mine, theirs)
      expect(errors(r), `round ${round}`).toEqual([])
      for (const p of [mine, theirs]) for (const l of p.autoloops) if (/ new /.test(l.name)) expect(loop(r, l.name), `round ${round}: ${l.name}`).toBeDefined()
    }
  })
})

it('imports from SoundSwitch, exports both sides, and can be undone', () => {
  const project = join(root, 'Show.ssproj')
  cpSync(HOME, project, { recursive: true })
  const ws = new Workspace(join(root, 'data')), id = ws.open(project), outside = (f: (p: Project) => void) => writeFolder(project, translateFor(readTranslated(project), f)), inside = () => readSource(readTranslated(project)).project
  expect([ws.incomingMark(id), ws.incoming(id), ws.import(id)]).toEqual([undefined, undefined, []])
  // A loop made here, exported, then edited there: it is the same loop, not a new one.
  ws.begin(id, 'gold'); ws.apply(id, { autoloops: [{ ...ws.load(id).autoloops[0]!, id: 'gold', slot: undefined, name: 'Gold', bank: 1, about: { request: 'gold' } }] }); ws.save(id)
  outside((p) => { p.autoloops.find((l) => l.name === 'Gold')!.lengthBeats = 128; p.autoloops[1]!.name = 'Theirs' })
  ws.begin(id, 'mine'); ws.apply(id, { rename: { 'loop-001': 'Mine' }, learned: { 'fx-31': { note: 'weak lamp' } } })
  expect(() => ws.save(id)).toThrow(/Import those changes first/)
  expect(ws.incoming(id)).toMatchObject({ conflicts: [], changes: [{ name: 'Theirs' }, { name: 'Gold' }] })
  const before = ws.load(id)
  ws.import(id)
  const now = ws.load(id), gold = now.autoloops.filter((l) => l.name === 'Gold')
  expect([gold.map((l) => [l.lengthBeats, l.about]), !!loop(now, 'Mine'), !!loop(now, 'Theirs'), now.notes.fixtures['fx-31']!.notes, ws.incomingMark(id)]).toEqual([[[128, { request: 'gold' }]], true, true, 'weak lamp', undefined])
  ws.undo(id)
  expect([ws.load(id), !!ws.incomingMark(id)]).toEqual([before, true])
  ws.import(id); ws.save(id)
  expect(['Mine', 'Theirs', 'Gold'].every((n) => loop(inside(), n))).toBe(true)
  // Both changed the same loop: refused until the user has chosen.
  outside((p) => { loop(p, 'Mine')!.name = 'There' }); ws.begin(id, 'again'); ws.apply(id, { rename: { [loop(ws.load(id), 'Mine')!.id]: 'Here' } })
  const files = readFolder(ws.path(id))
  expect(() => ws.import(id)).toThrow(ConflictError)
  expect(readFolder(ws.path(id))).toEqual(files)
  ws.import(id, Object.fromEntries(ws.incoming(id)!.conflicts.map((c) => [c.key, c.suggested!]))); ws.save(id)
  expect(['There', 'Here (my version)'].every((n) => loop(inside(), n))).toBe(true)
  expect(readFileSync(join(project, 'SoundSwitchVenues.bin')).length).toBeGreaterThan(0)
})
