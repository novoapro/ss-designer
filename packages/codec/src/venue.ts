import { FormatError, IO, guidAt, guidBytes } from './io.ts'

export interface WheelColour { name: string; argb: number; from: number; to: number }
/** `mode` and `cell` say which of the profile's DMX modes and which part of the light it belongs to; both count from 0. */
export interface ProfileAttribute { type: number; name: string; channel: number; fineChannel: number; mode: number; cell: number }
export interface Profile { guid: string; name: string; manufacturer: string; attributes: ProfileAttribute[]; wheel: WheelColour[] }
/**
 * One patched fixture, or one part of a fixture that has several: SoundSwitch gives every cell a track of its own.
 * `row` is its autoloop/look track id, `device` its look key. `controlGroup` is 0 for none, or 1 to 4.
 */
export interface PatchedFixture { row: number; device: number; name: string; profile: string; address: number; mode: number; cell: number; cells: number; controlGroup: number }
/** A group in SoundSwitch's track list. It has a track in every loop too. `members` are the rows directly in it: fixtures or other groups. */
export interface FixtureGroup { row: number; name: string; members: number[] }
export interface Position { guid: string; index: number; name: string; aim: { row: number; pan: number; tilt: number }[] }
export interface AttributeCue { guid: string; index: number; name: string; settings: { row: number; attribute: number; value: number }[] }
export interface Look {
  name: string
  intensity: { key: number; value: number }[]
  strobe: { key: number; value: number }[]
  /** `extra` is 0xAAWWUU00: amber, white and UV, on lights that have them. */
  colour: { key: number; argb: number; extra?: number }[]
  position: { key: number; guid: string }[]
  attributes: { row: number; attribute: number; value: number }[]
}
export interface LookSlot extends Look { start: number; end: number }
export interface Venue {
  guid: string; name: string; venueCount: number
  profiles: Profile[]; fixtures: PatchedFixture[]; groups: FixtureGroup[]; positions: Position[]; attributeCues: AttributeCue[]; looks: LookSlot[]
  /** SoundSwitch 2.11 and later: whether it hides each look slot as empty, and where that byte is, counted from the end of the last look. The slot's movement effects and fades follow it, up to `end`. */
  lookFlags: { offset: number; end: number; hidden: boolean }[]
  /** Where the profiles written in this venue start, and its first patched light. */
  profileStarts: number[]; patchStart: number | undefined
  /** Its lights and groups as one tree, and where that is in the file. */
  trackList: TrackList | undefined
  positionList: NamedList<RawAim> | undefined; cueList: NamedList<RawSetting> | undefined
  problems: string[]
  /** False when some of its lights could not be read. Nothing may then be taken for a leftover and cleaned out. */
  complete: boolean
}

/** Runs a speculative parse; undefined when the bytes do not fit. */
function attempt<T>(d: Uint8Array, at: number, parse: (io: IO) => T): T | undefined {
  const io = new IO(d)
  io.pos = at
  try { return parse(io) } catch (e) { if (e instanceof FormatError) return undefined; throw e }
}

function find(d: Uint8Array, needle: Uint8Array, from: number, to = d.length): number {
  outer: for (let i = from; i <= to - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (d[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

const text = (io: IO, max = 128): string => {
  const at = io.pos
  const n = io.u32()
  if (n < 2 || n > max) throw new FormatError('not text')
  io.pos = at
  const s = io.wstr()
  if (/[\u0000-\u001f\ufffe\uffff]/.test(s)) throw new FormatError('not text')
  return s
}

const check = (ok: boolean): void => { if (!ok) throw new FormatError('no match') }

/** What SoundSwitch calls an attribute that its profile gives no name of its own. */
const ATTRIBUTE_NAMES: Record<number, string> = { 1: 'Dimmer', 2: 'Color Wheel', 3: 'Pan', 4: 'Tilt', 8: 'Gobo', 14: 'Red', 15: 'Green', 16: 'Blue', 41: 'Strobe', 106: 'UV' }

function readProfiles(d: Uint8Array, from: number, to: number): { profiles: Profile[]; starts: number[] } {
  const starts: { at: number; p: Profile }[] = []
  for (let at = from; at < to; at++) {
    const p = attempt(d, at, (io) => {
      io.k('p', 1); const name = text(io)
      io.k('p', 1); const manufacturer = text(io)
      io.k('p', 0); const guid = io.guid()
      check(!guid.startsWith('00000000') && io.pos < to)
      return { guid, name, manufacturer, attributes: [], wheel: [] } as Profile
    })
    if (p) starts.push({ at, p })
  }
  starts.forEach(({ at, p }, i) => {
    const end = starts[i + 1]?.at ?? to
    let mode = 0, cell = -1
    for (let q = at; q < end; q++) {
      // Every cell starts with its number of attributes, right before the first one, and a mode ends with its name, followed by the next one.
      if (d[q] === 3 && d[q + 4] === 5 && attempt(d, q, (io) => { io.k('cell', 3, 5); const n = io.u32(); check(n > 0 && n <= 512); io.k('cell', 2); check(io.u32() < 4096); io.k('cell', 1); io.wstr(); return true })) cell++
      if (d[q] === 1 && attempt(d, q, (io) => { io.k('mode', 1); io.wstr(); check(io.u8() <= 1); if (io.u32() === 1) { io.k('mode', 2, 0, 1); io.wstr() } else { io.pos -= 4; io.k('mode', 0) } check(io.u32() <= 512); io.k('mode', 1); text(io); io.k('next mode', 4, 1, 3, 5); return true })) { mode++; cell = -1 }
      const a = attempt(d, q, (io) => {
        io.k('a', 2); const type = io.u32(); io.k('a', 1)
        const name = io.u32() === 1 && io.u16() === 0 ? ATTRIBUTE_NAMES[type] ?? `attribute ${type}` : (io.pos = q + 12, text(io))
        io.k('a', 1, 1); check(io.u16() === 0)
        const size = io.u32(), channel = io.u32(), fineChannel = io.u32()
        check(type > 0 && type < 4096 && (size === 1 || size === 2) && channel < 512 && fineChannel < 512)
        return { type, name, channel, fineChannel, mode, cell: Math.max(0, cell) }
      })
      if (a) p.attributes.push(a)
      const w = attempt(d, q, (io) => {
        io.k('w', 4); const lo = io.u16(), hi = io.u16(); io.k('w', 1)
        const name = text(io)
        io.k('w', 1); const argb = io.u32()
        check(lo <= hi && hi <= 255 && argb >>> 24 === 0xff)
        return { name, argb, from: lo, to: hi }
      })
      if (w && !p.wheel.some((x) => x.from === w.from && x.name === w.name)) p.wheel.push(w)
    }
  })
  const unique = new Map<string, Profile>()
  for (const { p } of starts) if (!unique.has(p.guid)) unique.set(p.guid, p)
  return { profiles: [...unique.values()], starts: starts.map((s) => s.at) }
}

/** One entry of the position or attribute cue list, with a value set per venue. */
export interface Named<T> { index: number; body: { venue: string; values: T[] }[]; name: string; colour: number; guid: string }
/** `v` is pan, pan, tilt, tilt. SoundSwitch writes 65535, 32767 for "never set" and the same number twice otherwise. */
export interface RawAim { row: number; v: number[] }
export interface RawSetting { row: number; attribute: number; value: number }
/** Numbers run 0, 1, 2... without gaps (SoundSwitch renumbers after a deletion); `order` is the display order. */
export interface NamedList<T> { items: Named<T>[]; order: number[]; folders: Folder[] | undefined; start: number; end: number }
/** `row` is the folder's place among the folders and loose entries; `items` are numbers in the list. Undefined in files older than folders. */
export interface Folder { name: string; row: number; items: number[] }

const positionBody = (io: IO, b?: Named<RawAim>['body']) => {
  io.k('position', 2)
  return io.list(b, (s) => {
    const venue = io.guid(s.venue)
    io.k('position', 2)
    return { venue, values: io.list(s.values, (a) => { const row = io.u32(a.row); io.k('position', 1); return { row, v: [0, 1, 2, 3].map((i) => io.u16(a.v?.[i])) } }) }
  })
}
const cueBody = (io: IO, b?: Named<RawSetting>['body']) => {
  io.k('cue', 1)
  return io.list(b, (s) => {
    const venue = io.guid(s.venue)
    io.k('cue', 1, 1)
    return { venue, values: io.list(s.values, (a) => { io.k('cue', 1); return { row: io.u32(a.row), attribute: io.u32(a.attribute), value: io.u32(a.value) } }) }
  })
}

/** Records are {index, values, 1, name, colour, guid}, ended by -1: the name FOLLOWS its values. */
function namedList<T>(io: IO, l: Partial<NamedList<T>>, body: (io: IO, b?: Named<T>['body']) => Named<T>['body']): { items: Named<T>[]; order: number[] } {
  const items: Named<T>[] = []
  for (let i = 0; ; i++) {
    const e = l.items?.[i]
    const index = io.i32(e ? e.index : -1)
    if (index === -1) break
    check(index === i)
    const b = body(io, e?.body)
    io.k('n', 1)
    items.push({ index, body: b, name: io.wstr(e?.name), colour: io.u32(e?.colour), guid: io.guid(e?.guid) })
  }
  check(io.u32(items.length) === items.length)
  const order = items.map((_, i) => io.u32(l.order?.[i]))
  check(new Set(order).size === items.length && order.every((i) => i < items.length))
  return { items, order }
}
/**
 * SoundSwitch looks up every number here without checking it, so one that is not in the list crashes it on opening
 * (AttributesCueLibrary::Read). The version in front of the list says whether folders follow it.
 */
function folderList(io: IO, l?: Folder[]): Folder[] {
  const n = io.u16(l?.length ?? 0), out: Folder[] = []
  for (let i = 0; i < n; i++) {
    const f = l?.[i]
    io.k('folder', 1)
    const name = io.wstr(f?.name), row = io.u16(f?.row), count = io.u16(f?.items.length ?? 0)
    out.push({ name, row, items: Array.from({ length: count }, (_, j) => io.u32(f?.items[j])) })
  }
  return out
}
const hasFolders = (d: Uint8Array, start: number) => d[start - 4] === 2 && !d[start - 3] && !d[start - 2] && !d[start - 1]

/** What SoundSwitch shows, built as it builds it: all entries in order, then each folder takes its own out and goes in at its row. */
type Entry = number | Folder
function tree(order: number[], folders: Folder[]): Entry[] {
  const root: Entry[] = [...order]
  for (const f of folders) {
    for (const i of f.items) { const at = root.indexOf(i); if (at >= 0) root.splice(at, 1) }
    root.splice(Math.min(f.row, root.length), 0, f)
  }
  return root
}

function findNamedList<T>(d: Uint8Array, from: number, to: number, body: (io: IO, b?: Named<T>['body']) => Named<T>['body']): NamedList<T> | undefined {
  for (let at = from; at < to; at++) {
    if (d[at] || d[at + 1] || d[at + 2] || d[at + 3]) continue
    const got = attempt(d, at, (io) => ({ ...namedList<T>(io, {}, body), folders: hasFolders(d, at) ? folderList(io) : undefined, start: at, end: io.pos }))
    if (got?.items.length) return got
  }
  return undefined
}

function look(io: IO, l: Partial<Look>): Look {
  io.k('look', 5, 1)
  const name = io.wstr(l.name)
  const intensity = io.list(l.intensity, (e) => ({ key: io.u32(e.key), value: io.f64(e.value) }))
  const strobe = io.list(l.strobe, (e) => ({ key: io.u32(e.key), value: io.f64(e.value) }))
  const colour = io.list(l.colour, (e) => {
    const key = io.u32(e.key), argb = io.u32(e.argb), extra = io.u32(e.extra)
    return { key, argb, ...(extra ? { extra } : {}) }
  })
  const position = io.list(l.position, (e) => ({ key: io.u32(e.key), guid: io.guid(e.guid) }))
  const attributes = io.list(l.attributes, (e) => {
    io.k('look attribute', 1)
    return { row: io.u32(e.row), attribute: io.u32(e.attribute), value: io.u32(e.value) }
  })
  return { name, intensity, strobe, colour, position, attributes }
}

/**
 * An empty list is only its end marker and a count of 0, too little to recognise by itself, so it is recognised by its
 * neighbours: look banks start right after the positions, and the cues start right after the last look bank.
 * Worked out from how the lists end in every file; the user confirmed SoundSwitch opens a project written this way.
 * Its folders stay: SoundSwitch itself keeps empty ones.
 */
const EMPTY = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 0])
const bank = (io: IO) => { const owner = io.guid(); io.k('looks', 1); const n = io.u32(); check(n > 0 && n <= 1024); for (let i = 0; i < n; i++) look(io, {}); return { owner, end: io.pos } }
/**
 * SoundSwitch 2.11 raised the limit from 32 looks to 128. It left the first bank where it was and put looks 33 to 128 of
 * every venue in a section after the cues: the venue's GUID, 2, the 96 looks, then a record for each of the 128 looks.
 * A record is 6, a byte that is 1 while the slot is empty, the movement effects and two fades. SoundSwitch does not show a
 * look whose byte is 1, whatever the look holds. The rest of the record is copied as it is.
 */
const FIRST_LOOKS = 32, MORE_LOOKS = 96
function findMoreLooks(d: Uint8Array, key: Uint8Array, from: number, to: number): LookSlot[] {
  for (let at = find(d, key, from, to); at >= 0; at = find(d, key, at + 1, to)) {
    const got = attempt(d, at + 16, (io) => { io.k('more looks', 2); const l = lookSlots(io, MORE_LOOKS); check(io.pos <= to); return l })
    if (got) return got
  }
  return []
}
const lookSlots = (io: IO, n: number) => Array.from({ length: n }, (): LookSlot => { const start = io.pos; return { ...look(io, {}), start, end: io.pos } })
const MOVEMENT_EFFECT = 31
function readLookFlags(d: Uint8Array, at: number): Venue['lookFlags'] {
  return attempt(d, at, (io) => Array.from({ length: FIRST_LOOKS + MORE_LOOKS }, () => {
    io.k('look record', 6)
    const offset = io.pos - at, flag = io.u8(), effects = io.u32()
    check(flag <= 1 && effects <= 4096)
    io.pos += effects * MOVEMENT_EFFECT + 16
    check(io.pos <= d.length)
    return { offset, end: io.pos - at, hidden: flag === 1 }
  })) ?? []
}
export const lookIsEmpty = (l: Look) => !(l.intensity.length || l.strobe.length || l.colour.length || l.position.length || l.attributes.length)
/** Looks that hold something but that SoundSwitch does not show. Exports made before this app knew of the byte left them so. */
export const hiddenLooks = (v: Venue) => v.looks.flatMap((l, i) => (v.lookFlags[i]?.hidden && !lookIsEmpty(l) ? [i] : []))
function findEmptyPositions<T>(d: Uint8Array, from: number, to: number): NamedList<T> | undefined {
  for (let at = find(d, EMPTY, from, to); at >= 0; at = find(d, EMPTY, at + 1, to)) {
    const got = attempt(d, at + 8, (io) => { const folders = hasFolders(d, at) ? folderList(io) : undefined, end = io.pos; io.k('looks', 3, 0); io.u32(); const n = io.u32(); check(n > 0 && n <= 4096); bank(io); return { folders, end } })
    if (got) return { items: [], order: [], start: at, ...got }
  }
  return undefined
}
function findEmptyCues<T>(d: Uint8Array, from: number, to: number): NamedList<T> | undefined {
  const needle = new Uint8Array([2, 0, 0, 0, ...EMPTY])
  for (let at = find(d, needle, from, to); at >= 0; at = find(d, needle, at + 1, to)) {
    for (let b = at - 24; b >= Math.max(from, at - 0x10000); b--) {
      if (d[b + 16] !== 1 || d[b + 17] || d[b + 18] || d[b + 19] || d[b + 24] !== 5) continue
      if (attempt(d, b, bank)?.end !== at) continue
      const got = attempt(d, at + 12, (io) => ({ folders: folderList(io), end: io.pos }))
      if (got) return { items: [], order: [], start: at + 4, ...got }
    }
  }
  return undefined
}

/** What one light can do in the mode and part it is patched as. Falls back to the whole profile when that is not marked in it. */
export function attributesOf(venue: Pick<Venue, 'profiles'>, f: Pick<PatchedFixture, 'profile' | 'mode' | 'cell'>): ProfileAttribute[] {
  const all = venue.profiles.find((p) => p.guid === f.profile)?.attributes ?? [], mode = all.filter((a) => a.mode === f.mode), cell = mode.filter((a) => a.cell === f.cell)
  return cell.length ? cell : mode.length ? mode : all
}

type Track = { row: number; name: string; colour: number } & ({ device: number } | { label: string; tracks: Track[] })
/** `next` is the number the next light or group gets. SoundSwitch never uses one twice. */
export interface TrackList { start: number; end: number; next: number; tracks: Track[] }
/** A light, or a group with more of both inside it: SSLXEngine writes them as one tree. */
function trackOf(io: IO, depth = 0): Track {
  const type = io.u32()
  check(type <= 1 && depth < 16)
  io.k('track', 3, 2)
  const row = io.u32()
  io.k('track', 1)
  const name = io.wstr()
  if (type === 1) { const device = io.u32(); return { row, name, device, colour: io.u32() } }
  io.k('group', 1)
  const label = io.wstr()
  const n = io.u32()
  check(n <= 512)
  const tracks = Array.from({ length: n }, () => trackOf(io, depth + 1))
  return { row, name, label, tracks, colour: io.u32() }
}
function putTrack(io: IO, t: Track) {
  const group = 'tracks' in t
  io.u32(group ? 0 : 1); io.k('track', 3, 2); io.u32(t.row); io.k('track', 1); io.wstr(t.name)
  if (group) { io.k('group', 1); io.wstr(t.label); io.u32(t.tracks.length); for (const x of t.tracks) putTrack(io, x) } else io.u32(t.device)
  io.u32(t.colour)
}
/** The colour SoundSwitch gives a new group. */
const GROUP_COLOUR = 0xffa64aed
/** The same lights in other groups. Everything keeps its place; a new group goes to the end, as in SoundSwitch. */
function regrouped(list: TrackList, groups: FixtureGroup[]): Uint8Array {
  const all = new Map<number, Track>(), want = new Map(groups.map((g) => [g.row, g])), inside = new Set(groups.flatMap((g) => g.members)), used = new Set<number>()
  const walk = (l: Track[]) => { for (const t of l) { all.set(t.row, t); if ('tracks' in t) walk(t.tracks) } }
  walk(list.tracks)
  const build = (row: number): Track => {
    const was = all.get(row), g = want.get(row)
    if (used.has(row) || (!g && (!was || 'tracks' in was)) || (g && was && !('tracks' in was))) throw new FormatError(`The groups do not fit the lights: ${row}`)
    used.add(row)
    if (!g) return was!
    const old = was && 'tracks' in was ? was : { name: '', label: '', colour: GROUP_COLOUR }, name = g.name === old.name.trim() ? old.name : g.name
    return { row, name, label: old.label === old.name ? name : old.label, colour: old.colour, tracks: g.members.map(build) }
  }
  const tracks = [...[...all.keys()].filter((r) => want.has(r) || !('tracks' in all.get(r)!)), ...groups.map((g) => g.row).filter((r) => !all.has(r))].filter((r) => !inside.has(r)).map(build)
  if ([...all].some(([row, t]) => !('tracks' in t) && !used.has(row)) || groups.some((g) => !used.has(g.row))) throw new FormatError('The groups leave out a light, or are inside each other.')
  const io = new IO()
  io.u32(Math.max(list.next, ...groups.map((g) => g.row + 1))); io.u32(tracks.length)
  for (const t of tracks) putTrack(io, t)
  return io.done()
}
const venueHead = (io: IO) => { io.k('venue', 4); const guid = io.guid(); io.k('venue', 1); const name = io.wstr(); return { guid, name, at: io.pos } }
/** The tracks end a venue: the next free id, how many there are, and the tree. What follows proves that these are they. */
function findTracks(d: Uint8Array, from: number, to: number, follows: (io: IO) => void): TrackList | undefined {
  for (let at = from; at < to - 8; at++) {
    if (d[at + 2] || d[at + 3] || d[at + 6] || d[at + 7]) continue
    const got = attempt(d, at, (io) => {
      const next = io.u32(), n = io.u32()
      check(next > 0 && n <= 512)
      const tracks = Array.from({ length: n }, () => trackOf(io)), end = io.pos
      follows(io)
      return { start: at, end, next, tracks }
    })
    if (got) return got
  }
  return undefined
}

/** Every venue of the project, in the file's order. The lists of positions and attribute cues are shared: each venue has its own values in them. */
export function readVenues(d: Uint8Array): Venue[] {
  const io = new IO(d), view = new DataView(d.buffer, d.byteOffset, d.byteLength)
  const { footerA, footerB } = io.header()
  const version = io.u32()
  if (version !== 10 && version !== 11) throw new FormatError(`unsupported venue file version ${version}`)
  const venueCount = io.u32()
  check(venueCount > 0 && venueCount <= 1024)
  const first = venueHead(io), shared: string[] = [], end = footerA || d.length

  const refs: number[] = []
  if (footerB) {
    io.pos = footerB
    io.k('venue footer', 1)
    const n = io.u32()
    io.k('venue footer', -n)
    for (let i = 0; i < n; i++) { io.k('venue footer', 1); refs.push(io.u32()); io.u32(); io.k('venue footer', 0) }
  }
  // Each patched fixture has a reference of its own, followed by one for each of its cells. A cell without one is left from a deleted fixture.
  const patched: { at: number; cells: number[] }[] = []
  for (let i = 0; i < refs.length;) {
    const at = refs[i]!, n = attempt(d, at, (r) => { check(r.u32() >>> 31 === 1); r.k('patch', 1, 7); const cells = r.u32(); r.k('patch', -cells); check(cells > 0 && i + cells < refs.length); return cells })
    if (n === undefined) { i++; continue }
    patched.push({ at, cells: refs.slice(i + 1, i + 1 + n) }); i += 1 + n
  }

  /** The shared list of positions. An empty one is too little to recognise by itself, so the look banks after it have to fit too. */
  const start = (r: IO) => {
    const version = r.u32()
    check(version === 1 || version === 2)
    const l = namedList<RawAim>(r, {}, positionBody)
    check(r.pos <= end)
    if (!l.items.length) { if (version === 2) folderList(r); r.k('looks', 3, 0); r.u32(); const n = r.u32(); check(n > 0 && n <= 4096); bank(r) }
  }
  const blocks: (ReturnType<typeof venueHead> & { profiles: Profile[]; profileStarts: number[]; patchStart: number | undefined; fixtures: PatchedFixture[]; groups: FixtureGroup[]; trackList: TrackList | undefined; end: number; problems: string[]; complete: boolean })[] = []
  let head = first
  for (let v = 0; v < venueCount; v++) {
    const problems: string[] = []
    const mine = patched.filter((p) => p.at > head.at), last = v === venueCount - 1
    // The first tracks after the patch that are followed by the next venue, or by the positions after the last one.
    let next: typeof head | undefined
    const follows = (r: IO) => { if (last) start(r); else { next = venueHead(r); r.k('venue', 15) } }
    const found = findTracks(d, last ? mine.at(-1)?.cells.at(-1) ?? head.at : head.at, end, follows)
    if (!found && !last) throw new FormatError(`the venue "${head.name}" could not be read`)
    const stop = found?.end ?? end, own = mine.filter((p) => p.at < stop)
    const patchStart = own[0] ? own[0].at - 24 : stop, { profiles, starts: profileStarts } = readProfiles(d, head.at, patchStart)
    // SoundSwitch does not repeat what an earlier venue has already.
    for (const p of blocks.flatMap((b) => b.profiles)) if (!profiles.some((x) => x.guid === p.guid)) profiles.push(p)
    if (own[0] && view.getUint32(own[0].at - 8, true) !== own.length) problems.push(`${view.getUint32(own[0].at - 8, true)} fixtures are patched in "${head.name}" but ${own.length} were found.`)

    type Patch = Pick<PatchedFixture, 'profile' | 'address' | 'mode' | 'cell' | 'cells' | 'controlGroup'>
    const patches = new Map<number, Patch>()
    let cursor = patchStart
    own.forEach((p, i) => {
      const from = p.cells.at(-1)!, at = find(d, u32le(p.at + 4), from, Math.min(stop, from + 0x2000)), profile = at < 0 ? '' : guidAt(d, at - 37)
      if (at < 0 || !profiles.some((x) => x.guid === profile)) { problems.push(`Patched fixture ${i + 1} could not be read.`); return }
      const group = view.getUint32(at - 4, true)
      p.cells.forEach((c, cell) => patches.set(view.getUint32(c, true) & 0x7fffffff, { profile, address: view.getUint32(at - 16, true), mode: view.getUint32(at - 20, true), cell, cells: p.cells.length, controlGroup: group <= 4 ? group : 0 }))
      cursor = at + 4
    })

    // Devices point back at a cell of a fixture; tracks point at their device.
    const devices = new Map<number, Patch>()
    // They are numbered in a row. Only when that does not find them all: a cell left from a deleted fixture sits between two and breaks the row.
    for (const strict of [true, false]) for (let at = cursor, count = 0; at < stop && devices.size < patches.size; at++) {
      const got = attempt(d, at, (r) => {
        const index = r.u32()
        check(strict ? index === count : index < 1024)
        r.k('d', 1)
        const patch = patches.get(r.u32())
        r.k('d', 1)
        check(text(r) === 'Un-named' || strict); r.u32()
        const cells = r.list<number>(undefined, () => r.u32())
        check(patch !== undefined && (strict || ![...devices.values()].includes(patch)) && cells.length > 0 && cells.every((c, i) => i === 0 || c > cells[i - 1]!))
        return { index, device: r.u32(), patch: patch!, end: r.pos }
      })
      if (got) { devices.set(got.device, got.patch); count = got.index + 1; at = got.end - 1 }
    }

    const fixtures: PatchedFixture[] = [], groups: FixtureGroup[] = []
    const walk = (list: Track[]) => { for (const t of list) {
      if ('tracks' in t) { groups.push({ row: t.row, name: t.name.trim(), members: t.tracks.map((x) => x.row) }); walk(t.tracks); continue }
      const patch = devices.get(t.device)
      if (patch) fixtures.push({ row: t.row, device: t.device, name: t.name.trim(), ...patch })
      else problems.push(`The track "${t.name.trim()}" in "${head.name}" does not belong to a fixture that could be read.`)
    } }
    walk(found?.tracks ?? [])
    if (fixtures.length !== patches.size) problems.push(`${patches.size} fixtures are patched but only ${fixtures.length} could be linked to a track.`)
    blocks.push({ ...head, profiles, profileStarts, patchStart: own[0]?.at, fixtures, groups, trackList: found, end: stop, problems, complete: !!found && !problems.length && !shared.length })
    if (next) head = next
  }

  const after = blocks.at(-1)!.complete || blocks.at(-1)!.end < end ? blocks.at(-1)!.end : patched.at(-1)?.at ?? blocks.at(-1)!.at
  const pos = findEmptyPositions<RawAim>(d, after, end) ?? findNamedList<RawAim>(d, after, end, positionBody)
  if (!pos) shared.push('No moving-head positions were found.')

  // Look banks are keyed by venue GUID.
  const banks = blocks.map((b) => {
    const key = guidBytes(b.guid)
    for (let at = find(d, key, pos?.end ?? after, end); at >= 0; at = find(d, key, at + 1, end)) {
      const got = attempt(d, at + 16, (r) => {
        r.k('looks', 1)
        const n = r.u32()
        check(n > 0 && n <= 1024)
        return lookSlots(r, n)
      })
      if (got) return got
    }
    b.problems.push(venueCount > 1 ? `No static looks bank was found for the venue "${b.name}".` : 'No static looks bank was found for this venue.')
    return []
  })
  const filled = banks.filter((b) => b.length), afterLooks = Math.max(pos?.end ?? after, ...filled.map((b) => b.at(-1)!.end))
  const cue = findEmptyCues<RawSetting>(d, filled.length ? Math.min(...filled.map((b) => b[0]!.start)) - 24 : afterLooks, end) ?? findNamedList<RawSetting>(d, afterLooks, end, cueBody)
  for (const [what, l] of [['positions', pos], ['attribute cues', cue]] as const) {
    if (l?.folders?.some((f) => f.items.some((i) => i >= l.items.length))) shared.push(`Folders of ${what} list entries that do not exist, which crashes SoundSwitch. Exporting repairs this.`)
  }
  const level = (a = 0, b = 0) => (a === 65535 && b === 32767 ? b : a) / 65535

  return blocks.map((b, i): Venue => {
    const { guid, name, profiles, fixtures, groups, problems } = b
    let looks = banks[i]!
    if (looks.length === FIRST_LOOKS) looks = [...looks, ...findMoreLooks(d, guidBytes(guid), cue?.end ?? afterLooks, end)]
    const lookFlags = looks.length === FIRST_LOOKS + MORE_LOOKS ? readLookFlags(d, looks.at(-1)!.end) : []
    if (looks.length === FIRST_LOOKS + MORE_LOOKS && !lookFlags.length) problems.push('Which static looks SoundSwitch shows could not be read. New looks may stay hidden there.')
    const rows = new Set(fixtures.map((f) => f.row))
    const movers = new Set(fixtures.filter((f) => { const types = attributesOf(b, f).map((a) => a.type); return types.includes(3) && types.includes(4) }).map((f) => f.row))
    const mine = <T extends { row: number }>(e: Named<T>, keep: Set<number>) => (e.body.find((s) => s.venue === guid)?.values ?? []).filter((x) => keep.has(x.row))
    return {
      guid, name, venueCount, profiles, fixtures, groups, looks, lookFlags, profileStarts: b.profileStarts, patchStart: b.patchStart, trackList: b.trackList, positionList: pos, cueList: cue, complete: b.complete,
      problems: i === 0 ? [...shared, ...problems] : problems,
      positions: pos?.items.map((p) => ({ guid: p.guid, index: p.index, name: p.name, aim: mine(p, movers).map((a) => ({ row: a.row, pan: level(a.v[0], a.v[1]), tilt: level(a.v[2], a.v[3]) })) })) ?? [],
      attributeCues: cue?.items.map((c) => ({ guid: c.guid, index: c.index, name: c.name, settings: mine(c, rows) })) ?? [],
    }
  })
}
const u32le = (v: number) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24])

/** The venue a project is mostly about: the first that has lights. */
export const mainVenue = (all: Venue[]): Venue => all.find((v) => v.fixtures.length) ?? all[0]!
export const readVenue = (d: Uint8Array): Venue => mainVenue(readVenues(d))

const COLOURS = [0xff13e5aa, 0xffff9d00, 0xff03dfea, 0xff0024f9, 0xff0a81ed, 0xffec1a55, 0xffff0d6a, 0xfffc2015, 0xff29c7b0, 0xff0062ff, 0xff0098ce, 0xfff128c1, 0xff00bae3, 0xffffe900, 0xffffdb06, 0xff00f295]

/** The new list in the wanted order of ids. Untouched entries keep every original value, including other venues'. */
function rebuild<T, W extends { guid: string; name: string }>(what: string, old: NamedList<T> | undefined, want: W[], fresh: (w: W) => Named<T>['body'], fill: (body: Named<T>['body'], w: W) => void) {
  if (!old) throw new FormatError(`This project has no ${what} list to add to. Create the first one in SoundSwitch.`)
  const items = want.map((w, index): Named<T> => {
    const was = old.items.find((e) => e.guid === w.guid)
    const body = was ? structuredClone(was.body) : fresh(w)
    fill(body, w)
    return { index, body, name: w.name, colour: was?.colour ?? COLOURS[index % COLOURS.length]!, guid: w.guid }
  })
  const at = (i: number) => (old.items[i] ? want.findIndex((w) => w.guid === old.items[i]!.guid) : -1)
  const moved = (list: number[]) => list.map(at).filter((i) => i >= 0)
  const kept = moved(old.order), order = [...kept, ...items.map((e) => e.index).filter((i) => !kept.includes(i))]
  if (!old.folders) return { items, order, folders: undefined }
  // The same tree without the deleted entries. New entries go loose at the end.
  const shown = tree(old.order, old.folders).flatMap((e): Entry[] => (typeof e === 'number' ? moved([e]) : [{ ...e, items: moved(e.items) }]))
  const inside = new Set(shown.flatMap((e) => (typeof e === 'number' ? [] : e.items)))
  const root = [...shown, ...order.filter((i) => !inside.has(i) && !shown.includes(i))].map((e, row): Entry => (typeof e === 'number' ? e : { ...e, row }))
  const folders = root.filter((e) => typeof e !== 'number')
  const same = tree(order, folders).every((e, i) => e === root[i])
  // With the loose entries first, every folder lands exactly on its row.
  return { items, order: same ? order : [...root.filter((e) => typeof e === 'number'), ...order.filter((i) => inside.has(i))], folders }
}

export interface VenueEdit { venue: Venue; /** All groups the venue should have. */ groups?: FixtureGroup[]; /** The number the next light or group gets, when a later one is known than the file has. */ next?: number | undefined; positions?: Position[]; attributeCues?: AttributeCue[]; looks?: Map<number, Look>
  /** Looks that changed slot, as new to old (counted from 0): their movement effects and fades go with them. */
  lookMoves?: Map<number, number> }
/** Writes `next` over the venue file: positions, attribute cues and the given look slots of one venue. The rest is copied as it is. */
export const writeVenue = (d: Uint8Array, venue: Venue, next: Omit<VenueEdit, 'venue'> & { prune?: boolean }): Uint8Array => writeVenues(d, [{ venue, ...next }], next.prune)

/**
 * The same for several venues at once. Positions and cues are one list for all of them, so every edit has the same entries in the same
 * order, each with the values of its own venue. `prune` leaves only values for these venues and for lights that are still patched.
 */
export function writeVenues(d: Uint8Array, edits: VenueEdit[], prune = false): Uint8Array {
  const splices: { start: number; end: number; bytes: Uint8Array }[] = [], lead = edits[0]!, known = new Set(edits.map((e) => e.venue.guid))
  const lights = new Map(edits.map(({ venue }) => [venue.guid, new Set([...venue.fixtures, ...venue.groups].map((f) => f.row))]))
  const own = <T>(body: Named<T>['body'], guid: string) => { let s = body.find((x) => x.venue === guid); if (!s) body.push(s = { venue: guid, values: [] }); return s }
  const pruned = <T extends { row: number }>(items: Named<T>[]) => { if (prune) for (const e of items) e.body = e.body.filter((s) => known.has(s.venue)).map((s) => ({ ...s, values: s.values.filter((v) => lights.get(s.venue)!.has(v.row)) })) }
  if (lead.positions) {
    // A venue the new position does not aim at gets an empty list, as SoundSwitch writes it, so its heads are not sent to the middle.
    const fresh = (w: Position) => edits.map(({ venue, positions }) => ({ venue: venue.guid, values: edits.length === 1 || positions?.find((p) => p.guid === w.guid)?.aim.length ? venue.fixtures.map((f) => f.row).sort((a, b) => a - b).map((row) => ({ row, v: [65535, 32767, 65535, 32767] })) : [] }))
    const l = rebuild<RawAim, Position>('position', lead.venue.positionList, lead.positions, fresh,
      (body, { guid }) => { for (const { venue, positions } of edits) {
        const aims = positions?.find((x) => x.guid === guid)?.aim ?? [], before = venue.positions.find((x) => x.guid === guid)
        if (!aims.length && edits.length > 1) continue
        const s = own<RawAim>(body, venue.guid)
        for (const a of aims) {
          const was = before?.aim.find((x) => x.row === a.row)
          if (was && was.pan === a.pan && was.tilt === a.tilt) continue
          const pan = Math.round(a.pan * 65535), tilt = Math.round(a.tilt * 65535)
          s.values = [...s.values.filter((x) => x.row !== a.row), { row: a.row, v: [pan, pan, tilt, tilt] }].sort((x, y) => x.row - y.row)
        }
      } })
    pruned(l.items)
    const io = new IO()
    namedList(io, l, positionBody)
    if (l.folders) folderList(io, l.folders)
    splices.push({ start: lead.venue.positionList!.start, end: lead.venue.positionList!.end, bytes: io.done() })
  }
  for (const { venue, groups, next = 0 } of edits) if (!groups && venue.trackList && next > venue.trackList.next) {
    const io = new IO()
    io.u32(next)
    splices.push({ start: venue.trackList.start, end: venue.trackList.start + 4, bytes: io.done() })
  } else if (groups) {
    if (!venue.trackList) throw new FormatError(`The lights of "${venue.name}" could not be read, so they cannot be grouped.`)
    splices.push({ start: venue.trackList.start, end: venue.trackList.end, bytes: regrouped({ ...venue.trackList, next: Math.max(next, venue.trackList.next) }, groups) })
  }
  for (const { venue, looks, lookMoves } of edits) {
    looks?.forEach((change, i) => { const io = new IO(); look(io, change); splices.push({ start: venue.looks[i]!.start, end: venue.looks[i]!.end, bytes: io.done() }) })
    const hidden = hiddenLooks(venue)
    venue.lookFlags.forEach((f, i) => {
      const change = looks?.get(i), want = change ? lookIsEmpty(change) : f.hidden && !hidden.includes(i), start = venue.looks.at(-1)!.end + f.offset
      if (want !== f.hidden) splices.push({ start, end: start + 1, bytes: Uint8Array.of(want ? 1 : 0) })
    })
    // The slots left behind get the records that were in the way, so every record is still there once.
    const from = [...(lookMoves ?? [])], left = from.map(([, a]) => a).filter((a) => !lookMoves!.has(a)), over = from.map(([b]) => b).filter((b) => !from.some(([, a]) => a === b)), last = venue.looks.at(-1)!.end
    for (const [to, at] of [...from, ...left.map((a, i) => [a, over[i]!] as const)]) {
      const a = venue.lookFlags[at], b = venue.lookFlags[to]
      if (a && b && a !== b) splices.push({ start: last + b.offset + 1, end: last + b.end, bytes: d.slice(last + a.offset + 1, last + a.end) })
    }
  }
  if (lead.attributeCues) {
    const l = rebuild<RawSetting, AttributeCue>('attribute cue', lead.venue.cueList, lead.attributeCues, () => edits.map(({ venue }) => ({ venue: venue.guid, values: [] })),
      (body, { guid }) => { for (const { venue, attributeCues } of edits) {
        const settings = attributeCues?.find((x) => x.guid === guid)?.settings ?? [], here = new Set(venue.fixtures.map((f) => f.row))
        if (!settings.length && edits.length > 1 && !body.some((x) => x.venue === venue.guid)) continue
        const s = own<RawSetting>(body, venue.guid)
        s.values = [...s.values.filter((x) => !here.has(x.row)), ...settings].sort((x, y) => x.row - y.row || x.attribute - y.attribute)
      } })
    pruned(l.items)
    const io = new IO()
    namedList(io, l, cueBody)
    if (l.folders) folderList(io, l.folders)
    splices.push({ start: lead.venue.cueList!.start, end: lead.venue.cueList!.end, bytes: io.done() })
  }

  const parts: Uint8Array[] = []
  let at = 0
  for (const s of splices.sort((a, b) => a.start - b.start)) { parts.push(d.slice(at, s.start), s.bytes); at = s.end }
  parts.push(d.slice(at))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  const view = new DataView(out.buffer), refs = view.getUint32(12, true)
  // The other absolute offsets in the file: every fixture profile, patched light and part of a light ends with its own place plus 4, and the last
  // list says where the lights and parts are. Those of a later venue move with the groups of an earlier one.
  const was = new DataView(d.buffer, d.byteOffset, d.length), moved = (to: number) => splices.reduce((sum, s) => sum + (s.end <= to ? s.bytes.length - (s.end - s.start) : 0), 0)
  const unknown = () => new FormatError('The venues after these groups are stored in a way this app does not know, so the groups cannot be changed.')
  for (const { venue } of edits) venue.profileStarts.forEach((start, i, all) => {
    const by = moved(start), next = all[i + 1] ?? venue.patchStart
    if (!by) return
    // 12 bytes stand between the end of a profile and what follows it, the next one or the first light. Without lights it has to be looked for.
    const places = next === undefined ? [] : [next - 16]
    if (next === undefined) for (let p = start; p + 4 <= venue.trackList!.start; p++) if (was.getUint32(p, true) === start - 8) places.push(p)
    if (places.length !== 1 || was.getUint32(places[0]!, true) !== start - 8) throw unknown()
    view.setUint32(places[0]! + by, start - 8 + by, true)
  })
  if (refs) {
    const io = new IO(d)
    io.pos = refs
    io.k('venue footer', 1)
    const n = io.u32()
    io.k('venue footer', -n)
    for (let i = 0; i < n; i++) {
      io.k('venue footer', 1)
      const at = io.pos, to = io.u32(), by = moved(to)
      const own = to + io.u32()
      if (by) {
        if (was.getUint32(own, true) !== to + 4) throw unknown()
        view.setUint32(at + out.length - d.length, to + by, true); view.setUint32(own + by, to + 4 + by, true)
      }
      io.k('venue footer', 0)
    }
  }
  for (const field of [8, 12]) {
    const v = view.getUint32(field, true)
    if (v) view.setUint32(field, v + out.length - d.length, true)
  }
  return out
}
