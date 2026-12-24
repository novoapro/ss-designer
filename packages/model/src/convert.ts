import {
  compareGuids, emptyFixtureTrack, newAutoloop, UNSET,
  type AutoloopFile, type ColourBlock, type IdIndex, type Look, type AttributeCue, type MovementBlock, type Position, type Venue,
} from '@ssd/codec'
import { BEATS_PER_BAR, MOVEMENT_SHAPES, NAME_LIMIT, type Autoloop, type Fixture, type FixtureTrack, type LookFixture, type StaticLook, type VenueInfo } from './schema.ts'

const TICKS = 600
/** SoundSwitch writes 100% as 2^32 - 96 and scales everything else from it. */
const FULL = 4294967200

const round = (v: number, places: number) => Number(v.toFixed(places)) + 0
const toBeat = (tick: number) => round(tick / TICKS, 4)
const toTick = (beat: number) => Math.round(beat * TICKS)
const toPercent = (v: number) => Math.min(100, round((v / FULL) * 100, 2))
const fromPercent = (p: number) => Math.round((p / 100) * FULL)
const toHex = (argb: number) => '#' + (argb & 0xffffff).toString(16).padStart(6, '0').toUpperCase()
const fromHex = (hex: string) => (0xff000000 | parseInt(hex.slice(1), 16)) >>> 0
const unit = (v: number) => round(v * 100, 2)
/** 8-bit attribute values are stored repeated across all four bytes. */
const toByte = (v: number) => Math.round(v / 0x01010101)
const fromByte = (v: number) => v * 0x01010101

export const same = (a: unknown, b: unknown) => stable(a) === stable(b)
export function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x))
}
/** Drops empty lists so files stay short and equal content compares equal. */
const tidy = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))) as T

export const fixtureId = (row: number) => `fx-${row}`
export const loopId = (slot: number) => `loop-${String(slot).padStart(3, '0')}`
export const lookId = (slot: number) => `look-${String(slot).padStart(3, '0')}`

const TYPE = { dimmer: 1, wheel: 2, pan: 3, tilt: 4, red: 14, green: 15, blue: 16, strobe: 41 }
const COVERED = new Set(Object.values(TYPE))

/** A name from SoundSwitch as the readable project can hold it: never blank, and with nothing around it. */
export const named = (raw: string, blank: string) => raw.trim().slice(0, NAME_LIMIT).trim() || blank

/** Attribute type number to the name used in the readable project, unique within a fixture. */
export function attributeNames(venue: Venue, row: number): Map<number, string> {
  const profile = venue.profiles.find((p) => p.guid === venue.fixtures.find((f) => f.row === row)?.profile)
  const names = new Map<number, string>()
  for (const a of profile?.attributes ?? []) {
    if (COVERED.has(a.type) || names.has(a.type)) continue
    names.set(a.type, [...names.values()].includes(a.name) ? `${a.name} (${a.type})` : a.name)
  }
  return names
}
const attributeName = (venue: Venue, row: number, type: number) => attributeNames(venue, row).get(type) ?? `attribute ${type}`

export function describeVenue(venue: Venue): VenueInfo {
  const fixtures = venue.fixtures.map((f): Fixture => {
    const p = venue.profiles.find((x) => x.guid === f.profile)!
    const has = (...types: number[]) => types.every((t) => p.attributes.some((a) => a.type === t))
    const colour = has(TYPE.red, TYPE.green, TYPE.blue) ? 'rgb' : p.wheel.length ? 'wheel' : 'none'
    const names = attributeNames(venue, f.row)
    return {
      id: fixtureId(f.row), name: f.name, profile: p.name.trim(), manufacturer: p.manufacturer,
      dmx: { start: f.address + 1, channels: Math.max(0, ...p.attributes.map((a) => Math.max(a.channel, a.fineChannel))) + 1 },
      capabilities: { colour, dimmer: has(TYPE.dimmer) || colour !== 'none', strobe: has(TYPE.strobe), position: has(TYPE.pan, TYPE.tilt) },
      ...(colour === 'wheel' ? { wheelColours: p.wheel.map((w) => ({ name: w.name, colour: toHex(w.argb) })) } : {}),
      attributes: [...names].map(([type, name]) => ({ name, channel: p.attributes.find((a) => a.type === type)!.channel + 1 })),
    }
  })
  return {
    schema: 'venue/v1', id: venue.guid, name: venue.name, fixtures,
    positions: venue.positions.map((p) => ({ id: p.guid, name: named(p.name, 'Unnamed position'), aim: p.aim.map((a) => ({ fixture: fixtureId(a.row), pan: unit(a.pan), tilt: unit(a.tilt) })) })),
    attributeCues: venue.attributeCues.map((c) => ({
      id: c.guid, name: named(c.name, 'Unnamed cue'),
      settings: c.settings.map((s) => ({ fixture: fixtureId(s.row), attribute: attributeName(venue, s.row, s.attribute), value: toByte(s.value) })),
    })),
    lookSlots: venue.looks.length,
  }
}

/** Compares venues without caring in which order aims and settings are listed. */
export const sameVenue = (a: VenueInfo, b: VenueInfo) => {
  const sorted = (v: VenueInfo) => ({
    ...v, positions: v.positions.map((p) => ({ ...p, aim: [...p.aim].sort((x, y) => (x.fixture < y.fixture ? -1 : 1)) })),
    attributeCues: v.attributeCues.map((c) => ({ ...c, settings: [...c.settings].sort((x, y) => (x.fixture + x.attribute < y.fixture + y.attribute ? -1 : 1)) })),
  })
  return same(sorted(a), sorted(b))
}

/** The raw venue with the project's positions and attribute cues. Values that were not edited stay exactly as stored. */
export function editedVenue(venue: Venue, next: VenueInfo): { venue: Venue; positions: boolean; cues: boolean } {
  const was = describeVenue(venue), rowOf = (id: string) => Number(id.slice(3))
  const positions = !same(was.positions, next.positions), cues = !same(was.attributeCues, next.attributeCues)
  return {
    positions, cues,
    venue: {
      ...venue,
      positions: positions ? next.positions.map((p, index): Position => {
        const raw = venue.positions.find((x) => x.guid === p.id), old = was.positions.find((x) => x.id === p.id)
        return { guid: p.id, index, name: p.name, aim: p.aim.map((a) => (same(a, old?.aim.find((x) => x.fixture === a.fixture)) ? raw!.aim.find((x) => x.row === rowOf(a.fixture))! : { row: rowOf(a.fixture), pan: a.pan / 100, tilt: a.tilt / 100 })) }
      }) : venue.positions,
      attributeCues: cues ? next.attributeCues.map((c, index): AttributeCue => {
        const raw = venue.attributeCues.find((x) => x.guid === c.id), old = was.attributeCues.find((x) => x.id === c.id)
        if (raw && same(old!.settings, c.settings)) return { ...raw, index, name: c.name }
        return { guid: c.id, index, name: c.name, settings: c.settings.map((s) => {
          const row = rowOf(s.fixture), type = [...attributeNames(venue, row)].find(([, n]) => n === s.attribute)?.[0] ?? Number(/^attribute (\d+)$/.exec(s.attribute)?.[1])
          return { row, attribute: type, value: fromByte(s.value) }
        }) }
      }) : venue.attributeCues,
    },
  }
}

// ---------------------------------------------------------------- autoloops

const colourOut = (c: ColourBlock) => ({ from: toBeat(c.start), to: toBeat(c.end), start: toHex(c.from), end: toHex(c.to) })
const movementOut = (m: MovementBlock) => ({
  from: toBeat(m.start), to: toBeat(m.end), shape: MOVEMENT_SHAPES[m.shape]!, ...(m.flag ? { reverse: true } : {}),
  speed: { start: unit(m.params[0]!), end: unit(m.params[1]!) }, size: { start: unit(m.params[2]!), end: unit(m.params[3]!) },
})
/** SoundSwitch can hold a movement without a shape. It does nothing, so it is not shown. */
const shaped = (list: MovementBlock[]) => list.filter((m) => m.shape >= 0).map(movementOut)
type ReadableColour = ReturnType<typeof colourOut>
type ReadableMovement = Omit<ReturnType<typeof movementOut>, 'reverse'> & { reverse?: boolean | undefined }
const colourIn = (c: ReadableColour): ColourBlock => ({ start: toTick(c.from), end: toTick(c.to), from: fromHex(c.start), to: fromHex(c.end) })
const movementIn = (m: ReadableMovement): MovementBlock => ({
  start: toTick(m.from), end: toTick(m.to), shape: MOVEMENT_SHAPES.indexOf(m.shape), flag: m.reverse ? 1 : 0,
  params: [m.speed.start / 100, m.speed.end / 100, m.size.start / 100, m.size.end / 100],
})
const pointOut = (p: { tick: number; value: number }) => ({ beat: toBeat(p.tick), percent: toPercent(p.value) })
const pointIn = (p: { beat: number; percent: number }) => ({ tick: toTick(p.beat), tick2: toTick(p.beat), value: fromPercent(p.percent), flag: 0 })

export function loopToReadable(file: AutoloopFile, venue: Venue, slot: number, name: string): Autoloop {
  const m = file.main
  const place = (map: IdIndex[], known: { guid: string }[]) => {
    const ids = new Set(known.map((k) => k.guid))
    const byIndex = new Map(map.filter((e) => ids.has(e.guid)).map((e) => [e.index, e.guid]))
    return (p: { tick: number; index: number }) => byIndex.get(p.index)
  }
  const position = place(m.positionMap, venue.positions), cue = place(file.cueMap, venue.attributeCues)
  const own = file.sections.find((s) => s.venue === venue.guid)
  return {
    schema: 'autoloop/v1', id: loopId(slot), slot, name: named(name, `Autoloop ${slot}`), lengthBeats: file.lengthBars * BEATS_PER_BAR,
    main: tidy({
      intensity: m.intensity.map(pointOut),
      colour: m.colours.map(colourOut),
      strobe: m.strobe.map((s) => ({ from: toBeat(s.start), to: toBeat(s.end), start: round(s.from, 2), end: round(s.to, 2) })),
      positions: m.positions.flatMap((p) => { const g = position(p); return g ? [{ beat: toBeat(p.tick), position: g }] : [] }),
      movements: shaped(m.movements),
      cues: file.cues.flatMap((c) => { const g = cue(c); return g ? [{ beat: toBeat(c.tick), cue: g }] : [] }),
    }),
    tracks: venue.fixtures.flatMap((f): FixtureTrack[] => {
      const t = own?.tracks.find((x) => x.id === f.row)
      if (!t || !(t.intensity.length || t.intensityActive.length || t.colours.length || t.movements.some((x) => x.shape >= 0))) return []
      return [normalTrack({
        fixture: fixtureId(f.row),
        intensity: { active: t.intensityActive.map((r) => ({ from: toBeat(r.start), to: toBeat(r.end) })), points: t.intensity.map(pointOut) },
        colour: t.colours.map(colourOut), movements: shaped(t.movements),
      })]
    }),
  }
}

const normalTrack = (t: FixtureTrack): FixtureTrack =>
  tidy({ ...t, intensity: t.intensity && (t.intensity.active.length || t.intensity.points.length) ? t.intensity : undefined })

/**
 * One canonical spelling per loop: no empty lists, movements without "reverse: false", tracks in venue
 * order, and only times and levels SoundSwitch can store, so a loop reads back exactly as written.
 */
export function normaliseLoop(loop: Autoloop, venue: VenueInfo): Autoloop {
  const beat = (b: number) => toBeat(toTick(b)), level = (v: number) => round(v, 2)
  const span = <T extends { from: number; to: number }>(e: T): T => ({ ...e, from: beat(e.from), to: beat(e.to) })
  const points = (list?: { beat: number; percent: number }[]) => list?.map((q) => ({ beat: beat(q.beat), percent: level(q.percent) }))
  const pair = (q: { start: number; end: number }) => ({ start: level(q.start), end: level(q.end) })
  const mv = (list?: ReadableMovement[]) => list?.map(({ reverse, ...m }) => ({ ...span(m), speed: pair(m.speed), size: pair(m.size), ...(reverse ? { reverse } : {}) }))
  const order = new Map(venue.fixtures.map((f, i) => [f.id, i]))
  const m = loop.main
  return {
    ...loop,
    main: tidy({
      ...m, intensity: points(m.intensity), colour: m.colour?.map(span), strobe: m.strobe?.map((s) => ({ ...span(s), ...pair(s) })), movements: mv(m.movements),
      positions: m.positions?.map((p) => ({ ...p, beat: beat(p.beat) })), cues: m.cues?.map((c) => ({ ...c, beat: beat(c.beat) })),
    }),
    tracks: loop.tracks.map((t) => normalTrack({
      ...t, colour: t.colour?.map(span), movements: mv(t.movements),
      intensity: t.intensity && { active: t.intensity.active.map(span), points: points(t.intensity.points)! },
    }))
      .filter((t) => Object.keys(t).length > 1 || !order.has(t.fixture))
      .sort((a, b) => (order.get(a.fixture) ?? 99) - (order.get(b.fixture) ?? 99)),
  }
}

/** Adds an id to a map, keeping existing numbers and byte order. */
function indexFor(map: IdIndex[], guid: string, preferred: number): { map: IdIndex[]; index: number } {
  const hit = map.find((e) => e.guid === guid)
  if (hit) return { map, index: hit.index }
  const used = new Set(map.map((e) => e.index))
  const index = used.has(preferred) ? Math.max(...used) + 1 : preferred
  return { map: [...map, { guid, index }].sort((a, b) => compareGuids(a.guid, b.guid)), index }
}
const idMap = (items: { guid: string; index: number }[]): IdIndex[] =>
  items.map(({ guid, index }) => ({ guid, index })).sort((a, b) => compareGuids(a.guid, b.guid))

/**
 * Writes a readable loop into the binary structure. Parts equal to `before` keep their original
 * raw values, so an edit never disturbs what was not edited.
 */
export function readableToLoop(loop: Autoloop, venue: Venue, before?: { file: AutoloopFile; readable: Autoloop }): AutoloopFile {
  const rows = venue.fixtures.map((f) => f.row)
  const file = before ? structuredClone(before.file) : newAutoloop(venue, rows, idMap(venue.positions), idMap(venue.attributeCues), loop.lengthBeats / BEATS_PER_BAR)
  file.lengthBars = loop.lengthBeats / BEATS_PER_BAR
  const old = before?.readable
  const m = file.main, main = loop.main
  const changed = (key: keyof Autoloop['main']) => !same(main[key], old?.main[key])

  if (changed('intensity')) { m.intensity = (main.intensity ?? []).map(pointIn); if (!before || m.sel === -1 || !m.intensity.length) m.sel = m.intensity.length ? 0 : -1 }
  if (changed('colour')) m.colours = (main.colour ?? []).map(colourIn)
  if (changed('strobe')) m.strobe = (main.strobe ?? []).map((s) => ({ a: 1, b: 1, start: toTick(s.from), end: toTick(s.to), from: s.start, to: s.end }))
  if (changed('movements')) m.movements = (main.movements ?? []).map(movementIn)
  if (changed('positions')) {
    let map = m.positionMap
    m.positions = (main.positions ?? []).map((p) => {
      const got = indexFor(map, p.position, venue.positions.find((x) => x.guid === p.position)!.index)
      map = got.map
      return { tick: toTick(p.beat), index: got.index }
    })
    m.positionMap = map
    for (const s of file.sections) for (const t of s.tracks) t.positionMap = map
  }
  if (changed('cues')) {
    file.cues = (main.cues ?? []).map((c) => {
      const got = indexFor(file.cueMap, c.cue, venue.attributeCues.find((x) => x.guid === c.cue)!.index)
      file.cueMap = got.map
      return { tick: toTick(c.beat), index: got.index }
    })
  }

  for (const row of rows) {
    const now = loop.tracks.find((t) => t.fixture === fixtureId(row)), was = old?.tracks.find((t) => t.fixture === fixtureId(row))
    if (same(now, was)) continue
    let section = file.sections.find((s) => s.venue === venue.guid)
    if (!section) file.sections.push(section = { venue: venue.guid, tracks: [] })
    let track = section.tracks.find((t) => t.id === row)
    if (!track) {
      section.tracks.push(track = emptyFixtureTrack(row, m.positionMap))
      section.tracks.sort((a, b) => a.id - b.id)
      file.rowDefaults?.push(UNSET)
    }
    if (!same(now?.intensity, was?.intensity)) {
      track.intensity = (now?.intensity?.points ?? []).map(pointIn)
      track.intensityActive = (now?.intensity?.active ?? []).map((r) => ({ start: toTick(r.from), end: toTick(r.to) }))
    }
    if (!same(now?.colour, was?.colour)) track.colours = (now?.colour ?? []).map(colourIn)
    if (!same(now?.movements, was?.movements)) track.movements = (now?.movements ?? []).map(movementIn)
  }
  return file
}

/** Removes rows of fixtures that are no longer patched. Returns what was dropped. */
export function cleanLoop(file: AutoloopFile, venue: Venue): string[] {
  const removed: string[] = []
  const rows = new Set(venue.fixtures.map((f) => f.row))
  // Factory loops carry programming for the venues of whoever made them. Without those venues it can never play.
  const foreign = venue.venueCount === 1 ? file.sections.filter((s) => s.venue !== venue.guid) : []
  if (foreign.length) {
    const count = () => file.sections.reduce((n, s) => n + s.tracks.length, 0), uniform = !!file.rowDefaults && file.rowDefaults.length === count() && file.rowDefaults.every((v) => v === UNSET)
    file.sections = file.sections.filter((s) => s.venue === venue.guid)
    if (!file.sections.length) file.sections.push({ venue: venue.guid, tracks: [...rows].sort((a, b) => a - b).map((row) => emptyFixtureTrack(row, file.main.positionMap)) })
    if (uniform) file.rowDefaults = Array.from({ length: count() }, () => UNSET)
    removed.push(`programming for ${foreign.length} venue${foreign.length > 1 ? 's' : ''} that ${foreign.length > 1 ? 'are' : 'is'} not in this project`)
  }
  const total = file.sections.reduce((n, s) => n + s.tracks.length, 0)
  const own = file.sections.find((s) => s.venue === venue.guid)
  if (own) {
    const drop = own.tracks.filter((t) => !rows.has(t.id))
    const full = drop.filter((t) => t.intensity.length || t.colours.length || t.movements.length || t.positions.length || t.extraRanges.length)
    if (drop.length) {
      own.tracks = own.tracks.filter((t) => rows.has(t.id))
      if (file.rowDefaults && file.rowDefaults.length === total && file.rowDefaults.every((v) => v === UNSET)) file.rowDefaults.length = total - drop.length
      if (full.length) removed.push(`programming on ${full.length} removed fixture${full.length > 1 ? 's' : ''} (old row ${full.map((t) => t.id).join(', ')})`)
      if (drop.length > full.length) removed.push(`${drop.length - full.length} empty row${drop.length - full.length > 1 ? 's' : ''} of removed fixtures`)
    }
  }
  if (own && file.sections.length === 1) {
    const prune = (map: IdIndex[], known: { guid: string }[]) => {
      const ids = new Set(known.map((k) => k.guid))
      const dead = new Set(map.filter((e) => !ids.has(e.guid)).map((e) => e.index))
      return { dead, map: map.filter((e) => ids.has(e.guid)) }
    }
    const p = prune(file.main.positionMap, venue.positions), c = prune(file.cueMap, venue.attributeCues)
    if (p.dead.size) {
      const n = file.main.positions.filter((x) => p.dead.has(x.index)).length
      file.main.positions = file.main.positions.filter((x) => !p.dead.has(x.index))
      file.main.positionMap = p.map
      for (const t of own.tracks) { t.positionMap = p.map; t.positions = t.positions.filter((x) => !p.dead.has(x.index)) }
      if (n) removed.push(`${n} use${n > 1 ? 's' : ''} of deleted positions`)
    }
    if (c.dead.size) {
      const n = file.cues.filter((x) => c.dead.has(x.index)).length
      file.cues = file.cues.filter((x) => !c.dead.has(x.index))
      file.cueMap = c.map
      if (n) removed.push(`${n} use${n > 1 ? 's' : ''} of deleted attribute cues`)
    }
  }
  return removed
}

// ---------------------------------------------------------------- static looks


export function lookToReadable(look: Look, venue: Venue, slot: number): StaticLook {
  return {
    schema: 'static-look/v1', id: lookId(slot), slot, name: named(look.name, String(slot)),
    fixtures: venue.fixtures.flatMap((f): LookFixture[] => {
      const at = <T extends { key: number }>(l: T[]) => l.find((e) => e.key === f.device)
      const i = at(look.intensity), s = at(look.strobe), c = at(look.colour), p = at(look.position)
      const attributes = Object.fromEntries(look.attributes.filter((a) => a.row === f.row).map((a) => [attributeName(venue, f.row, a.attribute), toByte(a.value)]))
      const entry: LookFixture = {
        fixture: fixtureId(f.row),
        ...(i ? { intensity: unit(i.value) } : {}), ...(s ? { strobe: unit(s.value) } : {}), ...(c ? { colour: toHex(c.argb) } : {}),
        ...(p && venue.positions.some((x) => x.guid === p.guid) ? { position: p.guid } : {}),
        ...(Object.keys(attributes).length ? { attributes } : {}),
      }
      return Object.keys(entry).length > 1 ? [entry] : []
    }),
  }
}

export function normaliseLook(look: StaticLook, venue: VenueInfo): StaticLook {
  const order = new Map(venue.fixtures.map((f, i) => [f.id, i]))
  return {
    ...look,
    fixtures: look.fixtures.map((f) => {
      const { attributes, ...rest } = f
      if (rest.intensity !== undefined) rest.intensity = round(rest.intensity, 2)
      if (rest.strobe !== undefined) rest.strobe = round(rest.strobe, 2)
      return attributes && Object.keys(attributes).length ? { ...rest, attributes } : rest
    })
      .filter((f) => Object.keys(f).length > 1 || !order.has(f.fixture))
      .sort((a, b) => (order.get(a.fixture) ?? 99) - (order.get(b.fixture) ?? 99)),
  }
}

export function readableToLook(look: StaticLook, venue: Venue, before?: { raw: Look; readable: StaticLook }): Look {
  const out: Look = before ? structuredClone(before.raw) : { name: '', intensity: [], strobe: [], colour: [], position: [], attributes: [] }
  out.name = look.name
  for (const f of venue.fixtures) {
    const now = look.fixtures.find((x) => x.fixture === fixtureId(f.row)), was = before?.readable.fixtures.find((x) => x.fixture === fixtureId(f.row))
    const put = <T extends { key: number }>(list: T[], entry: T | undefined): T[] =>
      [...list.filter((e) => e.key !== f.device), ...(entry ? [entry] : [])].sort((a, b) => a.key - b.key)
    if (now?.intensity !== was?.intensity) out.intensity = put(out.intensity, now?.intensity === undefined ? undefined : { key: f.device, value: now.intensity / 100 })
    if (now?.strobe !== was?.strobe) out.strobe = put(out.strobe, now?.strobe === undefined ? undefined : { key: f.device, value: now.strobe / 100 })
    if (now?.colour !== was?.colour) out.colour = put(out.colour, now?.colour === undefined ? undefined : { key: f.device, argb: fromHex(now.colour) })
    if (now?.position !== was?.position) out.position = put(out.position, now?.position === undefined ? undefined : { key: f.device, guid: now.position })
    if (!same(now?.attributes, was?.attributes)) {
      const old = out.attributes.filter((a) => a.row === f.row)
      const types = new Map([...attributeNames(venue, f.row)].map(([t, n]) => [n, t]))
      const next = Object.entries(now?.attributes ?? {}).flatMap(([name, value]) => {
        const kept = was?.attributes?.[name] === value ? old.find((a) => attributeName(venue, f.row, a.attribute) === name) : undefined
        const attribute = types.get(name)
        return kept ? [kept] : attribute === undefined ? [] : [{ row: f.row, attribute, value: fromByte(value) }]
      })
      out.attributes = [...out.attributes.filter((a) => a.row !== f.row), ...next].sort((a, b) => a.row - b.row || a.attribute - b.attribute)
    }
  }
  return out
}

export function cleanLook(look: Look, venue: Venue): string[] {
  const devices = new Set(venue.fixtures.map((f) => f.device)), rows = new Set(venue.fixtures.map((f) => f.row))
  const positions = new Set(venue.positions.map((p) => p.guid))
  const count = () => look.intensity.length + look.strobe.length + look.colour.length + look.position.length + look.attributes.length
  const before = count()
  look.intensity = look.intensity.filter((e) => devices.has(e.key))
  look.strobe = look.strobe.filter((e) => devices.has(e.key))
  look.colour = look.colour.filter((e) => devices.has(e.key))
  look.position = look.position.filter((e) => devices.has(e.key) && positions.has(e.guid))
  look.attributes = look.attributes.filter((e) => rows.has(e.row))
  const n = before - count()
  if (!n) return []
  return [`${n} value${n > 1 ? 's' : ''} for removed fixtures${count() ? '' : '; the look is now empty'}`]
}
