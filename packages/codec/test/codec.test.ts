import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hiddenLooks, readAutoloop, readLoopIndex, readVenue, sameBytes, writeAutoloop, writeLoopIndex, writeVenue, FormatError } from '../src/index.ts'
import { showFiles } from '../../../testkit/show.ts'

const show = showFiles(), VENUES = 'SoundSwitchVenues.bin'
const SHARED = '/Applications/SoundSwitch.app/Contents/SharedSupport'
const FACTORY = join(SHARED, 'default_autoloops')

/** SoundSwitch's own files are checked too wherever it is installed. */
const factory = existsSync(FACTORY) ? new Map(readdirSync(FACTORY).filter((f) => /\.(ssfile|bin)$/.test(f)).map((f) => [f, new Uint8Array(readFileSync(join(FACTORY, f)))])) : undefined
describe.each([['made-up', show, 108], ['factory', factory, 128]] as const)('%s files', (_n, all, loops) => {
  it.skipIf(!all)('re-encodes every autoloop byte-identically', () => {
    const files = [...all!].filter(([f]) => /^SSAutoLoop\d+\.ssfile$/.test(f))
    expect(files.length).toBe(loops)
    for (const [f, raw] of files) {
      expect(sameBytes(writeAutoloop(readAutoloop(raw)), raw), f).toBe(true)
    }
  })
  it.skipIf(!all)('re-encodes the bank indexes byte-identically', () => {
    for (const f of ['SoundSwitchAutoLoops.bin', 'SoundSwitchAutoLoopsEx.bin']) {
      const raw = all!.get(f)!
      expect(sameBytes(writeLoopIndex(readLoopIndex(raw)), raw), f).toBe(true)
    }
  })
})

describe('venue', () => {
  const raw = show.get(VENUES)!
  const v = readVenue(raw)
  it('links rows to DMX addresses', () => {
    expect(v.problems).toEqual([])
    expect(Object.fromEntries(v.fixtures.map((f) => [f.row, f.address]))).toEqual({ 27: 0, 31: 36, 34: 24, 51: 2, 52: 13, 82: 69, 83: 49 })
  })
  it('reads positions with the values that precede each name', () => {
    expect(v.positions.map((p) => p.name)).toEqual(['Stage Left', 'Stage Right', 'Dance Floor Center', 'Up', 'DJ Booth', 'Down', 'Crossed Over', 'Out'])
    expect(v.positions.every((p) => p.aim.length === 2)).toBe(true)
  })
  it('pairs attribute cues with their own settings', () => {
    expect(v.attributeCues).toHaveLength(36)
    expect(v.attributeCues.find((c) => c.name === 'Smoke ON')!.settings).toEqual([{ row: 27, attribute: 60, value: 0xffffffff }])
    expect(v.attributeCues.find((c) => c.name === 'MH - Gobo Star')!.settings.map((s) => s.row)).toEqual([31, 34])
  })
  it('uses the looks that belong to this venue', () => {
    expect(v.looks).toHaveLength(128)
    expect(v.looks.slice(1, 5).map((l) => l.name)).toEqual(['Strobe 20%', 'RGB Multicolor', 'MH Gobo Mix', 'MH -  Dance Floor'])
  })
  it('reads channels and wheel colours', () => {
    const mover = v.profiles.find((p) => p.name.includes('Moving Head'))!
    expect(Math.max(...mover.attributes.map((a) => a.fineChannel)) + 1).toBe(12)
    expect(mover.wheel.map((w) => [w.name, w.argb.toString(16)])).toContainEqual(['Red', 'ffff0000'])
    expect(mover.wheel).toHaveLength(8)
  })
  it('replacing looks with themselves changes nothing; a resized look keeps everything else', () => {
    const same = new Map(v.looks.map((l, i) => [i, l]))
    expect(sameBytes(writeVenue(raw, v, { looks: same, positions: v.positions, attributeCues: v.attributeCues }), raw)).toBe(true)
    const w = readVenue(writeVenue(raw, v, { looks: new Map([[9, { ...v.looks[2]!, name: 'A much longer name' }]]) }))
    expect(w.looks[9]!.name).toBe('A much longer name')
    const plain = (x: typeof v) => ({ ...x, looks: [], positionList: x.positionList!.items, cueList: x.cueList!.items })
    expect(plain(w)).toEqual(plain(v))
  })
  it('writes looks in banks 2 to 4, and changes nothing else', () => {
    const at = [32, 63, 64, 127], out = writeVenue(raw, v, { looks: new Map(at.map((i) => [i, { ...v.looks[2]!, name: `Look in slot ${i + 1}` }])), positions: v.positions.slice(1), attributeCues: v.attributeCues.slice(1) }), w = readVenue(out)
    const body = ({ start: _s, end: _e, ...l }: (typeof v.looks)[number]) => l
    expect(w.looks.map(body)).toEqual(v.looks.map((l, i) => (at.includes(i) ? { ...body(v.looks[2]!), name: `Look in slot ${i + 1}` } : body(l))))
    expect([w.problems, w.fixtures, w.attributeCues.length]).toEqual([[], v.fixtures, v.attributeCues.length - 1])
    // After our looks only the "empty" byte of the filled slots differs, and putting everything back gives the same file.
    const tail = raw.slice(v.looks[127]!.end)
    for (const i of at) tail[v.lookFlags[i]!.offset] = 0
    expect(sameBytes(out.slice(w.looks[127]!.end), tail)).toBe(true)
    const back = writeVenue(writeVenue(raw, v, { looks: new Map([[127, { ...v.looks[2]!, name: 'x' }]]) }), readVenue(writeVenue(raw, v, { looks: new Map([[127, { ...v.looks[2]!, name: 'x' }]]) })), { looks: new Map([[127, body(v.looks[127]!)]]) })
    expect(sameBytes(back, raw)).toBe(true)
  })
  it('takes the movement effects and fades of a look along to its new slot', () => {
    const end = v.looks[127]!.end, record = (d: Uint8Array, x: typeof v, i: number) => [...d.slice(x.looks[127]!.end + x.lookFlags[i]!.offset + 1, x.looks[127]!.end + x.lookFlags[i]!.end)]
    const marked = raw.slice()
    for (const i of [1, 2, 40]) marked[end + v.lookFlags[i]!.end - 1] = i
    const was = readVenue(marked), body = ({ start: _s, end: _e, ...l }: (typeof v.looks)[number]) => l
    // 2 goes to 40, and what was in 40 fills the hole, so nothing is lost or there twice.
    const out = writeVenue(marked, was, { looks: new Map([[40, body(was.looks[2]!)], [2, body(was.looks[40]!)]]), lookMoves: new Map([[40, 2]]) }), now = readVenue(out)
    expect([1, 2, 40].map((i) => record(out, now, i).at(-1))).toEqual([1, 40, 2])
    expect([now.lookFlags[40]!.hidden, now.lookFlags[2]!.hidden, now.problems]).toEqual([false, true, []])
  })
  it('makes SoundSwitch show the looks it holds, also ones an earlier export left hidden', () => {
    expect(v.lookFlags).toHaveLength(128)
    expect(hiddenLooks(v)).toEqual([])
    const broken = raw.slice()
    broken[v.looks[127]!.end + v.lookFlags[2]!.offset] = 1
    expect(hiddenLooks(readVenue(broken))).toEqual([2])
    expect(sameBytes(writeVenue(broken, readVenue(broken), {}), raw)).toBe(true)
    const none = { name: '3', intensity: [], strobe: [], colour: [], position: [], attributes: [] }
    expect(readVenue(writeVenue(raw, v, { looks: new Map([[2, none]]) })).lookFlags[2]!.hidden).toBe(true)
  })
  it('gives files from before SoundSwitch 2.11 their 32 looks', () => {
    const old = raw.slice(), at = v.looks[32]!.start - 4
    old[at] = 9 // the section is no longer recognised
    expect(readVenue(old).looks).toHaveLength(32)
  })
  it('adding and removing entries renumbers them without gaps, as SoundSwitch does, and moves nothing else', () => {
    const cue = { ...v.attributeCues[26]!, guid: '11111111-2222-3333-4444-555555555555', name: 'Copy' }
    const cues = [...v.attributeCues.filter((_, i) => i !== 3), cue], positions = v.positions.filter((_, i) => i !== 0)
    const out = writeVenue(raw, v, { attributeCues: cues, positions }), w = readVenue(out)
    expect(w.attributeCues.map((c) => c.name)).toEqual(cues.map((c) => c.name))
    expect(w.attributeCues.map((c) => c.index)).toEqual(cues.map((_, i) => i))
    expect(w.attributeCues.at(-1)!.settings).toEqual(cue.settings)
    expect(w.positions.map((p) => [p.name, p.aim])).toEqual(positions.map((p) => [p.name, p.aim]))
    expect([w.fixtures, w.profiles, w.looks.map((l) => l.name)]).toEqual([v.fixtures, v.profiles, v.looks.map((l) => l.name)])
    expect(sameBytes(writeVenue(out, w, { attributeCues: w.attributeCues, positions: w.positions }), out)).toBe(true)
    // Everything after the cue list, up to the end of the file, is the same bytes.
    expect(sameBytes(out.slice(w.cueList!.end), raw.slice(v.cueList!.end))).toBe(true)
  })
  it('keeps every cue in its folder when cues are deleted, added or moved', () => {
    const inFolders = (x: typeof v) => x.cueList!.folders!.map((f) => [f.name, f.row, f.items.map((i) => x.cueList!.items[i]!.name)] as const)
    expect(inFolders(v).map(([n, r, i]) => [n, r, i.length])).toEqual([['RGB', 0, 20], ['Strobes', 1, 5], ['Moving Head', 2, 8], ['Smoke', 3, 2], ['Derby', 4, 0]])
    expect(sameBytes(writeVenue(raw, v, { attributeCues: v.attributeCues, positions: v.positions }), raw)).toBe(true)
    const gone = new Set(v.attributeCues.filter((_, i) => i % 3 === 0).map((c) => c.name))
    const left = [...v.attributeCues.filter((c) => !gone.has(c.name)), { ...v.attributeCues[0]!, guid: v.guid, name: 'New' }]
    const next = readVenue(writeVenue(raw, v, { attributeCues: left }))
    expect(inFolders(next)).toEqual(inFolders(v).map(([n, r, i]) => [n, r, i.filter((c) => !gone.has(c))]))
    expect([next.problems, next.attributeCues.at(-1)!.name]).toEqual([[], 'New'])
    // Loose cues between folders, and folders not stored in row order, keep their places
    const mixed = structuredClone(v), l = mixed.cueList!
    l.folders = [{ name: 'B', row: 2, items: [4, 5] }, { name: 'A', row: 1, items: [2, 3] }]
    const shown = (x: typeof v) => { const root: string[] = x.cueList!.order.map((i) => x.cueList!.items[i]!.name); for (const f of x.cueList!.folders!) { const own = f.items.map((i) => x.cueList!.items[i]!.name); for (const n of own) root.splice(root.indexOf(n), 1); root.splice(f.row, 0, `${f.name}[${own}]`) } return root }
    const drop = v.attributeCues[4]!.name, moved = readVenue(writeVenue(raw, mixed, { attributeCues: v.attributeCues.filter((c) => c.name !== drop) }))
    expect(shown(moved)).toEqual(shown(mixed).map((n) => n.replace(`${drop},`, '')))
    // Any number outside the list is what crashed SoundSwitch.
    for (const x of [next, readVenue(writeVenue(raw, v, { attributeCues: [] }))]) for (const f of x.cueList!.folders!) for (const i of f.items) expect(i).toBeLessThan(x.cueList!.items.length)
  })
  it('finds empty lists again, touches nothing else, and can fill them afterwards', () => {
    const none = writeVenue(raw, v, { attributeCues: [], positions: [] }), e = readVenue(none)
    expect([e.positions, e.attributeCues, e.problems]).toEqual([[], [], []])
    expect(none.length).toBe(raw.length - (v.positionList!.end - v.positionList!.start) - (v.cueList!.end - v.cueList!.start) + 16 + 2 + 134)
    expect(e.looks.map((l) => l.name)).toEqual(v.looks.map((l) => l.name))
    expect(sameBytes(none.slice(e.cueList!.end), raw.slice(v.cueList!.end))).toBe(true)
    for (const part of [{ attributeCues: [] }, { positions: [] }]) { const one = readVenue(writeVenue(raw, v, part)); expect([one.positions.length, one.attributeCues.length]).toEqual('positions' in part ? [0, 36] : [8, 0]) }
    expect(e.cueList!.folders).toEqual(v.cueList!.folders!.map((f) => ({ ...f, items: [] })))
    const again = readVenue(writeVenue(none, e, { attributeCues: v.attributeCues, positions: v.positions }))
    expect([again.attributeCues, again.positions]).toEqual([v.attributeCues, v.positions])
  })
  it.skipIf(!existsSync(SHARED))('reads the demo venue', () => {
    const demo = readVenue(new Uint8Array(readFileSync(join(SHARED, 'default_venue_demo/SoundSwitchVenues.bin'))))
    expect(demo.fixtures.map((f) => f.address).sort((a, b) => a - b)).toEqual([0, 3, 18, 33])
  })
})

it('rejects corrupt input with a clear error', () => {
  expect(() => readAutoloop(new Uint8Array(4))).toThrow(FormatError)
  const raw = show.get('SSAutoLoop1.ssfile')!
  expect(() => readAutoloop(raw.slice(0, 900))).toThrow(FormatError)
})
