import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readAutoloop, sameBytes, writeAutoloop } from '@ssd/codec'
import { placesFor } from '../src/playback.ts'
import { usesOf } from '../src/changes.ts'
import { cueSheet, InvalidError, lightAt, readSource, Workspace, type Changes } from './helpers.ts'
import { showFiles, writeFiles } from '../../../testkit/show.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'ssd-own-')))
beforeAll(() => { process.env.SSD_SOUNDSWITCH_CLOSED = '1' })
afterAll(() => rmSync(root, { recursive: true, force: true }))
let n = 0
const setup = () => { const dir = writeFiles(join(root, String(++n), 'Show.ssproj'), showFiles()), ws = new Workspace(join(root, `data-${n}`)), id = ws.open(dir); ws.begin(id, 'test'); return { ws, id } }
const strobe = [{ from: 11, to: 18, start: 10, end: 90 }]
const loopWith = (a: string, b: string) => ({
  schema: 'autoloop/v1' as const, id: 'own', name: 'Own', bank: 1, lengthBeats: 64,
  main: { positions: [{ beat: 0, position: a }, { beat: 32, position: b }], strobe: [{ from: 40, to: 42, start: 50, end: 50 }] },
  tracks: [
    { fixture: 'fx-31', strobe, positions: { active: [{ from: 8, to: 16 }], points: [{ beat: 8, position: b }] } },
    { fixture: 'fx-51', strobe },
  ],
})
const make = () => { const s = setup(), [a, b] = s.ws.load(s.id).venue.positions.map((p) => p.id) as [string, string]; s.ws.apply(s.id, { autoloops: [loopWith(a, b)] }); return { ...s, a, b, loop: () => s.ws.load(s.id).autoloops.find((l) => l.name === 'Own')! } }

describe('strobes and positions on the track of a light', () => {
  it('reach SoundSwitch and come back the same, with a position override region', () => {
    const { ws, id, loop } = make(), { files } = ws.export(id), bytes = files.get(`SSAutoLoop${loop().slot}.ssfile`)!, raw = readAutoloop(bytes)
    const track = raw.sections[0]!.tracks.find((t) => t.id === 31)!
    expect(track.strobe).toEqual([{ a: 1, b: 1, start: 6600, end: 10800, from: 10, to: 90 }])
    expect([track.extraRanges, track.positions.map((p) => p.tick)]).toEqual([[{ start: 4800, end: 9600 }], [4800]])
    expect(sameBytes(writeAutoloop(raw), bytes)).toBe(true)
    expect(readSource(files).project.autoloops.find((l) => l.name === 'Own')!.tracks).toEqual(loop().tracks)
  })
  it('win inside their range, and the main track counts everywhere else', () => {
    const { ws, id, a, b, loop } = make(), v = ws.load(id).venue, at = (f: string, beat: number) => lightAt(v, loop(), v.fixtures.find((x) => x.id === f)!, beat)
    expect([0, 7.9, 8, 15.9, 16, 32].map((x) => at('fx-31', x).position)).toEqual([a, a, b, b, a, b])
    expect([0, 8, 16, 32].map((x) => at('fx-34', x).position)).toEqual([a, a, a, b])
    expect(placesFor(v, loop(), 'fx-31').map((p) => p.beat)).toEqual([0, 8, 16, 32])
    expect([12, 41, 20].map((x) => [at('fx-51', x).strobe, at('fx-34', x).strobe])).toEqual([[true, false], [true, true], [false, false]])
    expect(cueSheet(ws.load(id), loop())).toContain('STROBE')
  })
  it('are counted as uses, replaced with a deleted position, and leave no empty range', () => {
    const { ws, id, a, b, loop } = make()
    expect(usesOf(ws.load(id), b).map((l) => l.name)).toContain('Own')
    ws.apply(id, { delete: [b], replace: { [b]: a } })
    expect(loop().tracks.find((t) => t.fixture === 'fx-31')!.positions!.points).toEqual([{ beat: 8, position: a }])
    const other = make(); other.ws.apply(other.id, { delete: [other.b], replace: { [other.b]: null } })
    expect(other.loop().tracks.find((t) => t.fixture === 'fx-31')).toEqual({ fixture: 'fx-31', strobe })
  })
  it('take a position by name, and are refused where the light cannot do it', () => {
    const { ws, id, a, b, loop } = make(), name = ws.load(id).venue.positions.find((p) => p.id === b)!.name, base = loopWith(a, b)
    ws.apply(id, { autoloops: [{ ...base, id: loop().id, tracks: [{ fixture: 'fx-34', positions: { active: [{ from: 0, to: 4 }], points: [{ beat: 0, position: name }] } }] }] })
    expect(loop().tracks[0]!.positions!.points[0]!.position).toBe(b)
    const refused = (c: Changes) => { try { ws.apply(id, c) } catch (e) { return (e as InvalidError).issues.map((i) => i.message).join('\n') } return '' }
    expect(refused({ autoloops: [{ ...base, id: loop().id, tracks: [{ fixture: 'fx-51', positions: { active: [{ from: 0, to: 4 }], points: [{ beat: 0, position: a }] } }] }] })).toMatch(/cannot move/)
    expect(refused({ autoloops: [{ ...base, id: loop().id, tracks: [{ fixture: 'fx-31', positions: { active: [{ from: 0, to: 4 }], points: [{ beat: 0, position: 'nowhere' }] } }] }] })).toMatch(/no position "nowhere"/)
  })
  it('are added to a project opened before the app knew of them, instead of being deleted on export', () => {
    const { ws, id, loop } = make(), files = ws.export(id).files, dir = writeFiles(join(root, 'old', 'Show.ssproj'), files), old = new Workspace(join(root, 'old-data')), at = old.open(dir), was = old.load(at), l = was.autoloops.find((x) => x.name === 'Own')!
    expect(l.tracks).toEqual(loop().tracks)
    const project = join(old.path(at), 'project'), venue = join(project, 'venue.json')
    writeFileSync(venue, JSON.stringify({ ...JSON.parse(readFileSync(venue, 'utf8')), schema: 'venue/v3' }))
    writeFileSync(join(project, 'autoloops', `${l.id}.json`), JSON.stringify({ ...l, tracks: [] }))
    expect(old.load(at)).toEqual(was)
  })
})
