import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BUTTON_FILES, readAutoloop, readVenueButtons, readVenues, sameBytes } from '@ssd/codec'
import { alike } from '../src/rig.ts'
import type { Fixture } from '../src/schema.ts'
import { readTranslated, translatedOnly } from '../src/linked.ts'
import { cueSheet, diffProjects, fixtureChanges, groupsOf, inVenue, applyChanges, shownIn, treeOf, InvalidError, lightAt, membersOf, mergeProjects, packExtra, readSource, seen, unpackExtra, translateFor, Workspace, writeFolder, writeProject, type Changes, type Project } from './helpers.ts'
import { BAR, CLUB, EMPTY_VENUE, showFiles, tourFiles, writeFiles } from '../../../testkit/show.ts'
import { ssdIn } from '../../../testkit/ssd.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'ssd-venues-'))), files = tourFiles(), source = readSource(files), base = source.project, tag = BAR.slice(0, 4).toLowerCase()
beforeAll(() => { process.env.SSD_SOUNDSWITCH_CLOSED = '1' })
afterAll(() => rmSync(root, { recursive: true, force: true }))
let n = 0
const setup = () => { const dir = writeFiles(join(root, String(++n), 'Tour.ssproj'), files), ws = new Workspace(join(root, `data-${n}`), join(import.meta.dirname, '../../..')), id = ws.open(dir); ws.begin(id, 'test'); return { dir, ws, id } }
const edit = (f: (p: Project) => void, from = base) => { const p = structuredClone(from); f(p); return p }
const [centre, wall] = base.venue.positions.map((p) => p.id) as [string, string]
const issues = (ws: Workspace, id: string, c: Changes) => { try { ws.apply(id, c) } catch (e) { if (e instanceof InvalidError) return e.issues.map((i) => i.message).join('\n'); throw e } throw new Error('expected a rejection') }

describe('reading', () => {
  it('knows which lights are the same kind: same model and mode, and the same part of a light', () => {
    const [front, left, right, spot, mover, par] = base.venue.fixtures as [Fixture, Fixture, Fixture, Fixture, Fixture, Fixture]
    expect([alike(left, right), alike(front, left), alike(left, spot), alike(mover, par), alike(mover, mover)]).toEqual([true, false, false, false, true])
  })
  it('shows every venue in one project, the one with lights first', () => {
    expect(base.venue.venues).toEqual([{ id: CLUB, name: 'Club', lookSlots: 128 }, { id: EMPTY_VENUE, name: 'Blank Venue', lookSlots: 128, tag: '00b1' }, { id: BAR, name: 'Bar', lookSlots: 128, tag }])
    expect(base.venue.fixtures.map((f) => [f.id, f.name, f.venue, f.controlGroup])).toEqual([['fx-10', 'Par front', CLUB, 1], ['fx-11', 'Par left', CLUB, 2], ['fx-12', 'Par right', CLUB, undefined], ['fx-13', 'Spot', CLUB, undefined], [`fx-${tag}-11`, 'Mover', BAR, undefined], [`fx-${tag}-12`, 'Par', BAR, undefined], [`fx-${tag}-13`, 'MASTER', BAR, undefined]])
    expect(base.staticLooks.map((l) => [l.id, l.venue, l.name])).toEqual([['look-001', CLUB, 'Club red'], ['look-040', CLUB, 'Club late'], [`look-${tag}-001`, BAR, 'Bar UV']])
    expect(base.venue.positions.map((p) => p.aim.map((a) => a.fixture))).toEqual([['fx-13', `fx-${tag}-11`], ['fx-13']])
  })
  it('knows what each light can do in its mode, and each part of a bigger light', () => {
    const f = (id: string) => base.venue.fixtures.find((x) => x.id === id)!
    expect([f('fx-10').dmx.channels, f('fx-11').dmx.channels, f('fx-10').capabilities.strobe, f('fx-11').capabilities.strobe]).toEqual([7, 3, true, false])
    expect([f(`fx-${tag}-11`), f(`fx-${tag}-12`), f(`fx-${tag}-13`)].map((x) => [x.capabilities.position, x.capabilities.colour])).toEqual([[true, 'none'], [false, 'rgb'], [false, 'none']])
  })
  it('knows the groups, and the tracks they have in a loop', () => {
    expect(base.venue.groups!.map((g) => [g.id, g.name, membersOf(base.venue, g).map((f) => f.id)])).toEqual([['gr-2', 'Pars', ['fx-10', 'fx-11', 'fx-12']], ['gr-3', 'Back', ['fx-11', 'fx-12']], [`gr-${tag}-2`, 'Party Bar', [`fx-${tag}-11`, `fx-${tag}-12`, `fx-${tag}-13`]]])
    expect(groupsOf(base.venue, 'fx-11').map((g) => g.id)).toEqual(['gr-3', 'gr-2'])
    expect(base.autoloops[0]!.tracks.map((t) => t.fixture)).toEqual(['gr-2', 'gr-3', 'fx-11', `gr-${tag}-2`, `fx-${tag}-12`])
  })
  it('plays the track nearest to the light: its own, its group, the group around that, and then the main track', () => {
    const at = (id: string, beat: number) => { const l = lightAt(base.venue, base.autoloops[0]!, base.venue.fixtures.find((f) => f.id === id)!, beat); return [l.colour, l.level] }
    expect([2, 6, 12, 20].map((b) => at('fx-11', b))).toEqual([['#FFFF00', 40], ['#00FF00', 40], ['#FF0000', 100], ['#0000FF', 100]])
    expect([at('fx-10', 2), at('fx-13', 2)[1]]).toEqual([['#FF0000', 40], 100])
    const sheet = cueSheet(base, base.autoloops[0]!)
    for (const s of ['VENUE Club', 'VENUE Bar', 'in gr-3 Back, in gr-2 Pars', 'Groups with a track here: gr-2 Pars (fx-10, fx-11, fx-12)']) expect(sheet).toContain(s)
  })
  it('shows one venue at a time without losing the rest', () => {
    const p = inVenue(base, BAR)
    expect([p.venue.fixtures.length, p.venue.groups!.length, p.staticLooks.map((l) => l.name), p.autoloops]).toEqual([3, 1, ['Bar UV'], base.autoloops])
    expect(inVenue(readSource(showFiles()).project, 'x').staticLooks).toHaveLength(27)
  })
  it('a project with one venue and no groups says nothing about either', () => {
    const p = readSource(showFiles()).project
    expect([p.venue.venues, p.venue.groups, p.venue.fixtures.some((f) => 'venue' in f || 'controlGroup' in f), p.staticLooks.some((l) => 'venue' in l)]).toEqual([undefined, undefined, false, false])
  })
})

describe('writing', () => {
  const same = (a: typeof files, b: typeof files) => [...a].filter(([k, v]) => !b.has(k) || !sameBytes(v, b.get(k)!)).map(([k]) => k)
  it('changes nothing when nothing was edited, and finds nothing to clean', () => {
    for (const clean of [false, true]) { const out = writeProject(source, base, { clean }); expect([same(files, out.files), out.cleaned]).toEqual([[], []]) }
  })
  it('writes tracks, looks, positions and cues to their own venue only', () => {
    const p = edit((q) => {
      q.autoloops[0]!.tracks.find((t) => t.fixture === `gr-${tag}-2`)!.colour = [{ from: 0, to: 4, start: '#FFFFFF', end: '#FFFFFF' }]
      q.staticLooks[2]!.name = 'Renamed'; q.venue.positions[0]!.aim[1]!.pan = 77; q.venue.attributeCues[1]!.settings[0]!.value = 12
    }), out = writeProject(source, p, { clean: true }).files, before = readVenues(files.get('SoundSwitchVenues.bin')!), after = readVenues(out.get('SoundSwitchVenues.bin')!)
    const at = (list: typeof before, venue: string) => { const v = list.find((x) => x.guid === venue)!; return [v.fixtures, v.groups, v.positions, v.attributeCues, v.looks.map(({ start: _s, end: _e, ...l }) => l)] }
    expect(at(after, CLUB)).toEqual(at(before, CLUB))
    expect(at(after, BAR)).not.toEqual(at(before, BAR))
    const [a, b] = [files, out].map((f) => readAutoloop(f.get('SSAutoLoop1.ssfile')!))
    expect(b!.sections.find((s) => s.venue === CLUB)).toEqual(a!.sections.find((s) => s.venue === CLUB))
    expect(readSource(out).project).toEqual(p)
  })
  it('gives a new loop a track for every light and group of every venue', () => {
    const out = writeProject(source, edit((p) => { p.autoloops.push({ ...p.autoloops[0]!, id: 'new', slot: 2, name: 'New' }); p.banks.banks[0]!.loops.push('new') }), { clean: true }).files, f = readAutoloop(out.get('SSAutoLoop2.ssfile')!)
    expect(f.sections.map((s) => [s.venue, s.tracks.map((t) => t.id)])).toEqual([[CLUB, [2, 3, 10, 11, 12, 13]], [EMPTY_VENUE, []], [BAR, [2, 11, 12, 13]]])
    expect(f.rowDefaults).toHaveLength(10)
  })
})

describe('editing', () => {
  it('programs a group, and refuses what none of its lights can do', () => {
    const { ws, id } = setup(), loop = ws.load(id).autoloops[0]!, track = (t: object) => ({ autoloops: [{ ...loop, tracks: [t] }] }) as Changes
    ws.apply(id, track({ fixture: 'gr-3', colour: [{ from: 0, to: 32, start: '#00FFFF', end: '#00FFFF' }] }))
    expect(readSource(ws.export(id).files).project.autoloops[0]!.tracks).toEqual([{ fixture: 'gr-3', colour: [{ from: 0, to: 32, start: '#00FFFF', end: '#00FFFF' }] }])
    expect(issues(ws, id, track({ fixture: 'gr-3', movements: [{ from: 0, to: 4, shape: 'circle', speed: { start: 1, end: 1 }, size: { start: 1, end: 1 } }] }))).toMatch(/gr-3 \(Back\) cannot move/)
    expect(issues(ws, id, track({ fixture: 'gr-9' }))).toMatch(/no fixture or group "gr-9"/)
    expect(issues(ws, id, { staticLooks: [{ schema: 'static-look/v1', id: 'x', name: 'X', fixtures: [{ fixture: 'gr-2', intensity: 5 }] }] })).toMatch(/is a group; a static look names each fixture/)
  })
  it('puts a look in the venue of its lights, in the first free slot there', () => {
    const { ws, id } = setup(), look = (o: object) => ({ staticLooks: [{ schema: 'static-look/v1', id: 'x', name: 'X', fixtures: [{ fixture: `fx-${tag}-12`, colour: '#00FF00' }], ...o }] }) as Changes
    ws.apply(id, look({}))
    expect(ws.load(id).staticLooks.find((l) => l.id === 'x')).toMatchObject({ venue: BAR, slot: 2 })
    expect(ws.validate(id).filter((i) => i.level === 'error')).toEqual([])
    ws.apply(id, look({ id: 'y', venue: 'bar', slot: 40 }))
    expect(issues(ws, id, look({ id: 'z', venue: 'Attic' }))).toMatch(/no venue "Attic"/)
    expect(issues(ws, id, look({ id: 'z', venue: 'Club' }))).toMatch(/is in Bar, and this look belongs to Club/)
    expect(issues(ws, id, look({ id: 'z', slot: 1 }))).toMatch(/slot 1 is already used/)
    ws.save(id)
    expect(readVenues(ws.export(id).files.get('SoundSwitchVenues.bin')!).map((v) => [v.looks[1]!.name, v.looks[39]!.name])).toEqual([['2', '40'], ['2', 'Club late'], ['X', 'X']])
  })
  it('needs a new position to aim every head of the venues it is for, not of the others', () => {
    const { ws, id } = setup()
    ws.apply(id, { positions: [{ name: 'Bar only', aim: [{ fixture: `fx-${tag}-11`, pan: 1, tilt: 2 }] }, { id: wall, aim: [{ fixture: `fx-${tag}-11`, pan: 3, tilt: 4 }] }] })
    const back = readSource(ws.export(id).files).project.venue.positions
    expect([back.find((p) => p.name === 'Bar only')!.aim, back.find((p) => p.id === wall)!.aim]).toEqual([[{ fixture: `fx-${tag}-11`, pan: 1, tilt: 2 }], [base.venue.positions[1]!.aim[0], { fixture: `fx-${tag}-11`, pan: 3, tilt: 4 }]])
    expect(issues(ws, id, { positions: [{ name: 'Nothing', aim: [] }] })).toMatch(/does not say where fx-13 and/)
  })
  it('keeps button colours of looks apart by venue', () => {
    const { ws, id, dir } = setup()
    ws.apply(id, { buttonColours: { 'look-001': '#FF0000', [`look-${tag}-001`]: '#00FF00' }, buttonModes: { [`look-${tag}-001`]: 'toggle' } })
    expect(ws.save(id).buttons).toBe(2)
    const seen = readVenueButtons(new Uint8Array(readFileSync(join(dir, 'recordable', BUTTON_FILES.looks)))).flatMap((v) => v.buttons.filter((b) => b.colour !== '#000000').map((b) => [v.venue, b.colour, b.flag]))
    expect(seen.sort()).toEqual([[`{${BAR}}`, '#00FF00', 1], [`{${CLUB}}`, '#FF0000', 0]])
    expect(ws.shownButtons(id)).toMatchObject({ colours: { 'look-001': '#FF0000', [`look-${tag}-001`]: '#00FF00' }, modes: { 'look-001': 'press', [`look-${tag}-001`]: 'toggle' } })
  })
  it('is told to agents, and heads can be aimed one venue at a time', () => {
    const { ws, id } = setup(), ssd = ssdIn(ws.path(id)), text = ssd('describe')
    for (const s of ['VENUES', 'GROUPS', 'gr-2  Pars', 'fx-10, gr-3 (Back)', 'control group 1', '127 static looks in Bar']) expect(text).toContain(s)
    expect([ssd('aim', 'all=0/-20', '--venue', 'bar').includes('fx-13'), ssd('aim', 'all=0/-20').includes('fx-13')]).toEqual([false, true])
  }, 30_000)
})

describe('changes from SoundSwitch', () => {
  it('merges looks of each venue by themselves, and tells what happened to venues and groups', () => {
    const mine = edit((p) => { p.staticLooks[0]!.name = 'Mine'; p.staticLooks.push({ schema: 'static-look/v1', id: 'new', venue: BAR, slot: 2, name: 'New', fixtures: [{ fixture: `fx-${tag}-12`, intensity: 5 }] }) }), theirs = edit((p) => { p.staticLooks[2]!.name = 'Theirs'; p.venue.groups![1]!.members = ['fx-11'] })
    const r = mergeProjects(base, mine, theirs)
    expect([r.conflicts, r.project.staticLooks.map((l) => [l.venue, l.slot, l.name])]).toEqual([[], [[CLUB, 1, 'Mine'], [BAR, 1, 'Theirs'], [BAR, 2, 'New'], [CLUB, 40, 'Club late']]])
    expect(fixtureChanges(base.venue, theirs.venue)).toEqual(['Group "Pars" has other lights in it', 'Group "Back" has other lights in it'])
  })
  it('keeps the ids of a venue when another one, even the main one, is removed', () => {
    const only = (venue: string) => { const p = structuredClone(base.venue); p.venues = p.venues!.filter((v) => v.id !== venue); return p }
    const again = readSource(files, { id: BAR, venues: only(CLUB).venues! }).project
    expect(again.venue.fixtures.filter((f) => f.venue === BAR).map((f) => f.id)).toEqual(base.venue.fixtures.filter((f) => f.venue === BAR).map((f) => f.id))
    expect(new Set(again.venue.fixtures.map((f) => f.id)).size).toBe(7)
  })
  it('imports, and leaves the work in the other venue alone', () => {
    const { dir, ws, id } = setup()
    ws.apply(id, { rename: { 'look-001': 'Mine' } })
    writeFolder(dir, translateFor(readTranslated(dir), (p) => { p.autoloops[0]!.tracks.find((t) => t.fixture === `fx-${tag}-12`)!.colour![0]!.end = '#FFFFFF' }))
    ws.import(id)
    const p = ws.load(id)
    expect([p.staticLooks[0]!.name, p.autoloops[0]!.tracks.at(-1)!.colour![0]!.end]).toEqual(['Mine', '#FFFFFF'])
    ws.save(id)
    expect(readSource(readTranslated(dir)).project.autoloops).toEqual(p.autoloops)
  })
})

describe('white, amber and UV', () => {
  const uvTrack = (p: Project) => p.autoloops[0]!.tracks.find((t) => t.colour?.some((c) => c.startExtra))!
  it('are in the bytes SoundSwitch uses for them', () => {
    expect([packExtra({ amber: 1 }), packExtra({ white: 1 }), packExtra({ uv: 1 }), packExtra({ amber: 255, white: 255, uv: 255 })]).toEqual([0x01000000, 0x00010000, 0x00000100, 0xffffff00])
    expect([unpackExtra(0xff800100), unpackExtra(0), unpackExtra(undefined)]).toEqual([{ white: 128, amber: 255, uv: 1 }, undefined, undefined])
    expect([seen('#000000', { uv: 255 }), seen('#FF0000', { white: 255 }), seen('#000000', { amber: 255 }), seen('#102030', { uv: 255 }, ['white'])]).toEqual(['#9932CC', '#FFFFFF', '#FFBF00', '#102030'])
  })
  it('are read, kept when another colour of the track changes, and written back', () => {
    const { ws, id } = setup(), p = ws.load(id), t = uvTrack(p), light = p.venue.fixtures.find((f) => f.id === t.fixture)!
    expect([light.colourExtras!.map((x) => x.part), t.colour![0]!.startExtra, p.staticLooks.find((l) => l.name === 'Bar UV')!.fixtures[0]]).toMatchObject([['uv'], { uv: 255 }, { colour: '#000000', colourExtra: { uv: 255 } }])
    const loop = p.autoloops[0]!, next = { ...loop, tracks: loop.tracks.map((x) => (x === t ? { ...t, colour: [...t.colour!, { from: 16, to: 20, start: '#FF0000', end: '#000000', startExtra: { white: 0 }, endExtra: { uv: 100, amber: 7, white: 9 } }] } : x)) }
    ws.begin(id, 'uv')
    expect(ws.apply(id, { autoloops: [next] }).map((i) => i.message)).toContainEqual(expect.stringMatching(/has no white or amber/))
    const back = readSource(ws.export(id).files).project
    expect(back.autoloops[0]!.tracks.find((x) => x.fixture === t.fixture)!.colour).toEqual([t.colour![0], { from: 16, to: 20, start: '#FF0000', end: '#000000', endExtra: { white: 9, amber: 7, uv: 100 } }])
    expect(cueSheet(ws.load(id), ws.load(id).autoloops[0]!)).toContain('UV 255')
  })
  it('come back in a project opened before the app knew of them, except where the colour was changed', () => {
    const { ws, id } = setup(), was = ws.load(id), dir = join(ws.path(id), 'project'), strip = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (/^(startExtra|endExtra|colourExtra|colourExtras)$/.test(k) ? undefined : x)))
    writeFileSync(join(dir, 'venue.json'), JSON.stringify({ ...strip(was.venue), schema: 'venue/v2' }))
    for (const [folder, list] of [['autoloops', was.autoloops], ['static-looks', was.staticLooks]] as const) for (const l of list) writeFileSync(join(dir, folder, `${l.id}.json`), JSON.stringify(strip(l)))
    expect(ws.load(id)).toEqual(was)
    expect(ws.validate(id).filter((i) => i.level === 'error')).toEqual([])
    const l = strip(was.autoloops[0]!), t = l.tracks.find((x: { fixture: string }) => x.fixture === uvTrack(was).fixture); t.colour[0].start = '#00FF00'
    writeFileSync(join(dir, 'autoloops', `${l.id}.json`), JSON.stringify(l))
    expect(ws.load(id).autoloops[0]!.tracks.find((x) => x.fixture === t.fixture)!.colour![0]).not.toHaveProperty('startExtra')
  })
})

describe('projects opened with an earlier version', () => {
  /** As that version wrote it: no groups, unnamed attributes by number. */
  const old = (dir: string, f: (v: Record<string, unknown>) => void) => { const at = join(dir, 'project/venue.json'), v = JSON.parse(readFileSync(at, 'utf8')); v.schema = 'venue/v1'; f(v); writeFileSync(at, JSON.stringify(v)) }
  it('gets back what that version could not read, instead of deleting it on export', () => {
    const ws = new Workspace(join(root, 'old')), dir = writeFiles(join(root, 'old-show', 'Show.ssproj'), showFiles()), id = ws.open(dir), was = ws.load(id)
    old(ws.path(id), (v) => {
      const gone = (x: { fixture?: string; id?: string }) => x.fixture !== 'fx-52' && x.id !== 'fx-52'
      v.fixtures = (v.fixtures as { id: string }[]).filter(gone)
      for (const c of v.attributeCues as { settings: { fixture: string }[] }[]) c.settings = c.settings.filter(gone)
    })
    for (const l of [...was.autoloops, ...was.staticLooks]) {
      const at = join(ws.path(id), 'project', 'tracks' in l ? 'autoloops' : 'static-looks', `${l.id}.json`)
      writeFileSync(at, JSON.stringify('tracks' in l ? { ...l, tracks: l.tracks.filter((t) => t.fixture !== 'fx-52') } : { ...l, fixtures: l.fixtures.filter((t) => t.fixture !== 'fx-52') }))
    }
    const now = ws.load(id)
    expect([now.autoloops, now.staticLooks]).toEqual([was.autoloops, was.staticLooks])
    expect([now.venue, ws.validate(id).filter((i) => i.level === 'error')]).toEqual([was.venue, []])
    ws.begin(id, 'x'); ws.apply(id, { rename: { 'loop-001': 'A' } })
    expect(JSON.parse(readFileSync(join(ws.path(id), 'project/venue.json'), 'utf8')).schema).toBe('venue/v4')
  })
  it('refuses one whose venues were mixed up, and says what to do', () => {
    const { ws, id } = setup()
    old(ws.path(id), (v) => { v.id = EMPTY_VENUE; delete v.venues })
    expect(() => ws.load(id)).toThrow(/several venues.*open it again/)
  })
})
it('one venue: opening, saving and reading back stays as it was', () => {
  const s = readSource(showFiles()), out = writeProject(s, s.project, { clean: false }).files
  expect([...translatedOnly(out)].every(([k, v]) => sameBytes(v, showFiles().get(k)!))).toBe(true)
  expect(centre).toBeDefined()
})

describe('grouping lights', () => {
  const groups = (p: Project) => p.venue.groups?.map((g) => [g.id, g.name, g.members.join()])
  const club = [['gr-2', 'Pars', 'fx-10,gr-3'], ['gr-3', 'Back', 'fx-11,fx-12']], bar = [`gr-${tag}-2`, 'Party Bar', `fx-${tag}-11,fx-${tag}-12,fx-${tag}-13`]
  const saved = (p: Project) => readSource(writeProject(source, p, { clean: true }).files, base.venue).project

  it('shows them as a tree, in the order of the lights, and hides a group with the last of its lights', () => {
    const v = inVenue(base, CLUB).venue, plain = (l: ReturnType<typeof treeOf>): unknown[] => l.map((b) => (b.target.members ? [b.target.id, ...plain(b.inside)] : b.target.id)), tree = treeOf(v)
    expect(plain(tree)).toEqual([['gr-2', 'fx-10', ['gr-3', 'fx-11', 'fx-12']], 'fx-13'])
    expect(plain(treeOf({ ...v, fixtures: [...v.fixtures].reverse() }))).toEqual(['fx-13', ['gr-2', ['gr-3', 'fx-12', 'fx-11'], 'fx-10']])
    expect([shownIn(tree, new Set()), shownIn(tree, new Set(['fx-11', 'fx-12'])), shownIn(tree, new Set(['fx-10', 'fx-11'])), shownIn(tree, new Set(v.fixtures.map((f) => f.id)))])
      .toEqual([['gr-2', 'fx-10', 'gr-3', 'fx-11', 'fx-12', 'fx-13'], ['gr-2', 'fx-10', 'fx-13'], ['gr-2', 'gr-3', 'fx-12', 'fx-13'], []])
  })
  it('makes, renames, fills and dissolves groups, and SoundSwitch\'s file says the same', () => {
    const made = applyChanges(base, { groups: [{ name: 'Front', members: ['fx-10', 'fx-13'] }], rename: { 'gr-3': 'Rear' } })
    expect(groups(made)).toEqual([['gr-2', 'Pars', 'gr-3'], ['gr-3', 'Rear', 'fx-11,fx-12'], ['gr-14', 'Front', 'fx-10,fx-13'], bar])
    expect(groups(saved(made))).toEqual(groups(made))
    expect(diffProjects(base, made).map((d) => `${d.kind} ${d.type} ${d.name}: ${d.details.join(', ')}`)).toEqual(['changed group Pars: Par front taken out', 'changed group Rear: renamed from "Back"', 'created group Front: '])
    const flat = applyChanges(made, { delete: ['gr-2', 'gr-3', 'gr-14'] })
    expect(groups(flat)).toEqual([bar]); expect(groups(saved(flat))).toEqual([bar])
    expect(flat.autoloops[0]!.tracks.map((t) => t.fixture)).toEqual(['fx-11', `gr-${tag}-2`, `fx-${tag}-12`]) // the lights keep what is their own
    expect(groups(applyChanges(base, { delete: ['gr-3'] }))).toEqual([['gr-2', 'Pars', 'fx-10,fx-11,fx-12'], bar])
    expect(groups(applyChanges(base, { groups: [{ id: 'gr-3', members: ['fx-12'] }] }))).toEqual([['gr-2', 'Pars', 'fx-10,gr-3,fx-11'], ['gr-3', 'Back', 'fx-12'], bar])
  })
  it('moves nothing else in the file: every light of every venue, look, position and cue reads as before', () => {
    const p = applyChanges(base, { groups: [{ name: 'A group with quite a long name, so that the file grows', members: ['fx-13'] }] }), before = readVenues(files.get('SoundSwitchVenues.bin')!), after = readVenues(writeProject(source, p, { clean: true }).files.get('SoundSwitchVenues.bin')!)
    const rest = (v: (typeof before)[number]) => ({ guid: v.guid, complete: v.complete, problems: v.problems, fixtures: v.fixtures, positions: v.positions, cues: v.attributeCues, looks: v.looks.map(({ start: _s, end: _e, ...l }) => l) })
    expect(after.map(rest)).toEqual(before.map(rest))
    // Everything that stores its own place in the file still stores the right one.
    const own = (d: Uint8Array) => { const v = new DataView(d.buffer, d.byteOffset, d.length), at = (p: number) => v.getUint32(p, true), n: number[] = []; for (let p = 24; p < d.length - 12; p++) if (at(p) >>> 12 === 0x80000 && at(p + 4) < 3) { let hits = 0; for (let q = p + 12; q < d.length - 3; q++) if (at(q) === p + 4) hits++; n.push(hits) } return n }
    const [had, has] = [files, writeProject(source, p, { clean: true }).files].map((f) => own(f.get('SoundSwitchVenues.bin')!)) as [number[], number[]]
    expect([has.length, has.every((n) => n > 0)]).toEqual([had.length, true]); expect(had.length).toBeGreaterThan(8)
    const back = readSource(writeProject(source, p, { clean: true }).files, base.venue), again = writeProject(back, applyChanges(back.project, { delete: ['gr-14'] }), { clean: true }).files.get('SoundSwitchVenues.bin')!
    expect(again.length).toBe(files.get('SoundSwitchVenues.bin')!.length)
  })
  it('lets a loop use a new group at once, by name, also when its file has something old on that number', () => {
    const p = applyChanges(base, { groups: [{ name: 'Front', members: ['fx-10', 'fx-13'] }], autoloops: [{ ...base.autoloops[0]!, tracks: [...base.autoloops[0]!.tracks, { fixture: 'Front', colour: [{ from: 0, to: 4, start: '#FF0000', end: '#FF0000' }] }] }] })
    expect(saved(p).autoloops[0]!.tracks.find((t) => t.fixture === 'gr-14')).toMatchObject({ colour: [{ from: 0, to: 4 }] })
    const old = writeProject(source, p, { clean: true }).files.get('SSAutoLoop1.ssfile')!, stale = readSource(new Map([...files, ['SSAutoLoop1.ssfile', old]]))
    const next = applyChanges(stale.project, { groups: [{ name: 'New', members: ['fx-13'] }] })
    expect(readSource(writeProject(stale, next, { clean: true }).files).project.autoloops[0]!.tracks.some((t) => t.fixture === 'gr-14')).toBe(false)
  })
  it('refuses what cannot be', () => {
    const { ws, id } = setup(), no = (c: Changes) => issues(ws, id, c)
    expect(no({ groups: [{ name: 'Mixed', members: ['fx-10', `fx-${tag}-12`] }] })).toMatch(/is in Bar, and this group is in Club/)
    expect(no({ groups: [{ id: 'gr-3', members: ['gr-2'] }] })).toMatch(/cannot be inside itself/)
    expect(no({ groups: [{ name: 'All', members: ['fx-11', 'fx-12'] }] })).toMatch(/"Back" \(gr-3\) would be left without lights/)
    expect(no({ groups: [{ name: 'Half', members: [`fx-${tag}-12`] }] })).toMatch(/Par is part of one light with 3 parts, so it has to stay in "Party Bar"/)
    expect(no({ groups: [{ name: 'X', members: ['fx-99'] }] })).toMatch(/no fixture or group "fx-99"/)
    ws.apply(id, { groups: [{ name: 'Bar and more', members: [`gr-${tag}-2`] }] }) // the whole light can
    expect(ws.load(id).venue.groups!.map((g) => g.name)).toEqual(['Pars', 'Back', 'Party Bar', 'Bar and more'])
  })
  it('goes through export and back, uses no number twice, and can be undone', () => {
    const { dir, ws, id } = setup()
    ws.apply(id, { groups: [{ name: 'Front', members: ['fx-13'] }] })
    ws.save(id)
    expect([ws.validate(id).filter((i) => i.level === 'error'), ws.soundSwitch(id)!.unsaved, ws.incoming(id)]).toEqual([[], false, undefined])
    expect(readVenues(readFileSync(join(dir, 'SoundSwitchVenues.bin')))[1]!.groups.map((g) => [g.row, g.name])).toEqual([[2, 'Pars'], [3, 'Back'], [200, 'Front']])
    const made = 'gr-200' // the next number according to SoundSwitch's own counter
    ws.begin(id, 'again'); ws.apply(id, { delete: [made] }); ws.save(id)
    ws.begin(id, 'third'); ws.apply(id, { groups: [{ name: 'Other', members: ['fx-13'] }] })
    expect(ws.load(id).venue.groups!.some((g) => g.id === 'gr-201')).toBe(true) // 200 may still be used in tracks SoundSwitch keeps elsewhere
    ws.undo(id)
    expect(ws.load(id).venue.groups!.some((g) => g.name === 'Other')).toBe(false)
  })
  it('merges groups changed here with groups and lights changed in SoundSwitch', () => {
    const colour = [{ from: 0, to: 4, start: '#FF0000', end: '#FF0000' }]
    const mine = applyChanges(base, { groups: [{ name: 'Front', members: ['fx-13'] }], delete: ['gr-3'], autoloops: [{ ...base.autoloops[0]!, tracks: [{ fixture: 'Front', colour }] }] })
    const theirs = applyChanges(base, { groups: [{ name: 'Theirs', members: ['fx-10'] }], rename: { 'gr-2': 'All pars' } }), { project, conflicts } = mergeProjects(base, mine, theirs)
    expect(groups(project)).toEqual([['gr-2', 'All pars', 'fx-11,fx-12,gr-14'], ['gr-14', 'Theirs', 'fx-10'], ['gr-15', 'Front', 'fx-13'], bar])
    expect([conflicts, project.autoloops[0]!.tracks.map((t) => t.fixture)]).toEqual([[], ['gr-15']])
    expect(groups(mergeProjects(base, base, theirs).project)).toEqual(groups(theirs))
    expect(groups(mergeProjects(base, theirs, base).project)).toEqual(groups(theirs))
  })
})
