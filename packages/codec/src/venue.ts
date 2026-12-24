import { FormatError, IO, guidAt, guidBytes } from './io.ts'

export interface WheelColour { name: string; argb: number; from: number; to: number }
export interface ProfileAttribute { type: number; name: string; channel: number; fineChannel: number }
export interface Profile { guid: string; name: string; manufacturer: string; attributes: ProfileAttribute[]; wheel: WheelColour[] }
/** One patched fixture. `row` is its autoloop/look track id, `device` its look key. */
export interface PatchedFixture { row: number; device: number; name: string; profile: string; address: number }
export interface Position { guid: string; index: number; name: string; aim: { row: number; pan: number; tilt: number }[] }
export interface AttributeCue { guid: string; index: number; name: string; settings: { row: number; attribute: number; value: number }[] }
export interface Look {
  name: string
  intensity: { key: number; value: number }[]
  strobe: { key: number; value: number }[]
  colour: { key: number; argb: number }[]
  position: { key: number; guid: string }[]
  attributes: { row: number; attribute: number; value: number }[]
}
export interface LookSlot extends Look { start: number; end: number }
export interface Venue {
  guid: string; name: string; venueCount: number
  profiles: Profile[]; fixtures: PatchedFixture[]; positions: Position[]; attributeCues: AttributeCue[]; looks: LookSlot[]
  /** SoundSwitch 2.11 and later: whether it hides each look slot as empty, and where that byte is, counted from the end of the last look. */
  lookFlags: { offset: number; hidden: boolean }[]
  positionList: NamedList<RawAim> | undefined; cueList: NamedList<RawSetting> | undefined
  problems: string[]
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

function readProfiles(d: Uint8Array, from: number, to: number): Profile[] {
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
    for (let q = at; q < end; q++) {
      const a = attempt(d, q, (io) => {
        io.k('a', 2); const type = io.u32(); io.k('a', 1)
        const name = text(io)
        io.k('a', 1, 1); check(io.u16() === 0)
        const size = io.u32(), channel = io.u32(), fineChannel = io.u32()
        check(type > 0 && type < 4096 && (size === 1 || size === 2) && channel < 512 && fineChannel < 512)
        return { type, name, channel, fineChannel }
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
  return [...unique.values()]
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
    const c = { key: io.u32(e.key), argb: io.u32(e.argb) }
    io.k('look colour', 0)
    return c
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
    return { offset, hidden: flag === 1 }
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

export function readVenue(d: Uint8Array): Venue {
  const io = new IO(d)
  const { footerA, footerB } = io.header()
  const version = io.u32()
  if (version !== 10 && version !== 11) throw new FormatError(`unsupported venue file version ${version}`)
  const venueCount = io.u32()
  io.k('venue', 4)
  const guid = io.guid()
  io.k('venue', 1)
  const name = io.wstr()
  const head = io.pos
  const problems: string[] = []
  if (venueCount > 1) problems.push(`The project has ${venueCount} venues; only the first ("${name}") is used.`)
  const end = footerA || d.length

  const refs: number[] = []
  if (footerB) {
    io.pos = footerB
    io.k('venue footer', 1)
    const n = io.u32()
    io.k('venue footer', -n)
    for (let i = 0; i < n; i++) { io.k('venue footer', 1); refs.push(io.u32()); io.u32(); io.k('venue footer', 0) }
  }
  const patchStart = refs[0] !== undefined ? refs[0] - 24 : end
  const profiles = readProfiles(d, head, patchStart)
  const known = new Set(profiles.map((p) => p.guid))

  const u32le = (v: number) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24])
  const patches = new Map<number, { profile: string; address: number }>()
  let cursor = patchStart
  const patchCount = refs[0] !== undefined ? new DataView(d.buffer, d.byteOffset).getUint32(patchStart + 16, true) : 0
  for (let i = 0; i < patchCount; i++) {
    const a = refs[i * 2], b = refs[i * 2 + 1]
    if (a === undefined || b === undefined) break
    const at = find(d, u32le(a + 4), b, Math.min(end, b + 0x2000))
    const profile = at < 0 ? '' : guidAt(d, at - 37)
    if (at < 0 || !known.has(profile)) { problems.push(`Patched fixture ${i + 1} could not be read.`); continue }
    const id = new DataView(d.buffer, d.byteOffset).getUint32(b, true) & 0xffff
    patches.set(id, { profile, address: new DataView(d.buffer, d.byteOffset).getUint32(at - 16, true) })
    cursor = at + 4
  }

  // Devices point back at their patch record; tracks point at their device.
  const devices = new Map<number, { profile: string; address: number }>()
  const regionEnd = Math.max(cursor, find(d, guidBytes(guid), cursor, end))
  let next = 0
  for (let at = cursor; at < regionEnd; at++) {
    const got = attempt(d, at, (r) => {
      r.k('d', next, 1)
      const patch = patches.get(r.u32())
      r.k('d', 1)
      text(r); r.u32()
      const cells = r.list<number>(undefined, () => r.u32())
      check(patch !== undefined && cells.length > 0 && cells.every((c, i) => i === 0 || c > cells[i - 1]!))
      return { device: r.u32(), patch: patch!, end: r.pos }
    })
    if (got) { devices.set(got.device, got.patch); next++; at = got.end - 1 }
  }
  const fixtures: PatchedFixture[] = []
  for (let at = cursor; at < regionEnd; at++) {
    const got = attempt(d, at, (r) => {
      const row = r.u32()
      r.k('t', 1)
      const label = text(r), device = r.u32()
      const patch = devices.get(device)
      check(row > 0 && row < 4096 && patch !== undefined && r.u32() >>> 24 === 0xff && !fixtures.some((f) => f.device === device))
      return { row, device, name: label.trim(), ...patch!, end: r.pos }
    })
    if (got) { const { end: e, ...f } = got; fixtures.push(f); at = e - 1 }
  }
  if (fixtures.length !== patchCount) problems.push(`${patchCount} fixtures are patched but only ${fixtures.length} could be linked to a track.`)

  const rows = new Set(fixtures.map((f) => f.row))
  const movers = new Set(fixtures.filter((f) => {
    const types = profiles.find((p) => p.guid === f.profile)?.attributes.map((a) => a.type) ?? []
    return types.includes(3) && types.includes(4)
  }).map((f) => f.row))
  const pos = findEmptyPositions<RawAim>(d, cursor, end) ?? findNamedList<RawAim>(d, regionEnd - 64 > cursor ? regionEnd - 64 : cursor, end, positionBody)
  if (!pos) problems.push('No moving-head positions were found.')

  // Look banks are keyed by venue GUID; use only the one that belongs to this venue.
  let looks: LookSlot[] = []
  const key = guidBytes(guid)
  for (let at = find(d, key, pos?.end ?? cursor, end); at >= 0; at = find(d, key, at + 1, end)) {
    const got = attempt(d, at + 16, (r) => {
      r.k('looks', 1)
      const n = r.u32()
      check(n > 0 && n <= 1024)
      return lookSlots(r, n)
    })
    if (got) { looks = got; break }
  }
  if (!looks.length) problems.push('No static looks bank was found for this venue.')

  const afterLooks = looks.at(-1)?.end ?? pos?.end ?? cursor
  const cue = findEmptyCues<RawSetting>(d, looks[0] ? looks[0].start - 24 : afterLooks, end) ?? findNamedList<RawSetting>(d, afterLooks, end, cueBody)
  if (looks.length === FIRST_LOOKS) looks = [...looks, ...findMoreLooks(d, key, cue?.end ?? afterLooks, end)]
  const lookFlags = looks.length === FIRST_LOOKS + MORE_LOOKS ? readLookFlags(d, looks.at(-1)!.end) : []
  if (looks.length === FIRST_LOOKS + MORE_LOOKS && !lookFlags.length) problems.push('Which static looks SoundSwitch shows could not be read. New looks may stay hidden there.')
  for (const [what, l] of [['positions', pos], ['attribute cues', cue]] as const) {
    if (l?.folders?.some((f) => f.items.some((i) => i >= l.items.length))) problems.push(`Folders of ${what} list entries that do not exist, which crashes SoundSwitch. Exporting repairs this.`)
  }
  const mine = <T extends { row: number }>(e: Named<T>, keep: Set<number>) => (e.body.find((s) => s.venue === guid)?.values ?? []).filter((x) => keep.has(x.row))
  const level = (a = 0, b = 0) => (a === 65535 && b === 32767 ? b : a) / 65535

  return {
    guid, name, venueCount, profiles, fixtures, looks, lookFlags, problems, positionList: pos, cueList: cue,
    positions: pos?.items.map((p) => ({ guid: p.guid, index: p.index, name: p.name, aim: mine(p, movers).map((a) => ({ row: a.row, pan: level(a.v[0], a.v[1]), tilt: level(a.v[2], a.v[3]) })) })) ?? [],
    attributeCues: cue?.items.map((c) => ({ guid: c.guid, index: c.index, name: c.name, settings: mine(c, rows) })) ?? [],
  }
}

const COLOURS = [0xff13e5aa, 0xffff9d00, 0xff03dfea, 0xff0024f9, 0xff0a81ed, 0xffec1a55, 0xffff0d6a, 0xfffc2015, 0xff29c7b0, 0xff0062ff, 0xff0098ce, 0xfff128c1, 0xff00bae3, 0xffffe900, 0xffffdb06, 0xff00f295]

/** The new list in the wanted order of ids. Untouched entries keep every original value, including other venues'. */
function rebuild<T, W extends { guid: string; name: string }>(what: string, old: NamedList<T> | undefined, want: W[], fresh: () => Named<T>['body'], fill: (body: Named<T>['body'], w: W) => void) {
  if (!old) throw new FormatError(`This project has no ${what} list to add to. Create the first one in SoundSwitch.`)
  const items = want.map((w, index): Named<T> => {
    const was = old.items.find((e) => e.guid === w.guid)
    const body = was ? structuredClone(was.body) : fresh()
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

/** Writes `next` over the venue file: positions, attribute cues and the given look slots. The rest is copied as it is. */
export function writeVenue(d: Uint8Array, venue: Venue, next: { positions?: Position[]; attributeCues?: AttributeCue[]; looks?: Map<number, Look>; prune?: boolean }): Uint8Array {
  const splices: { start: number; end: number; bytes: Uint8Array }[] = []
  const own = <T>(body: Named<T>['body']) => { let s = body.find((x) => x.venue === venue.guid); if (!s) body.push(s = { venue: venue.guid, values: [] }); return s }
  const rows = venue.fixtures.map((f) => f.row).sort((a, b) => a - b), patched = new Set(rows)
  /** Leaves only this venue's values, for fixtures that are still patched. */
  const prune = <T extends { row: number }>(items: Named<T>[]) => { if (next.prune) for (const e of items) e.body = e.body.filter((s) => s.venue === venue.guid).map((s) => ({ ...s, values: s.values.filter((v) => patched.has(v.row)) })) }
  if (next.positions) {
    const l = rebuild<RawAim, Position>('position', venue.positionList, next.positions,
      () => [{ venue: venue.guid, values: rows.map((row) => ({ row, v: [65535, 32767, 65535, 32767] })) }],
      (body, p) => {
        const s = own<RawAim>(body), before = venue.positions.find((x) => x.guid === p.guid)
        for (const a of p.aim) {
          const was = before?.aim.find((x) => x.row === a.row)
          if (was && was.pan === a.pan && was.tilt === a.tilt) continue
          const pan = Math.round(a.pan * 65535), tilt = Math.round(a.tilt * 65535)
          s.values = [...s.values.filter((x) => x.row !== a.row), { row: a.row, v: [pan, pan, tilt, tilt] }].sort((x, y) => x.row - y.row)
        }
      })
    prune(l.items)
    const io = new IO()
    namedList(io, l, positionBody)
    if (l.folders) folderList(io, l.folders)
    splices.push({ start: venue.positionList!.start, end: venue.positionList!.end, bytes: io.done() })
  }
  next.looks?.forEach((change, i) => { const io = new IO(); look(io, change); splices.push({ start: venue.looks[i]!.start, end: venue.looks[i]!.end, bytes: io.done() }) })
  const hidden = hiddenLooks(venue)
  venue.lookFlags.forEach((f, i) => {
    const change = next.looks?.get(i), want = change ? lookIsEmpty(change) : f.hidden && !hidden.includes(i), start = venue.looks.at(-1)!.end + f.offset
    if (want !== f.hidden) splices.push({ start, end: start + 1, bytes: Uint8Array.of(want ? 1 : 0) })
  })
  if (next.attributeCues) {
    const l = rebuild<RawSetting, AttributeCue>('attribute cue', venue.cueList, next.attributeCues, () => [{ venue: venue.guid, values: [] }],
      (body, c) => { const s = own<RawSetting>(body); s.values = [...s.values.filter((x) => !patched.has(x.row)), ...c.settings].sort((x, y) => x.row - y.row || x.attribute - y.attribute) })
    prune(l.items)
    const io = new IO()
    namedList(io, l, cueBody)
    if (l.folders) folderList(io, l.folders)
    splices.push({ start: venue.cueList!.start, end: venue.cueList!.end, bytes: io.done() })
  }

  const parts: Uint8Array[] = []
  let at = 0
  for (const s of splices.sort((a, b) => a.start - b.start)) { parts.push(d.slice(at, s.start), s.bytes); at = s.end }
  parts.push(d.slice(at))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  // Every other absolute offset in the file points into the patch list, which comes before all of these.
  const view = new DataView(out.buffer)
  for (const field of [8, 12]) {
    const v = view.getUint32(field, true)
    if (v) view.setUint32(field, v + out.length - d.length, true)
  }
  return out
}
