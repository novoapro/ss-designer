import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readAutoloop, readLoopIndex, readVenue, sameBytes, writeVenue } from '@ssd/codec'
import { eventCodes, aimAt, ConflictError, cueSheet, headSetup, InvalidError, poseOf, readFolder, readSource, Workspace, writeProject, type Changes, type Files, type Project } from '../src/index.ts'
import { openFiles } from './helpers.ts'
import { showFiles } from '../../../testkit/show.ts'
import { ssdIn } from '../../../testkit/ssd.ts'

const root = mkdtempSync(join(tmpdir(), 'ssd-'))
const files = showFiles()
const source = readSource(files)
afterAll(() => rmSync(root, { recursive: true, force: true }))

const differing = (a: Files, b: Files) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => !a.has(k) || !b.has(k) || !sameBytes(a.get(k)!, b.get(k)!))
const edit = (f: (p: Project) => void) => { const p = structuredClone(source.project); f(p); return p }

const position = source.project.venue.positions[2]!.id
const cue = source.project.venue.attributeCues.find((c) => c.name === 'MH - Gobo Star')!.id
const newLoop = {
  schema: 'autoloop/v1' as const, id: 'gold-pulse', name: 'Gold Pulse', bank: 1, lengthBeats: 64,
  main: {
    intensity: [{ beat: 0, percent: 100 }, { beat: 63.99, percent: 80 }],
    colour: [{ from: 0, to: 64, start: '#FFD700', end: '#FFD700' }],
    strobe: [{ from: 60, to: 64, start: 70, end: 70 }],
    positions: [{ beat: 0, position }], cues: [{ beat: 0, cue }],
    movements: [{ from: 0, to: 32, shape: 'circle' as const, speed: { start: 40, end: 40 }, size: { start: 50, end: 50 } }],
  },
  tracks: [{ fixture: 'fx-51', colour: [{ from: 0, to: 32, start: '#FF0000', end: '#0000FF' }], intensity: { active: [{ from: 0, to: 8 }], points: [{ beat: 0, percent: 10 }, { beat: 8, percent: 90 }] } }],
}
const newLook = { schema: 'static-look/v1' as const, id: 'warm-dinner', name: 'Warm Dinner', fixtures: [{ fixture: 'fx-51', intensity: 60, colour: '#FFB060' }, { fixture: 'fx-31', position, attributes: { Gobo: 86 } }] }

describe('translation', () => {
  it('imports a project', () => {
    const p = source.project
    expect(p.venue.fixtures.map((f) => [f.id, f.dmx.start])).toEqual([['fx-27', 1], ['fx-31', 37], ['fx-34', 25], ['fx-51', 3], ['fx-52', 14], ['fx-82', 70], ['fx-83', 50]])
    expect(p.venue.positions).toHaveLength(8)
    expect(p.autoloops).toHaveLength(108)
    expect(p.banks.banks.map((b) => b.loops.length)).toEqual([12, 32, 32, 32])
  })
  it('without edits or cleaning, every byte is identical', () => {
    expect(differing(files, writeProject(source, source.project, { clean: false }).files)).toEqual([])
  })
  it('is repeatable', () => {
    const a = writeProject(source, source.project, { clean: true }), b = writeProject(source, source.project, { clean: true })
    expect(differing(a.files, b.files)).toEqual([])
  })
  it('cleaning leaves nothing that refers to a fixture, position, cue or venue that is not there', () => {
    const out = writeProject(source, source.project, { clean: true })
    const rows = new Set(source.venue.fixtures.map((f) => f.row)), devices = new Set(source.venue.fixtures.map((f) => f.device))
    for (const [n, b] of out.files) if (/^SSAutoLoop\d+\.ssfile$/.test(n)) {
      const f = readAutoloop(b)
      expect(f.sections.map((s) => s.venue), n).toEqual([source.venue.guid])
      expect(f.sections[0]!.tracks.every((t) => rows.has(t.id)) && f.sections[0]!.tracks.length > 0, n).toBe(true)
      expect([...f.main.positionMap, ...f.sections[0]!.tracks.flatMap((t) => t.positionMap)].every((e) => source.venue.positions.some((x) => x.guid === e.guid)), n).toBe(true)
      expect(f.cueMap.every((e) => source.venue.attributeCues.some((x) => x.guid === e.guid)), n).toBe(true)
      expect(f.main.positions.every((x) => f.main.positionMap.some((e) => e.index === x.index)) && f.cues.every((x) => f.cueMap.some((e) => e.index === x.index)), n).toBe(true)
      expect(f.rowDefaults === null || f.rowDefaults.length === f.sections[0]!.tracks.length, n).toBe(true)
    }
    const venue = readVenue(out.files.get('SoundSwitchVenues.bin')!)
    for (const l of [venue.positionList!, venue.cueList!]) for (const e of l.items) expect(e.body.every((s) => s.venue === venue.guid && s.values.every((v) => rows.has(v.row))), e.name).toBe(true)
    // What the readable project shows is not affected by any of it.
    expect(readSource(out.files).project).toEqual(source.project)
    for (const l of readVenue(out.files.get('SoundSwitchVenues.bin')!).looks) {
      expect([...l.intensity, ...l.strobe, ...l.colour, ...l.position].every((e) => devices.has(e.key)) && l.attributes.every((a) => rows.has(a.row)), l.name).toBe(true)
    }
    const again = readSource(out.files)
    expect(writeProject(again, again.project, { clean: true }).cleaned).toEqual([])
    expect(source.warnings.filter((w) => /removed|deleted/.test(w))).toEqual([])
    expect(out.cleaned.length).toBeGreaterThan(0)
  })
  it('a small edit touches only its own part of one loop', () => {
    const p = edit((q) => { q.autoloops[1]!.main.strobe = [{ from: 0, to: 4, start: 50, end: 50 }] })
    const out = writeProject(source, p, { clean: false })
    expect(out.rewritten).toEqual(['SSAutoLoop2.ssfile'])
    const a = readAutoloop(files.get('SSAutoLoop2.ssfile')!), b = readAutoloop(out.files.get('SSAutoLoop2.ssfile')!)
    expect({ ...b, main: { ...b.main, strobe: [] } }).toEqual({ ...a, main: { ...a.main, strobe: [] } })
  })
})

describe('nothing useless is exported', () => {
  it('drops empty looks and cues, loose loop files and loops without a file', () => {
    const w = new Workspace(join(root, 'tidy')), mixed = new Map(files), unused = [...Array(128).keys()].map((n) => `SSAutoLoop${n + 1}.ssfile`).filter((n) => !files.has(n)).at(-1)!, third = source.project.autoloops.find((l) => l.slot === 3)!.name
    mixed.set(unused, files.get('SSAutoLoop1.ssfile')!); mixed.delete('SSAutoLoop3.ssfile')
    const e = openFiles(w, mixed, 'Tidy.ssproj')
    w.begin(e, 'x'); w.apply(e, { attributeCues: [{ name: 'Blank', settings: [] }], autoloops: [{ ...newLoop, main: { cues: [{ beat: 0, cue: 'Blank' }, { beat: 4, cue: 'MH - Gobo Star' }] } }] })
    const out = w.export(e), again = readSource(out.files)
    expect(again.warnings).toEqual([])
    expect([out.files.has(unused), again.legacy.entries.some((x) => x.name === third), again.project.staticLooks.length, again.project.venue.attributeCues.some((c) => c.name === 'Blank')]).toEqual([false, false, 17, false])
    expect(again.project.autoloops.find((l) => l.name === 'Gold Pulse')!.main.cues).toEqual([{ beat: 4, cue }])
    expect(out.cleaned.map((c) => c.item)).toEqual(expect.arrayContaining(['Static look "Smoke"', 'Attribute cue "Blank"', 'Autoloop files', 'Banks', 'Positions', 'Attribute cues']))
  })
})

describe('workspace', () => {
  const ws = new Workspace(root)
  let id: string
  beforeAll(() => { id = openFiles(ws, files, 'Show.ssproj') })
  const issuesOf = (changes: Changes) => { try { ws.apply(id, changes) } catch (e) { if (e instanceof InvalidError) return e.issues; throw e } throw new Error('expected a rejection') }

  it('requires a change set before an agent edits', () => {
    expect(() => ws.apply(id, { autoloops: [newLoop] })).toThrow(/begin/)
  })
  it('creates, renames, moves, exports and re-imports', () => {
    ws.begin(id, 'gold set')
    ws.apply(id, { autoloops: [newLoop], staticLooks: [newLook], rename: { 'loop-001': 'Renamed' }, move: [{ loop: source.project.banks.banks[2]!.loops[5]!, bank: 1, position: 1 }, { loop: 'loop-002', bank: 3, position: 1 }], banks: [{ number: 2, name: 'Party' }] })
    const out = ws.export(id), again = readSource(out.files).project
    const loop = again.autoloops.find((l) => l.name === 'Gold Pulse')!
    const { bank: _b, id: _i, ...want } = newLoop
    expect(loop).toEqual({ ...want, id: loop.id, slot: 37 })
    expect(again.banks.banks[0]!.loops.at(-1)).toBe(loop.id)
    expect(again.banks.banks[2]!.loops[0]).toBe('loop-002')
    expect(again.banks.banks[1]!.name).toBe('Party')
    expect(again.autoloops[0]!.name).toBe('Renamed')
    expect(again.staticLooks.find((l) => l.name === 'Warm Dinner')!.fixtures).toHaveLength(2)
    expect(readLoopIndex(out.files.get('SoundSwitchAutoLoops.bin')!).entries.every((e) => e.slot < 32)).toBe(true)
    expect(ws.diff(id).map((d) => `${d.kind} ${d.id}`)).toEqual(expect.arrayContaining(['created gold-pulse', 'changed loop-001', 'changed loop-002', 'created warm-dinner', 'changed bank-2']))
  })
  it('fills all four banks of static looks, also in a project opened when only the first was known', () => {
    const at = ws.path(id) + '/project/venue.json'
    writeFileSync(at, JSON.stringify({ ...JSON.parse(readFileSync(at, 'utf8')), lookSlots: 32 }))
    const free = 128 - ws.load(id).staticLooks.length
    ws.begin(id, 'many looks')
    ws.apply(id, { staticLooks: Array.from({ length: free }, (_, i) => ({ ...newLook, id: `many-${i}`, name: `Many ${i}` })) })
    expect(ws.validate(id).filter((i) => i.level === 'error')).toEqual([])
    expect(() => ws.apply(id, { staticLooks: [{ ...newLook, id: 'one-more' }] })).toThrow()
    const mine = ws.load(id).staticLooks, back = readSource(ws.export(id).files).project.staticLooks
    expect(mine.map((l) => l.slot)).toEqual(Array.from({ length: 128 }, (_, i) => i + 1))
    for (const l of mine.filter((x) => x.id.startsWith('many-'))) expect(back.find((x) => x.slot === l.slot)).toMatchObject({ name: l.name, fixtures: l.fixtures })
    ws.undo(id)
  })
  it('exports deletions', () => {
    ws.begin(id, 'delete'); ws.apply(id, { delete: ['loop-003'] })
    const out = ws.export(id)
    // Its slot may be taken by the loop that moved up onto the pads, so look for the loop itself.
    const gone = source.project.autoloops.find((l) => l.id === 'loop-003')!.name, back = readSource(out.files).project
    expect([back.autoloops.length, back.autoloops.some((l) => l.name === gone)]).toEqual([ws.load(id).autoloops.length, false])
    expect(readLoopIndex(out.files.get('SoundSwitchAutoLoopsEx.bin')!).order.flat()).toHaveLength(back.autoloops.length)
    ws.undo(id)
  })

  const bad: [string, Changes, RegExp][] = [
    ['unknown fixture', { autoloops: [{ ...newLoop, tracks: [{ fixture: 'fx-80' }] }] }, /no fixture/],
    ['unknown position', { autoloops: [{ ...newLoop, main: { positions: [{ beat: 0, position: 'x' }] } }] }, /no position/],
    ['unknown cue', { autoloops: [{ ...newLoop, main: { cues: [{ beat: 0, cue: 'x' }] } }] }, /no attribute cue/],
    ['past the end', { autoloops: [{ ...newLoop, main: { intensity: [{ beat: 80, percent: 5 }] } }] }, /outside the loop/],
    ['overlap', { autoloops: [{ ...newLoop, main: { colour: [{ from: 0, to: 8, start: '#FF0000', end: '#FF0000' }, { from: 4, to: 9, start: '#FF0000', end: '#FF0000' }] } }] }, /overlap/],
    ['backwards block', { autoloops: [{ ...newLoop, main: { strobe: [{ from: 8, to: 4, start: 1, end: 1 }] } }] }, /must be after/],
    ['moving an LED bar', { autoloops: [{ ...newLoop, tracks: [{ fixture: 'fx-51', movements: newLoop.main.movements }] }] }, /cannot move/],
    ['colour on smoke', { staticLooks: [{ ...newLook, fixtures: [{ fixture: 'fx-27', colour: '#FF0000' }] }] }, /cannot change colour/],
    ['unknown attribute', { staticLooks: [{ ...newLook, fixtures: [{ fixture: 'fx-31', attributes: { Laser: 1 } }] }] }, /no attribute/],
    ['slot conflict', { autoloops: [{ ...newLoop, id: 'other', slot: 1 }] }, /already used/],
    ['unknown bank', { autoloops: [{ ...newLoop, id: 'other', bank: 9 }] }, /no bank/],
    ['unknown length', { autoloops: [{ ...newLoop, lengthBeats: 96 }] }, /no loops of 24 bars/],
    ['past the end of a short loop', { autoloops: [{ ...newLoop, lengthBeats: 32 }] }, /outside the loop \(0 to 32\)/],
    ['a new position without a head', { positions: [{ name: 'Half', aim: [{ fixture: 'fx-31', pan: 1, tilt: 1 }] }] }, /where fx-34 should point/],
    ['aiming an LED bar', { positions: [{ id: position, aim: [{ fixture: 'fx-51', pan: 1, tilt: 1 }] }] }, /not a moving head/],
    ['a cue with an unknown attribute', { attributeCues: [{ name: 'X', settings: [{ fixture: 'fx-31', attribute: 'Laser', value: 1 }] }] }, /no attribute/],
    ['an invented cue id', { attributeCues: [{ id: '11111111-2222-3333-4444-555555555555', name: 'X' }] }, /leave out the id/],
    ['deleting a cue in use', { delete: [cue] }, /is used in .*replace/],
    ['full bank', { move: [{ loop: 'loop-001', bank: 2 }] }, /at most 32/],
    ['unknown field', { autoloops: [{ ...newLoop, sparkle: true } as never] }, /[Uu]nrecognized/],
  ]
  it.each(bad)('rejects %s and changes nothing', (_n, changes, message) => {
    const before = ws.revision(id)
    expect(issuesOf(changes).map((i) => i.message).join('\n')).toMatch(message)
    expect(ws.revision(id)).toBe(before)
  })
  it('warns without blocking', () => {
    ws.begin(id, 'warn')
    const issues = ws.apply(id, { autoloops: [{ ...newLoop, main: { strobe: [{ from: 0, to: 64, start: 90, end: 90 }] }, tracks: [{ fixture: 'fx-31', colour: [{ from: 0, to: 4, start: '#808080', end: '#808080' }] }] }] })
    expect(issues.map((i) => i.message).join('\n')).toMatch(/strobes for 64 beats[\s\S]*colour wheel/)
    ws.undo(id)
  })
  it('every imported loop and look can be edited, exported and swapped between full banks', () => {
    ws.begin(id, 'rename all')
    const all = [...source.project.autoloops, ...source.project.staticLooks]
    const [a, b] = [source.project.banks.banks[2]!.loops[9]!, source.project.banks.banks[3]!.loops[9]!]
    ws.apply(id, { rename: Object.fromEntries(all.map((x) => [x.id, `N ${x.id}`])), move: [{ loop: a, bank: 4 }, { loop: b, bank: 3 }] })
    expect(readSource(ws.export(id).files).project.autoloops[0]!.name).toBe('N loop-001')
    ws.undo(id)
  })
  it('stores times and levels SoundSwitch can hold, so uneven numbers still export', () => {
    ws.begin(id, 'triplets')
    ws.apply(id, { autoloops: [{ ...newLoop, main: { intensity: [{ beat: 1 / 3, percent: 33.3333 }, { beat: 10.1234, percent: 66.666 }], colour: [{ from: 0.12345, to: 20.77, start: '#FF0000', end: '#FF0000' }] } }] })
    expect(() => ws.export(id)).not.toThrow()
    ws.undo(id)
  })
  it('each save in the app is its own named, undoable change', () => {
    const before = ws.revision(id), n = ws.changeSets(id).length
    ws.apply(id, { rename: { 'loop-002': 'A' } }, { source: 'app', revision: before })
    ws.apply(id, { delete: ['loop-004'] }, { source: 'app', revision: ws.revision(id) })
    expect(ws.changeSets(id).slice(n).map((c) => c.request)).toEqual(['Changed autoloop "A"', expect.stringMatching(/^Deleted autoloop/)])
    ws.undo(id); ws.undo(id)
    expect(ws.revision(id)).toBe(before)
  })
  it('diff names the beats that changed', () => {
    ws.begin(id, 'strobe')
    ws.apply(id, { autoloops: [{ ...newLoop, main: { ...newLoop.main, strobe: [{ from: 58, to: 62, start: 70, end: 70 }] } }] })
    expect(ws.diff(id)[0]!.details).toEqual(['main strobe edited (beats 58 to 64)'])
    ws.undo(id)
  })
  it('undo restores the project exactly', () => {
    const before = ws.revision(id)
    ws.begin(id, 'x'); ws.apply(id, { delete: ['gold-pulse'] })
    expect(ws.revision(id)).not.toBe(before)
    ws.undo(id)
    expect(ws.revision(id)).toBe(before)
  })
  it('refuses a stale save, a hand-edited venue and unsafe paths', () => {
    expect(() => ws.apply(id, {}, { source: 'app', revision: 'old' })).toThrow(ConflictError)
    const at = join(ws.path(id), 'project/venue.json'), good = readFileSync(at, 'utf8')
    writeFileSync(at, good.replace('"Default"', '"Other"'))
    expect(ws.validate(id).some((i) => /read-only/.test(i.message))).toBe(true)
    expect(() => ws.export(id)).toThrow(InvalidError)
    writeFileSync(at, good)
  })
  it('never changes the original', () => {
    expect(differing(readFolder(join(ws.path(id), 'original')), new Map([...files].filter(([n]) => /^(SSAutoLoop\d+\.ssfile|SoundSwitch(Venues|AutoLoops(Ex)?)\.bin)$/.test(n))))).toEqual([])
  })
})

describe('AI Context on loops, looks, positions and cues', () => {
  const ws = new Workspace(join(root, 'noted')), id = openFiles(ws, files, 'Show.ssproj'), start = ws.load(id)
  const [loop, look, position, star] = [start.autoloops[0]!, start.staticLooks.find((l) => l.fixtures.length)!, start.venue.positions[0]!, start.venue.attributeCues[0]!]
  const now = () => { const p = ws.load(id); return [p.autoloops.find((l) => l.id === loop.id)!.about?.context, p.staticLooks.find((l) => l.id === look.id)!.about?.context, p.context.positions[position.id], p.context.attributeCues[star.id]] }
  it('are set in one way for all four, and never reach SoundSwitch', () => {
    const before = ws.export(id).files
    ws.begin(id, 'context')
    ws.apply(id, { contextOn: { [loop.id]: ' For dinner ', [look.id]: 'For speeches', [position.id]: 'Over the bar', [star.id]: 'Stars' } })
    expect(now()).toEqual(['For dinner', 'For speeches', 'Over the bar', 'Stars'])
    expect(ws.diff(id).map((d) => `${d.type}: ${d.details.join()}`)).toEqual(expect.arrayContaining(['autoloop: AI Context added', 'static look: AI Context added']))
    const after = ws.export(id).files
    expect([...after.keys()]).toEqual([...before.keys()])
    for (const [n, b] of before) expect(Buffer.from(after.get(n)!).equals(Buffer.from(b)), n).toBe(true)
    expect(() => ws.apply(id, { contextOn: { 'fx-31': 'x' } })).toThrow(InvalidError)
  })
  it('stay when a loop or look is sent back without them, and go with an empty text', () => {
    const p = ws.load(id), l = p.autoloops.find((x) => x.id === loop.id)!, k = p.staticLooks.find((x) => x.id === look.id)!
    ws.apply(id, { autoloops: [{ ...l, about: { energy: 'low' } }], staticLooks: [{ ...k, about: undefined }] })
    expect([now().slice(0, 2), ws.load(id).autoloops.find((x) => x.id === loop.id)!.about]).toEqual([['For dinner', 'For speeches'], { energy: 'low', context: 'For dinner' }])
    ws.apply(id, { autoloops: [{ ...l, about: { context: '' } }], contextOn: { [look.id]: '', [position.id]: '', [star.id]: '' } })
    expect(now()).toEqual([undefined, undefined, undefined, undefined])
    expect(ws.load(id).autoloops.find((x) => x.id === loop.id)).not.toHaveProperty('about')
  })
})

describe('positions, attribute cues and loop length', () => {
  const ws = new Workspace(join(root, 'venue')), id = openFiles(ws, files, 'Show.ssproj')
  const back = () => readSource(ws.export(id).files).project
  it('gives every position and cue a code of three characters that stays when it is renamed and others come or go', () => {
    const { positions, attributeCues } = ws.load(id).venue, codes = eventCodes({ positions, attributeCues }), all = [...codes.values()]
    expect([all.length, new Set(all).size]).toEqual([positions.length + attributeCues.length, all.length])
    expect(all.every((c) => /^[A-Z][A-Z0-9]{2}$/.test(c))).toBe(true)
    const made = { id: '00000000-0000-0000-0000-000000000001', name: 'New', aim: [] }, later = eventCodes({ positions: [...positions.map((p) => ({ ...p, name: `${p.name} 2` })), made], attributeCues })
    for (const [key, code] of codes) expect(later.get(key)).toBe(code)
    // Many of them never share one.
    const many = Array.from({ length: 1500 }, (_, i) => ({ ...made, id: `x${i}` }))
    expect(new Set(eventCodes({ positions: many, attributeCues: [] }).values()).size).toBe(1500)
  })

  it('keeps the timeline colour of positions, cues and movements in the context, and forgets it with them', () => {
    const ws = new Workspace(join(root, 'tones')), id = openFiles(ws, files, 'Show.ssproj'), { positions: [p], attributeCues } = ws.load(id).venue, colours = () => ws.load(id).context.eventColours, before = ws.export(id).files
    ws.begin(id, 'colours')
    const c = attributeCues.find((x) => !ws.load(id).autoloops.some((l) => l.main.cues?.some((q) => q.cue === x.id)))!
    ws.apply(id, { positions: [{ id: p!.id, colour: '#ff7ac6' }], attributeCues: [{ id: c.id, colour: '#FF4D4D' }, { name: 'New one', settings: c.settings, colour: '#9AA3AD' }], movementColours: { circle: '#4CD97B' } })
    const made = ws.load(id).venue.attributeCues.find((x) => x.name === 'New one')!
    expect(colours()).toEqual({ [p!.id]: '#FF7AC6', [c.id]: '#FF4D4D', [made.id]: '#9AA3AD', circle: '#4CD97B' })
    expect(ws.diff(id).find((d) => d.type === 'context')!.details).toContain(`timeline colour of ${p!.name}`)
    expect(() => ws.apply(id, { movementColours: { wiggle: '#4CD97B' } } as never)).toThrow()
    ws.apply(id, { positions: [{ id: p!.id, context: 'Kept' }], delete: [c.id, made.id], movementColours: { circle: null } })
    expect(colours()).toEqual({ [p!.id]: '#FF7AC6' })
    ws.apply(id, { positions: [{ id: p!.id, colour: null }] })
    expect(colours()).toBeUndefined()
    // Only a cue less than before; nothing of the colours is in the files.
    expect([...before.keys()]).toEqual([...ws.export(id).files.keys()])
  })

  it('creates a position and a cue and uses them by name in the same step', () => {
    ws.begin(id, 'new cue')
    ws.apply(id, {
      positions: [{ name: 'Balcony', aim: [{ fixture: 'fx-31', pan: 30, tilt: 70.123 }, { fixture: 'fx-34', pan: 40, tilt: 71 }], context: 'Over the crowd' }],
      attributeCues: [{ name: 'Star and prism', settings: [{ fixture: 'fx-34', attribute: 'Gobo', value: 86 }, { fixture: 'fx-31', attribute: 'Gobo', value: 86 }], context: 'For big moments' }],
      autoloops: [{ ...newLoop, main: { positions: [{ beat: 0, position: 'Balcony' }], cues: [{ beat: 0, cue: 'star and prism' }] } }],
    })
    const now = ws.load(id), p = now.venue.positions.at(-1)!, c = now.venue.attributeCues.at(-1)!
    expect([now.context.positions[p.id], now.context.attributeCues[c.id]]).toEqual(['Over the crowd', 'For big moments'])
    const out = back(), loop = out.autoloops.find((l) => l.name === 'Gold Pulse')!
    expect(out.venue.positions.at(-1)).toEqual({ id: p.id, name: 'Balcony', aim: [{ fixture: 'fx-31', pan: 30, tilt: 70.12 }, { fixture: 'fx-34', pan: 40, tilt: 71 }] })
    expect(out.venue.attributeCues.at(-1)!.settings.map((s) => s.fixture)).toEqual(['fx-31', 'fx-34'])
    expect(loop.main).toEqual({ positions: [{ beat: 0, position: p.id }], cues: [{ beat: 0, cue: c.id }] })
    expect(ws.diff(id).map((d) => `${d.kind} ${d.type}`)).toEqual(expect.arrayContaining(['created position', 'created attribute cue', 'created autoloop', 'changed context']))
  })
  it('edits one head and leaves the other exactly as stored', () => {
    ws.apply(id, { positions: [{ id: position, name: 'Middle', aim: [{ fixture: 'fx-31', pan: 10, tilt: 20 }] }] })
    const raw = readVenue(ws.export(id).files.get('SoundSwitchVenues.bin')!), i = raw.positions.findIndex((x) => x.guid === position)
    const [a, b] = [raw.positionList!.items[i]!, source.venue.positionList!.items[i]!]
    expect(a.name).toBe('Middle')
    const rows = source.venue.fixtures.map((f) => f.row)
    expect(a.body[0]!.values.filter((v) => v.row !== 31)).toEqual(b.body[0]!.values.filter((v) => v.row !== 31 && rows.includes(v.row)))
  })
  it('deletes one that is in use after swapping it, in every loop and look', () => {
    const other = ws.load(id).venue.positions[0]!.id, uses = (p: Project, x: string) => JSON.stringify([p.autoloops, p.staticLooks]).split(x).length - 1
    const total = uses(ws.load(id), position) + uses(ws.load(id), other)
    ws.apply(id, { replace: { [position]: 'Stage Left', [cue]: null }, delete: [position, cue] })
    const out = back()
    expect(out.venue.positions.map((p) => p.id)).not.toContain(position)
    expect([uses(out, position), uses(out, cue), uses(out, other)]).toEqual([0, 0, total])
    expect(out.venue.attributeCues).toHaveLength(36)
  })
  it.each([8, 32, 64, 128])('a loop of %i bars survives export and import, in both files that store its length', (bars) => {
    const beats = bars * 4
    ws.apply(id, { autoloops: [{ ...newLoop, id: `long-${bars}`, name: `Long ${bars}`, lengthBeats: beats, main: { colour: [{ from: 0, to: beats, start: '#FF0000', end: '#0000FF' }], intensity: [{ beat: beats, percent: 100 }] }, tracks: [] }] })
    const out = ws.export(id), p = readSource(out.files).project, l = p.autoloops.find((x) => x.name === `Long ${bars}`)!
    expect([l.lengthBeats, l.main.colour![0]!.to]).toEqual([beats, beats])
    expect(readLoopIndex(out.files.get('SoundSwitchAutoLoopsEx.bin')!).entries.find((e) => e.name === l.name)!.lengthBars).toBe(bars)
    expect(readSource(out.files).warnings.filter((w) => /bars long/.test(w))).toEqual([])
  })
  it('everything can be cleared, exported, imported and started again', () => {
    const w = new Workspace(join(root, 'empty')), e = openFiles(w, files, 'Show.ssproj'), p = w.load(e), shared = [...p.venue.positions, ...p.venue.attributeCues].map((x) => x.id)
    w.begin(e, 'clear')
    w.apply(e, { replace: Object.fromEntries(shared.map((x) => [x, null])), delete: shared })
    let out = readSource(w.export(e).files).project
    expect([out.venue.positions.length, out.venue.attributeCues.length, out.autoloops.length]).toEqual([0, 0, 108])
    w.apply(e, { delete: [...p.autoloops, ...p.staticLooks].map((x) => x.id) })
    out = readSource(w.export(e).files).project
    expect([out.autoloops.length, out.staticLooks.length]).toEqual([0, 0])
    const e2 = openFiles(w, w.export(e).files, 'Again.ssproj')
    w.begin(e2, 'start again')
    w.apply(e2, { positions: [{ name: 'First', aim: [{ fixture: 'fx-31', pan: 30, tilt: 80 }, { fixture: 'fx-34', pan: 30, tilt: 80 }] }], attributeCues: [{ name: 'Star', settings: [{ fixture: 'fx-31', attribute: 'Gobo', value: 86 }] }], autoloops: [{ ...newLoop, main: { positions: [{ beat: 0, position: 'First' }], cues: [{ beat: 0, cue: 'Star' }] } }] })
    out = readSource(w.export(e2).files).project
    expect([out.venue.positions.map((x) => x.name), out.venue.attributeCues.map((x) => x.name), out.autoloops.map((x) => x.name)]).toEqual([['First'], ['Star'], ['Gold Pulse']])
  })
  it('repairs a project whose folders list cues that are gone, as an earlier version exported', () => {
    const good = files.get('SoundSwitchVenues.bin')!, v = readVenue(good), emptied = writeVenue(good, v, { attributeCues: [] })
    const start = readVenue(emptied).cueList!.start, foldersAt = Buffer.from(good).indexOf(Buffer.from('050001000000040000005200470042', 'hex'))
    const bad = new Uint8Array([...emptied.slice(0, start + 8), ...good.slice(foldersAt)])
    const field = new DataView(bad.buffer), was = new DataView(good.buffer, good.byteOffset)
    for (const at of [8, 12]) if (was.getUint32(at, true)) field.setUint32(at, was.getUint32(at, true) + bad.length - good.length, true)
    expect(readVenue(bad).problems.join()).toContain('do not exist')
    const w = new Workspace(join(root, 'repair')), e = openFiles(w, new Map([...files, ['SoundSwitchVenues.bin', bad]]), 'Bad.ssproj')
    const out = readVenue(w.export(e).files.get('SoundSwitchVenues.bin')!)
    expect([out.problems, out.cueList!.folders!.map((f) => [f.name, f.items.length])]).toEqual([[], [['RGB', 0], ['Strobes', 0], ['Moving Head', 0], ['Smoke', 0], ['Derby', 0]]])
  })
  it('aims at a direction, and remembers where the front is after every position is deleted', () => {
    const w = new Workspace(join(root, 'aim')), e = openFiles(w, files, 'Show.ssproj'), p = w.load(e), head = 'fx-31', before = headSetup(p.venue, p.context, head)
    for (const mount of ['hanging', 'standing'] as const) for (const panReversed of [false, true]) for (const [turn, height] of [[0, 0], [-40, 20], [60, -30], [0, -90], [150, 10]] as const) {
      const setup = { ...before, mount, panReversed }, aim = aimAt(setup, turn, height)
      if (mount === 'standing' && height === -90) { expect(aim).toBeUndefined(); continue }
      const to = poseOf(setup, aim!), r = Math.PI / 180
      expect([to.x, to.y, to.z].map((v) => Math.round(v * 100) / 100 + 0), `${mount} ${turn}/${height}`).toEqual([Math.cos(height * r) * Math.sin(turn * r), Math.cos(height * r) * Math.cos(turn * r), Math.sin(height * r)].map((v) => Math.round(v * 100) / 100 + 0))
    }
    const ids = p.venue.positions.map((x) => x.id)
    w.begin(e, 'clear')
    w.apply(e, { replace: Object.fromEntries(ids.map((x) => [x, null])), delete: ids })
    const now = w.load(e)
    expect(headSetup(now.venue, now.context, head).frontPan).toBe(before.frontPan)
    w.begin(e, 'new position')
    w.apply(e, { positions: [{ name: 'Wide', aim: [head, 'fx-34'].map((fixture) => ({ fixture, pan: 30, tilt: 80 })) }] })
    expect(w.diff(e).map((d) => d.type)).toEqual(['position'])
  })
  it('adds learned facts to the AI Context of a fixture without replacing any', () => {
    const w = new Workspace(join(root, 'learned')), e = openFiles(w, files, 'Show.ssproj'), p = w.load(e)
    w.begin(e, 'learn')
    w.apply(e, { context: { ...p.context, fixtures: { 'fx-31': { context: 'Mine', location: 'Left' } } } })
    for (let i = 0; i < 2; i++) w.apply(e, { learned: { 'fx-31': { context: 'Gobo: 86 star', mount: 'hanging' } } })
    expect(w.load(e).context.fixtures['fx-31']).toEqual({ context: 'Mine\nGobo: 86 star', location: 'Left', mount: 'hanging' })
    expect(() => w.apply(e, { learned: { 'fx-999': { context: 'x' } } })).toThrow(InvalidError)
    const heads = 'MNP 120W MJ-OS-016 Moving Head Light'
    for (const f of ['fx-31', 'fx-34']) w.apply(e, { learned: { [f]: { model: 'Prism: 128 on' } } })
    expect([w.load(e).context.models, w.load(e).context.fixtures['fx-34']]).toEqual([{ [heads]: { context: 'Prism: 128 on' } }, undefined])
    expect(w.diff(e)[0]!.details).toContain(`AI Context of every ${heads}`)
    expect(() => w.apply(e, { learned: { 'fx-999': { model: 'x' } } })).toThrow(InvalidError)
    expect(() => w.apply(e, { context: { ...w.load(e).context, models: { Nothing: { context: 'x' } } } })).toThrow(InvalidError)
  })
  it('keeps a manual link, DMX text and pictures for a model', () => {
    const w = new Workspace(join(root, 'manuals')), e = openFiles(w, files, 'Show.ssproj'), key = 'MNP 120W MJ-OS-016 Moving Head Light'
    const png = Buffer.from('\x89PNG picture', 'latin1'), file = w.addManual(e, '../My Map (1).PNG', png)
    expect(file).toMatch(/^my-map-1-[0-9a-f]{8}\.png$/)
    expect([w.addManual(e, 'My Map (1).png', png), readFileSync(w.manual(e, file)).equals(png)]).toEqual([file, true])
    expect(() => w.addManual(e, 'page.png', Buffer.from('<svg/>'))).toThrow(/not a PNG/)
    expect(() => w.manual(e, '../info.json')).toThrow(/no file/)
    const set = (m: object) => w.apply(e, { context: { ...w.load(e).context, models: { [key]: m } } })
    w.begin(e, 'manual')
    set({ manual: 'https://example.com/a.pdf', dmxMap: 'CH1 Pan', dmxMapFiles: [file] })
    expect(w.validate(e).filter((i) => i.file === 'context.json')).toEqual([])
    for (const bad of [{ manual: 'javascript:alert(1)' }, { dmxMapFiles: ['../info.json'] }]) expect(() => set(bad)).toThrow(InvalidError)
    expect(() => w.apply(e, { learned: { 'fx-31': { manual: 'https://example.com/b.pdf' } } })).toThrow(InvalidError)
    set({ dmxMapFiles: ['gone-00000000.png'] })
    expect(w.validate(e).filter((i) => i.file === 'context.json')).toMatchObject([{ level: 'warning' }])
    w.apply(e, { learned: { 'fx-31': { manual: 'https://example.com/b.pdf' } } })
    expect(w.load(e).context.models[key]!.manual).toBe('https://example.com/b.pdf')
    expect(w.export(e).files.has(file)).toBe(false)
  })
  it('the sheet shows each part and points out what does not fit', () => {
    const p = structuredClone(source.project), star = p.venue.attributeCues.find((c) => c.name === 'MH - Gobo Star')!
    const text = cueSheet(p, { ...newLoop, slot: 1, main: { intensity: [{ beat: 0, percent: 100 }], colour: [{ from: 0, to: 64, start: '#0000FF', end: '#0000FF' }], cues: [{ beat: 32, cue: star.id }] }, tracks: [{ fixture: 'fx-83', intensity: { active: [{ from: 0, to: 64 }], points: [{ beat: 0, percent: 0 }] } }] } as never)
    for (const s of ['bars 1-8    #0000FF, 100%', 'fx-83 Kinta FX ILS is dark for the whole loop', 'Gobo = 86 is never set at beat 0', 'fx-51 and fx-52 do exactly the same', 'Something changes at bar: 9']) expect(text).toContain(s)
  })
  it('an existing loop can be made longer', () => {
    ws.apply(id, { autoloops: [{ ...ws.load(id).autoloops[0]!, lengthBeats: 128 }] })
    expect(back().autoloops[0]!.lengthBeats).toBe(128)
    ws.undo(id)
    expect(ws.load(id).venue).toEqual(source.project.venue)
  })
})

describe('project folder for Claude', () => {
  const kit = join(import.meta.dirname, '../../..'), data = join(root, 'equipped')
  const ws = new Workspace(data, kit), id = openFiles(ws, files, 'Show.ssproj'), dir = ws.path(id)
  const at = (f: string) => join(dir, f), read = (f: string) => readFileSync(at(f), 'utf8')
  const linksIn = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? [e.name] : e.isDirectory() ? linksIn(join(d, e.name)) : []))
  it('has its own copies of the skills and rules, and no link to anywhere', () => {
    expect(linksIn(dir)).toEqual([])
    for (const [copy, from] of [['.claude/skills/light-designer/SKILL.md', 'skills/light-designer/SKILL.md'], ['.claude/skills/soundswitch-project/SKILL.md', 'skills/soundswitch-project/SKILL.md'], ['.claude/rules/shared.md', 'rules/shared-rules.md']] as const) expect(read(copy)).toBe(readFileSync(join(kit, from), 'utf8'))
    expect(ws.skills(id)).toMatchObject({ outdated: false, edited: [] })
  })
  it('notices a newer version, and updating replaces only what the app put there', () => {
    const newer = join(root, 'kit'), w = new Workspace(data, kit)
    for (const d of ['skills', 'rules', 'ssd']) cpSync(join(kit, d), join(newer, d), { recursive: true })
    writeFileSync(at('CLAUDE.md'), 'mine'); writeFileSync(at('.claude/rules/mine.md'), 'my rule'); mkdirSync(at('.claude/skills/own')); writeFileSync(at('.claude/skills/own/SKILL.md'), 'own')
    const before = w.skills(id)!.latest.version
    // A newer kit: one skill changed, one retired, one new.
    writeFileSync(join(newer, 'skills/light-designer/SKILL.md'), 'better'); rmSync(join(newer, 'skills/soundswitch-project'), { recursive: true })
    mkdirSync(join(newer, 'skills/extra')); writeFileSync(join(newer, 'skills/extra/SKILL.md'), 'extra')
    const next = new Workspace(data, newer)
    expect(next.skills(id)).toMatchObject({ outdated: true, installed: { version: before }, edited: [] })
    expect(read('.claude/skills/light-designer/SKILL.md')).not.toBe('better')
    writeFileSync(at('.claude/rules/shared.md'), 'edited here')
    expect(next.skills(id)!.edited).toEqual(['rules/shared.md'])
    next.updateSkills(id)
    expect(next.skills(id)).toMatchObject({ outdated: false, edited: [] })
    expect(readdirSync(at('.claude/skills')).sort()).toEqual(['extra', 'light-designer', 'own'])
    expect([read('.claude/skills/light-designer/SKILL.md'), read('.claude/rules/mine.md'), read('CLAUDE.md'), read('.claude/rules/shared.md') === 'edited here']).toEqual(['better', 'my rule', 'mine', false])
    expect(readdirSync(at('.claude')).sort()).toEqual(['ai-version.json', 'rules', 'skills'])
    ws.updateSkills(id); new Workspace(data, kit)
    expect(ws.skills(id)!.outdated).toBe(false)
  })
  it.skipIf(process.platform === 'win32')('replaces the links of earlier versions without touching what they point to', () => {
    rmSync(at('.claude'), { recursive: true }); rmSync(at('ssd')); mkdirSync(at('.claude/skills'), { recursive: true }); mkdirSync(at('.claude/rules'))
    symlinkSync(join(kit, 'skills/light-designer'), at('.claude/skills/light-designer')); symlinkSync(join(kit, 'rules/shared-rules.md'), at('.claude/rules/shared.md')); symlinkSync(join(kit, 'ssd'), at('ssd'))
    expect(ws.skills(id)).toMatchObject({ outdated: true, edited: [] })
    ws.updateSkills(id)
    expect([linksIn(dir), ws.skills(id)!.outdated, existsSync(join(kit, 'skills/light-designer/SKILL.md')), existsSync(join(kit, 'ssd'))]).toEqual([[], false, true, true])
  })
  it('ssd works from inside the folder and protects edits made in the app', () => {
    const run = ssdIn(dir, { SSD_DATA: '/nonexistent' })
    expect(run('describe')).toContain('fx-31')
    writeFileSync(join(dir, '.claude/rules/extra.md'), 'No red'); expect(run('rules')).toContain('No red')
    ws.apply(id, { rename: { 'loop-001': 'Mine' } }, { source: 'app' })
    expect(() => run('undo')).toThrow(/made by the user/)
    expect(run('undo', '--force')).toContain('Reverted')
  })
  it('is still listed after a restart, with its changes', () => {
    ws.apply(id, { rename: { 'loop-001': 'Kept' } }, { source: 'app' })
    const again = new Workspace(data, kit)
    expect(again.list()).toMatchObject([{ id, name: 'Show', autoloops: 108, changeSets: 1 }])
    expect(again.load(id).autoloops[0]!.name).toBe('Kept')
  })
})
