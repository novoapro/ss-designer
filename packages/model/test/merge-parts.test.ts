import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { stamp } from '../src/linked.ts'
import { mergeProjects, type Choice } from '../src/merge.ts'
import type { Project } from '../src/schema.ts'

const pad = (n: number) => `loop-${String(n).padStart(3, '0')}`, solid = (c: string) => [{ from: 0, to: 32, start: c, end: c }]
const fixture = (id: string) => ({ id, name: id, profile: 'P', manufacturer: 'M', dmx: { start: 1, channels: 9 }, capabilities: { colour: 'rgb', dimmer: true, strobe: true, position: true }, attributes: [] })
const make = (loops: number) => ({
  venue: { fixtures: [fixture('fx-1'), fixture('fx-2')], lookSlots: 128,
    positions: [{ id: 'P1', name: 'Pos', aim: [{ fixture: 'fx-1', pan: 1, tilt: 1 }, { fixture: 'fx-2', pan: 1, tilt: 1 }] }],
    attributeCues: [{ id: 'C1', name: 'Cue', settings: [{ fixture: 'fx-1', attribute: 'Gobo', value: 1 }, { fixture: 'fx-2', attribute: 'Gobo', value: 1 }] }] },
  context: { fixtures: {}, models: {}, positions: {}, attributeCues: {} },
  banks: { schema: 'banks/v1', banks: [0, 1, 2, 3].map((b) => ({ number: b + 1, name: `Bank ${b + 1}`, loops: Array.from({ length: 32 }, (_, i) => b * 32 + i + 1).filter((n) => n <= loops).map(pad) })) },
  autoloops: Array.from({ length: loops }, (_, i) => ({ schema: 'autoloop/v1', id: pad(i + 1), slot: i + 1, name: `Loop ${i + 1}`, lengthBeats: 32, main: { intensity: [{ beat: 0, percent: i % 100 }], cues: [{ beat: i % 32, cue: 'C1' }] }, tracks: [{ fixture: 'fx-1', colour: solid('#0000FF') }, { fixture: 'fx-2', colour: solid('#0000FF') }] })),
  staticLooks: [{ schema: 'static-look/v1', id: 'look-001', slot: 1, name: 'Look', fixtures: [{ fixture: 'fx-1', intensity: 10, attributes: { Gobo: 1, Prism: 1 } }] }],
}) as unknown as Project
const full = make(128), edit = (f: (p: Project) => void, p = full) => { const c = structuredClone(p); f(c); return c }
const level = (percent: number, i = 0) => (p: Project) => { p.autoloops[i]!.main.intensity = [{ beat: 0, percent }] }
const drop = (p: Project, id: string) => { p.autoloops = p.autoloops.filter((l) => l.id !== id); for (const b of p.banks.banks) b.loops = b.loops.filter((x) => x !== id) }

it('combines edits to different parts of one loop, look, position and cue', () => {
  const mine = edit((p) => { p.autoloops[0]!.main.cues![0]!.beat = 29; p.autoloops[0]!.about = { request: 'mine' }; p.staticLooks[0]!.fixtures[0]!.attributes!.Gobo = 9; p.venue.positions[0]!.aim[0]!.pan = 9; p.venue.attributeCues[0]!.settings[0]!.value = 9 })
  const theirs = edit((p) => { p.autoloops[0]!.tracks[1]!.colour = solid('#FF0000'); p.staticLooks[0]!.fixtures[0]!.attributes!.Prism = 8; p.staticLooks[0]!.fixtures[0]!.intensity = 80; p.venue.positions[0]!.aim[1]!.pan = 8; p.venue.attributeCues[0]!.settings[1]!.value = 8 })
  const { project: r, conflicts, notes } = mergeProjects(full, mine, theirs), l = r.autoloops[0]!
  expect(conflicts).toEqual([])
  expect(notes).toHaveLength(4)
  expect(l).toEqual({ ...mine.autoloops[0], tracks: theirs.autoloops[0]!.tracks })
  expect(r.staticLooks[0]!.fixtures).toEqual([{ fixture: 'fx-1', intensity: 80, attributes: { Gobo: 9, Prism: 8 } }])
  expect(r.venue.positions[0]!.aim.map((a) => a.pan)).toEqual([9, 8])
  expect(r.venue.attributeCues[0]!.settings.map((s) => s.value)).toEqual([9, 8])
  expect(r.autoloops).toHaveLength(128)
})
it('still asks when the same part, the length, or a deleted track was edited', () => {
  const colour = (p: Project) => { p.autoloops[0]!.tracks[1]!.colour = solid('#FF0000') }
  expect(mergeProjects(full, edit(level(1)), edit(level(2))).conflicts).toHaveLength(1)
  expect(mergeProjects(full, edit((p) => { p.autoloops[0]!.lengthBeats = 64 }), edit(colour)).conflicts).toHaveLength(1)
  expect(mergeProjects(full, edit((p) => { p.autoloops[0]!.tracks.pop() }), edit(colour)).conflicts).toHaveLength(1)
})
it('offers one of the two versions when every slot is used, and choosing works', () => {
  const mine = edit(level(1)), theirs = edit(level(2)), { conflicts: [c] } = mergeProjects(full, mine, theirs)
  expect([c!.choices, c!.suggested]).toEqual([['mine', 'soundswitch'], undefined])
  for (const [choice, percent] of [['mine', 1], ['soundswitch', 2]] as const) {
    const r = mergeProjects(full, mine, theirs, { [c!.key]: choice }).project
    expect([r.autoloops.length, r.autoloops[0]!.main.intensity![0]!.percent]).toEqual([128, percent])
  }
})
it('offers a copy only while there is a slot for it, whatever is chosen', () => {
  const base = make(127), mine = edit((p) => { level(11)(p); level(11, 1)(p) }, base), theirs = edit((p) => { level(12)(p); level(12, 1)(p) }, base)
  const { conflicts } = mergeProjects(base, mine, theirs)
  expect(conflicts.map((c) => c.suggested)).toEqual(['both', undefined])
  for (const a of conflicts[0]!.choices) for (const b of conflicts[1]!.choices) expect(mergeProjects(base, mine, theirs, { [conflicts[0]!.key]: a, [conflicts[1]!.key]: b } as Record<string, Choice>).project.autoloops).toHaveLength(a === 'both' ? 128 : 127)
})
it('asks about a deleted loop when a new one took its place', () => {
  const mine = edit((p) => { drop(p, 'loop-001'); p.autoloops.push({ ...structuredClone(full.autoloops[5]!), id: 'gold', slot: 1, name: 'Gold', main: { intensity: [{ beat: 0, percent: 99 }] } }); p.banks.banks[0]!.loops.push('gold') })
  // The same slot is taken for the same loop, unless another name and content say otherwise; here it is matched by its slot.
  const theirs = edit(level(50)), { conflicts, project } = mergeProjects(full, mine, theirs)
  expect([conflicts.length, conflicts[0]!.suggested, project.autoloops.length]).toEqual([1, undefined, 128])
})
it('notices a save from sizes and times, also when the size and the modified time stay the same', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssd-stamp-')), f = join(dir, 'SSAutoLoop1.ssfile'), at = new Date(1e12)
  try {
    writeFileSync(f, 'one'); utimesSync(f, at, at); mkdirSync(join(dir, 'recordable'))
    const a = stamp(dir)
    writeFileSync(join(dir, 'SoundSwitchTrackMap.bin'), 'not ours')
    expect(stamp(dir)).toBe(a)
    writeFileSync(join(dir, 'new'), 'two'); utimesSync(join(dir, 'new'), at, at); renameSync(join(dir, 'new'), f)
    expect(stamp(dir)).not.toBe(a)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
