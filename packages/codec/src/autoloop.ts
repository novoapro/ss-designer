import { FormatError, IO } from './io.ts'

export const UNSET = 0x80808080
/** Tells SoundSwitch what the movement shapes are. Without exactly this it ignores them, and drops them when it saves. */
export const SHAPES_GUID = '2979B4E8-7CCE-4151-8BBE-716A8DD523FD'
/** What this app wrote before the mistake was found: two bytes swapped. */
const WRONG_GUID = '2979B4E8-CE7C-4151-8BBE-716A8DD523FD', WRONG_BYTES = Buffer.from('e8b479297cce51418bbe716a8dd523fd', 'hex')

export interface IntensityPoint { tick: number; tick2: number; value: number; flag: number }
export interface Range { start: number; end: number }
/** Colours are u32 0xAARRGGBB (bytes B,G,R,A in the file). */
export interface ColourBlock extends Range { from: number; to: number; /** 0xAAWWUU00: amber, white and UV, on lights that have them. */ fromExtra?: number; toExtra?: number }
export interface Placement { tick: number; index: number }
export interface StrobeBlock extends Range { a: number; b: number; from: number; to: number }
/** A built-in movement shape. params = [speed start, speed end, size start, size end]. Shape -1: none stored, so it does nothing. */
export interface MovementBlock extends Range { params: number[]; flag: number; shape: number }
export interface IdIndex { guid: string; index: number }

interface TrackCommon {
  id: number
  intensity: IntensityPoint[]
  colours: ColourBlock[]
  positionMap: IdIndex[]
  positions: Placement[]
  strobe: StrobeBlock[]
  movements: MovementBlock[]
  defA: number; defB: number; defC: number; defD: number
}
export interface FixtureTrack extends TrackCommon {
  /** Ranges where this fixture's intensity replaces the main track's. */
  intensityActive: Range[]
  /** Position override regions: where this fixture's positions replace the main track's. Movements and strobes need none. */
  extraRanges: Range[]
  f4: number
  defE: number
}
export interface MainTrack extends TrackCommon {
  sel: number
  rows: { id: number; a: number; b: number; c: number }[]
}
export interface VenueSection { venue: string; tracks: FixtureTrack[] }
export interface AutoloopFile {
  docver: number
  sections: VenueSection[]
  masterIntensity: number
  tailByte: number
  main: MainTrack
  cueMap: IdIndex[]
  cues: Placement[]
  lengthBars: number
  u8a: number; u8b: number
  /** docver 13: one default per fixture row; null in docver 12. */
  rowDefaults: number[] | null
  footer: { guid: string; venueName: string } | null
}

const range = (io: IO, what: string) => (r: Range): Range => {
  io.k(what, 1, 1)
  return { start: io.i32(r.start), end: io.i32(r.end) }
}

/** Movement blocks are numbered in file order; the footer lists where each reference sits. */
interface Refs { next: number; offsets: number[] }

function common(io: IO, t: Partial<TrackCommon>, middle: () => void) {
  const intensity = io.list(t.intensity, (p) => {
    io.k('intensity point', 2)
    return { tick: io.i32(p.tick), tick2: io.i32(p.tick2), value: io.u32(p.value), flag: io.u8(p.flag) }
  })
  middle()
  const defA = io.u32(t.defA)
  io.k('colour list', 1)
  const colours = io.list(t.colours, (c) => {
    io.k('colour block', 1, 2, 1)
    const start = io.i32(c.start), end = io.i32(c.end)
    const from = io.u32(c.from), fromExtra = io.u32(c.fromExtra), to = io.u32(c.to), toExtra = io.u32(c.toExtra)
    return { start, end, from, to, ...(fromExtra ? { fromExtra } : {}), ...(toExtra ? { toExtra } : {}) }
  })
  const defB = io.u32(t.defB)
  io.k('position list', 2, 1)
  const positionMap = io.list(t.positionMap, (m) => ({ guid: io.guid(m.guid), index: io.u32(m.index) }))
  const positions = io.list(t.positions, (p) => {
    io.k('position', 1, 1)
    const tick = io.i32(p.tick)
    io.k('position', 1)
    return { tick, index: io.u32(p.index) }
  })
  const defC = io.u32(t.defC)
  io.k('strobe list', 1)
  return { intensity, defA, colours, defB, positionMap, positions, defC }
}

const strobeList = (io: IO, items: StrobeBlock[] | undefined) => io.list(items, (s): StrobeBlock => {
  io.k('strobe', 1)
  return { a: io.u32(s.a), b: io.u32(s.b), start: io.i32(s.start), end: io.i32(s.end), from: io.f64(s.from), to: io.f64(s.to) }
})

function movementList(io: IO, items: MovementBlock[] | undefined, refs: Refs): MovementBlock[] {
  io.k('movement list', 1, 1)
  return io.list(items, (m) => {
    io.k('movement', 0, 2)
    const params = [0, 1, 2, 3].map((i) => io.f64(m.params?.[i]))
    const flag = io.u8(m.flag)
    io.k('movement', 1)
    const start = io.i32(m.start), end = io.i32(m.end)
    const at = io.pos, ref = io.u32(m.shape === -1 ? 0 : 0x80000000 + refs.next + 1)
    if (ref === 0) return { params, flag, start, end, shape: -1 }
    if (ref !== 0x80000000 + ++refs.next) throw new FormatError(`movement reference: expected ${0x80000000 + refs.next}, found ${ref} at 0x${at.toString(16)}`)
    refs.offsets.push(at)
    const shapeAt = io.pos
    const shape = io.u32(m.shape)
    io.k('movement', 1)
    io.k('movement self offset', shapeAt)
    return { params, flag, start, end, shape }
  })
}

function fixtureTrack(io: IO, t: Partial<FixtureTrack>, refs: Refs): FixtureTrack {
  const id = io.u32(t.id)
  io.k('fixture row', 4, 1, 1, 0)
  let intensityActive: Range[] = [], f4 = 1
  const c = common(io, t, () => {
    io.k('fixture row', -1, 1, 1)
    intensityActive = io.list(t.intensityActive, range(io, 'intensity range'))
    f4 = io.u32(t.f4)
  })
  const strobe = strobeList(io, t.strobe)
  const defD = io.u32(t.defD)
  io.k('fixture row', 1)
  const extraRanges = io.list(t.extraRanges, range(io, 'extra range'))
  const defE = io.u32(t.defE)
  return { id, ...c, strobe, defD, defE, f4, intensityActive, extraRanges, movements: movementList(io, t.movements, refs) }
}

function mainTrack(io: IO, t: Partial<MainTrack>, refs: Refs): MainTrack {
  const id = io.u32(t.id)
  io.k('main track', 4, 1, 1)
  const sel = io.i32(t.sel)
  const rows: MainTrack['rows'] = []
  const c = common(io, t, () => {
    for (let i = 0; ; i++) {
      const row = t.rows?.[i]
      const rid = io.i32(row ? row.id : -1)
      if (rid === -1) break
      rows.push({ id: rid, a: io.u32(row?.a), b: io.u32(row?.b), c: io.u32(row?.c) })
    }
    io.k('main track', 0, 0)
  })
  const strobe = strobeList(io, t.strobe)
  io.k('main track', 0)
  const defD = io.u32(t.defD)
  return { id, sel, rows, ...c, strobe, defD, movements: movementList(io, t.movements, refs) }
}

function autoloop(io: IO, f: Partial<AutoloopFile>): AutoloopFile {
  const { footerA, footerB } = io.header()
  const refs: Refs = { next: 0, offsets: [] }
  const docver = io.u32(f.docver)
  if (docver !== 12 && docver !== 13) throw new FormatError(`unsupported autoloop version ${docver}`)
  const sections = io.list(f.sections, (s) => {
    io.k('venue section', 4)
    const venue = io.guid(s.venue)
    io.k('venue section', 3)
    const tracks = io.list(s.tracks, (t) => fixtureTrack(io, t, refs))
    io.k('venue section end', 1, 0)
    return { venue, tracks }
  })
  io.k('settings', 1, 1, 1, 0)
  const masterIntensity = io.f64(f.masterIntensity)
  const tailByte = io.u8(f.tailByte)
  io.k('settings', 1, 1, 0)
  if (io.u16(0) !== 0) throw new FormatError('settings: expected zero')
  const main = mainTrack(io, f.main ?? {}, refs)
  io.k('cue section', 1, 0, 0, 1, 1, 0, 1, 1)
  const cueMap = io.list(f.cueMap, (m) => ({ guid: io.guid(m.guid), index: io.u32(m.index) }))
  const cues = io.list(f.cues, (c) => {
    io.k('attribute cue', 1, 1)
    return { tick: io.i32(c.tick), index: io.u32(c.index) }
  })
  const lengthBars = io.u32(f.lengthBars)
  io.k('length', 1)
  const u8a = io.u8(f.u8a), u8b = io.u8(f.u8b)

  const end = io.reading ? footerA || io.bytes.length : 0
  let rowDefaults: number[] | null = f.rowDefaults ?? null
  if (io.reading) rowDefaults = io.pos < end ? [] : null
  if (rowDefaults) {
    const source = f.rowDefaults ?? []
    io.k('row defaults', 1)
    for (let i = 0; io.reading ? io.pos < end : i < source.length; i++) {
      const v = io.u32(source[i])
      if (io.reading) rowDefaults.push(v)
      io.k('row defaults (per-fixture cues are not supported)', 1, 0)
    }
  }

  let footer: AutoloopFile['footer'] = null
  if (io.reading ? footerA : f.footer) {
    const at = io.pos
    if (io.reading && at !== footerA) throw new FormatError(`content ends at 0x${at.toString(16)}, footer starts at 0x${footerA.toString(16)}`)
    if (io.u8(1) !== 1 || io.u8(0) !== 0) throw new FormatError('bad footer')
    io.k('footer', 1, -1)
    const guid = io.guid(f.footer?.guid)
    io.k('footer', 0)
    const bAt = io.pos
    if (io.reading && bAt !== footerB) throw new FormatError('bad footer offset')
    io.k('footer', 1, refs.offsets.length, -refs.offsets.length)
    for (const off of refs.offsets) io.k('footer reference', 1, off, 12, 0)
    io.k('footer', 1, -1)
    const venueName = astr(io, f.footer?.venueName)
    if (!io.reading) { io.patchU32(8, at); io.patchU32(12, bAt) }
    footer = { guid, venueName }
  }
  if (io.reading && io.pos !== io.bytes.length) throw new FormatError(`${io.bytes.length - io.pos} unread bytes at the end`)
  return { docver, sections, masterIntensity, tailByte, main, cueMap, cues, lengthBars, u8a, u8b, rowDefaults, footer }
}

/** Length-prefixed name kept as raw bytes, one char per byte, so any encoding survives. */
function astr(io: IO, v = ''): string {
  const n = io.u32(v.length)
  if (n > 4096) throw new FormatError('bad footer name')
  let out = ''
  for (let i = 0; i < n; i++) out += String.fromCharCode(io.u8(v.charCodeAt(i)))
  return out
}

const hasShapes = (f: AutoloopFile) => [f.main, ...f.sections.flatMap((s) => s.tracks)].some((t) => t.movements.some((m) => m.shape >= 0))
/** Makes sure SoundSwitch can find the movement shapes. Returns whether anything was wrong. */
export function repairFooter(file: AutoloopFile, venueName: string): boolean {
  if (file.footer?.guid === WRONG_GUID) { file.footer = { ...file.footer, guid: SHAPES_GUID }; return true }
  if (file.footer || !hasShapes(file)) return false
  file.footer = { guid: SHAPES_GUID, venueName }
  return true
}
export const footerNeedsRepair = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(WRONG_BYTES)

export const readAutoloop = (bytes: Uint8Array): AutoloopFile => autoloop(new IO(bytes), {})

export function writeAutoloop(file: AutoloopFile): Uint8Array {
  const io = new IO()
  autoloop(io, file)
  return io.done()
}

const UNSET_DEFAULTS = { defA: UNSET, defB: UNSET, defC: UNSET, defD: UNSET }

export function emptyFixtureTrack(id: number, positionMap: IdIndex[]): FixtureTrack {
  return { id, intensity: [], intensityActive: [], f4: 1, colours: [], positionMap, positions: [], extraRanges: [], strobe: [], movements: [], ...UNSET_DEFAULTS, defE: UNSET }
}

export function newAutoloop(venue: { guid: string; name: string }, rows: number[], positionMap: IdIndex[], cueMap: IdIndex[], lengthBars = 16): AutoloopFile {
  return {
    docver: 13,
    sections: [{ venue: venue.guid, tracks: rows.map((id) => emptyFixtureTrack(id, positionMap)) }],
    masterIntensity: 100, tailByte: 1,
    main: {
      id: 2, sel: -1, rows: [2, 3, 4, 5, 6, 7].map((id) => ({ id, a: 1, b: 0, c: 0 })),
      intensity: [], colours: [], positionMap, positions: [], strobe: [], movements: [], ...UNSET_DEFAULTS,
    },
    cueMap, cues: [], lengthBars, u8a: 0, u8b: 1,
    rowDefaults: rows.map(() => UNSET),
    footer: { guid: SHAPES_GUID, venueName: venue.name },
  }
}
