import { IO, type Look } from '../packages/codec/src/index.ts'

/**
 * Writes a SoundSwitch venue file from a description, so that no test needs anybody's project. Written against the files SoundSwitch
 * itself makes, not with the reader's own grammar, so a mistake in the reader does not hide in here too.
 */
export interface MadeAttribute { type: number; name: string; channel: number; fine?: number; wheel?: { name: string; argb: number; from: number; to: number }[] }
/** `modes[mode][cell]` is a list of attributes. */
export interface MadeProfile { guid: string; name: string; maker: string; modes: { name: string; channels: number; cells: { name: string; attributes: MadeAttribute[] }[] }[] }
/** `cells` are the track rows of a light with several parts; every other light has just `row`. */
export interface MadeFixture { row: number; name: string; profile: string; address: number; mode?: number; controlGroup?: number; cells?: { row: number; name: string }[] }
export interface MadeGroup { row: number; name: string; tracks: (number | MadeGroup)[] }
export interface MadeVenue { guid: string; name: string; profiles: MadeProfile[]; fixtures: MadeFixture[]; tracks?: (number | MadeGroup)[]; looks?: Record<number, Partial<Look>> }
export interface MadePosition { guid: string; name: string; values: Record<string, { row: number; pan: number; tilt: number }[]> }
export interface MadeCue { guid: string; name: string; values: Record<string, { row: number; attribute: number; value: number }[]> }
export interface MadeFile { version?: 10 | 11; venues: MadeVenue[]; positions: MadePosition[]; cues: MadeCue[]; folders?: { name: string; row: number; items: number[] }[]; staleBanks?: string[] }

const LOOKS = 32, MORE = 96
export const deviceOf = (row: number) => row - 1
const EMPTY: Look = { name: '', intensity: [], strobe: [], colour: [], position: [], attributes: [] }

export function venueFile(f: MadeFile): Uint8Array {
  const io = new IO(), u = (...v: number[]) => { for (const x of v) io.u32(x) }, version = f.version ?? 11
  const refs: { at: number; size: number }[] = []
  u(0x5509aaaa, 3, 0, 0, version, f.venues.length)
  for (const v of f.venues) {
    u(4); io.guid(v.guid); u(1); io.wstr(v.name)
    u(15, 2, v.profiles.length)
    for (const p of v.profiles) profile(io, p)

    // The patch: each light with its cells, each of which the footer points at.
    const first = refs.length, numbers = new Map<number, number>()
    if (v.fixtures.length) u(1, v.fixtures.length, -v.fixtures.length)
    for (const x of v.fixtures) {
      const cells = x.cells ?? [{ row: x.row, name: x.name }], a = io.pos, own = refs.push({ at: a, size: 0 })
      u(0x80000000 + own, 1, 7, cells.length, -cells.length)
      for (const c of cells) {
        const at = io.pos, n = refs.push({ at, size: 0 })
        numbers.set(c.row, n)
        u(0x80000000 + n, 2, 5, 1); io.wstr(`Fixture ${c.row}`); u(-1, 1, 1, 0, 1, 1, 0)
        refs[n - 1]!.size = io.pos - at; u(at + 4) // every light and part ends with its own place in the file
      }
      for (let i = 0; i < 16; i++) io.u8(0)
      io.guid(x.profile)
      io.u8(0); u(x.mode ?? 0, x.address, 1000 + x.row, 0, x.controlGroup ?? 0)
      refs[own - 1]!.size = io.pos - a; u(a + 4)
    }
    u(refs.length - first, 0)
    let index = 0
    for (const [row, number] of numbers) { u(index++, 1, number, 1); io.wstr('Un-named'); u(row, 2, row * 10, row * 10 + 1, deviceOf(row), 7, 0, 0) }
    u(0xffff, 1, 0)

    const names = new Map(v.fixtures.flatMap((x) => (x.cells ?? [x]).map((c) => [c.row, c.name] as const)))
    const track = (t: number | MadeGroup) => {
      if (typeof t === 'number') { u(1, 3, 2, t, 1); io.wstr(names.get(t)); u(deviceOf(t), 0xffffe100); return }
      u(0, 3, 2, t.row, 1); io.wstr(t.name); u(1); io.wstr(t.name); u(t.tracks.length)
      t.tracks.forEach(track)
      u(0xffa64aed)
    }
    const tracks = v.tracks ?? [...names.keys()]
    u(200, tracks.length)
    tracks.forEach(track)
  }

  const list = <T>(items: { guid: string; name: string; values: Record<string, T[]> }[], head: number[], perVenue: number[], one: (x: T) => void, folders: MadeFile['folders'] = []) => {
    u(2)
    items.forEach((e, i) => {
      u(i, ...head, Object.keys(e.values).length)
      for (const [venue, values] of Object.entries(e.values)) { io.guid(venue); u(...perVenue, values.length); values.forEach(one) }
      u(1); io.wstr(e.name); u(0xff13e5aa); io.guid(e.guid)
    })
    u(-1, items.length, ...items.keys())
    io.u16(folders.length)
    for (const x of folders) { u(1); io.wstr(x.name); io.u16(x.row); io.u16(x.items.length); u(...x.items) }
  }
  list(f.positions, [2], [2], (a) => { u(a.row, 1); for (const v of [a.pan, a.pan, a.tilt, a.tilt]) io.u16(v) })

  const slot = (v: MadeVenue, n: number): Look => ({ ...EMPTY, name: String(n), ...v.looks?.[n] })
  const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i)
  u(3, 0, 3, f.venues.length + (f.staleBanks?.length ?? 0))
  for (const g of f.staleBanks ?? []) { io.guid(g); u(1, LOOKS); for (const n of range(1, LOOKS)) look(io, { ...EMPTY, name: `Gone ${n}` }) }
  for (const v of f.venues) { io.guid(v.guid); u(1, LOOKS); for (const n of range(1, LOOKS)) look(io, slot(v, n)) }
  list(f.cues, [1], [1, 1], (s) => u(1, s.row, s.attribute, s.value), f.folders)
  if (version === 11) {
    u(3); io.u8(0); u(f.venues.length)
    for (const v of f.venues) {
      io.guid(v.guid); u(2)
      for (const n of range(LOOKS + 1, MORE)) look(io, slot(v, n))
      for (const n of range(1, LOOKS + MORE)) { const l = slot(v, n); u(6); io.u8(l.intensity.length + l.strobe.length + l.colour.length + l.position.length + l.attributes.length ? 0 : 1); u(0, 0, 0, 0, 0) }
    }
  }

  const footer = io.pos
  io.u8(1); io.u8(0); u(1, -1); io.guid('FE79A4F2-7DBB-11D3-9201-566D99000000'); u(0)
  const list2 = io.pos
  u(1, refs.length, -refs.length)
  for (const r of refs) u(1, r.at, r.size, 0)
  u(1, -1, 7)
  for (const c of 'Default') io.u8(c.charCodeAt(0))
  io.patchU32(8, footer); io.patchU32(12, list2)
  return io.done()
}

function profile(io: IO, p: MadeProfile) {
  const u = (...v: number[]) => { for (const x of v) io.u32(x) }
  u(0x80000001, 0, 14)
  const at = io.pos
  u(1); io.wstr(p.name); u(1); io.wstr(p.maker); u(0); io.guid(p.guid); io.u8(1); io.u8(1); u(1, 1, 1, 0, 4, 1)
  p.modes.forEach((m, i) => {
    if (i) u(4, 1)
    for (const c of m.cells) {
      u(3, 5, c.attributes.length)
      for (const a of c.attributes) {
        u(2, a.type, 1); io.wstr(a.name); u(1, 1); io.u16(0); u(a.fine === undefined ? 1 : 2, a.channel, a.fine ?? a.channel, 1, a.wheel?.length ?? 0)
        for (const w of a.wheel ?? []) { u(4); io.u16(w.from); io.u16(w.to); u(1); io.wstr(w.name); u(1, w.argb, 0) }
        u(0, 255)
      }
      u(1); io.wstr(c.name); io.u8(0)
    }
    // A light with parts, or whose maker named the mode, has an object of its own here.
    if (m.cells.length > 1) { u(1, 2, 0, 1); io.wstr('SSON') } else u(0)
    u(m.channels, 1); io.wstr(m.name)
  })
  u(0, 0, 0, at - 8) // like lights, a profile ends with its own place in the file
}

function look(io: IO, l: Look) {
  const u = (...v: number[]) => { for (const x of v) io.u32(x) }
  u(5, 1); io.wstr(l.name)
  for (const list of [l.intensity, l.strobe]) { u(list.length); for (const e of list) { u(e.key); io.f64(e.value) } }
  u(l.colour.length); for (const e of l.colour) u(e.key, e.argb, e.extra ?? 0)
  u(l.position.length); for (const e of l.position) { u(e.key); io.guid(e.guid) }
  u(l.attributes.length); for (const e of l.attributes) u(1, e.row, e.attribute, e.value)
}
