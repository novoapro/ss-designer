import {
  attributesOf, compareGuids, emptyFixtureTrack, mainVenue, newAutoloop, UNSET,
  type AutoloopFile, type ColourBlock, type IdIndex, type Look, type AttributeCue, type MovementBlock, type Position, type Venue as FileVenue, type StrobeBlock,
} from '@ssd/codec'
import { BEATS_PER_BAR, MOVEMENT_SHAPES, NAME_LIMIT, type Autoloop, type Fixture, type FixtureTrack, type LookFixture, type Project, type StaticLook, type VenueInfo } from './schema.ts'
import { packExtra, PART_TYPES, PARTS, tidyExtra, unpackExtra, type Extra } from './extra.ts'
import { rowOf, targetsOf, venuesOf, type Target } from './rig.ts'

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

export const loopId = (slot: number) => `loop-${String(slot).padStart(3, '0')}`
export const lookId = (slot: number, tag = '') => `look-${tag && `${tag}-`}${String(slot).padStart(3, '0')}`

/** A venue with what sets its ids apart from those of the others. The main one has no tag, so a project with one venue has short ids. */
export interface Venue extends FileVenue { tag: string }
/** What an earlier reading called the venues: ids depend on it, so they are the same in every reading of one project. */
export type Known = Pick<VenueInfo, 'id' | 'venues'>
/** The main venue first. It stays the same one as long as it exists. */
export function tagged(all: FileVenue[], known?: Known): Venue[] {
  const tags = new Map(known ? known.venues?.map((v) => [v.id, v.tag ?? ''] as const) ?? [[known.id, '']] : []), first = all.find((v) => v.guid === known?.id) ?? mainVenue(all)
  if (!known) tags.set(first.guid, '')
  return [first, ...all.filter((v) => v !== first)].map((v) => {
    const plain = v.guid.replaceAll('-', '').toLowerCase()
    let n = 4
    while (!tags.has(v.guid)) { const tag = plain.slice(0, n++); if (![...tags.values()].includes(tag) || n > plain.length) tags.set(v.guid, tag) }
    return { ...v, tag: tags.get(v.guid)! }
  })
}
const idIn = (kind: string) => (v: Venue, row: number) => `${kind}-${v.tag && `${v.tag}-`}${row}`
export const fixtureId = idIn('fx'), groupId = idIn('gr')

const TYPE = { dimmer: 1, wheel: 2, pan: 3, tilt: 4, red: 14, green: 15, blue: 16, strobe: 41 }
const COVERED = new Set(Object.values(TYPE))

/** A name from SoundSwitch as the readable project can hold it: never blank, and with nothing around it. */
export const named = (raw: string, blank: string) => raw.trim().slice(0, NAME_LIMIT).trim() || blank

/** Attribute type number to the name used in the readable project, unique within a fixture. */
export function attributeNames(venue: Venue, row: number): Map<number, string> {
  const fixture = venue.fixtures.find((f) => f.row === row), names = new Map<number, string>()
  for (const a of fixture ? attributesOf(venue, fixture) : []) {
    if (COVERED.has(a.type) || names.has(a.type)) continue
    names.set(a.type, [...names.values()].includes(a.name) ? `${a.name} (${a.type})` : a.name)
  }
  return names
}
const attributeName = (venue: Venue, row: number, type: number) => attributeNames(venue, row).get(type) ?? `attribute ${type}`

export function describeVenues(venues: Venue[]): VenueInfo {
  const main = venues[0]!, many = venues.length > 1 || !!main.tag, at = (v: Venue) => (many ? { venue: v.guid } : {})
  const fixtures = venues.flatMap((venue) => venue.fixtures.map((f): Fixture => {
    const p = venue.profiles.find((x) => x.guid === f.profile)!, own = attributesOf(venue, f), mode = p.attributes.filter((a) => a.mode === f.mode)
    const has = (...types: number[]) => types.every((t) => own.some((a) => a.type === t))
    // A colour wheel belongs to one part of a light that has several.
    const colour = has(TYPE.red, TYPE.green, TYPE.blue) ? 'rgb' : p.wheel.length && (f.cells === 1 || has(TYPE.wheel)) ? 'wheel' : 'none'
    const names = attributeNames(venue, f.row)
    const colourExtras = PARTS.flatMap((part) => { const a = own.find((x) => x.type === PART_TYPES[part]); return a ? [{ part, name: a.name, channel: a.channel + 1 }] : [] })
    return {
      id: fixtureId(venue, f.row), name: f.name, profile: p.name.trim(), manufacturer: p.manufacturer,
      dmx: { start: f.address + 1, channels: Math.max(0, ...(mode.length ? mode : own).map((a) => Math.max(a.channel, a.fineChannel))) + 1 },
      capabilities: { colour, dimmer: has(TYPE.dimmer) || colour !== 'none' || colourExtras.length > 0, strobe: has(TYPE.strobe), position: has(TYPE.pan, TYPE.tilt) },
      ...(colour === 'wheel' ? { wheelColours: p.wheel.map((w) => ({ name: w.name, colour: toHex(w.argb) })) } : {}),
      ...(colourExtras.length ? { colourExtras } : {}),
      attributes: [...names].map(([type, name]) => ({ name, channel: own.find((a) => a.type === type)!.channel + 1 })),
      ...at(venue), ...(f.cells > 1 ? { parts: f.cells } : {}), ...(f.controlGroup ? { controlGroup: f.controlGroup } : {}),
    }
  }))
  const groups = venues.flatMap((v) => [...v.groups].sort((a, b) => a.row - b.row).map((g) => ({ id: groupId(v, g.row), name: named(g.name, 'Unnamed group'), ...at(v), members: g.members.map((row) => (v.groups.some((x) => x.row === row) ? groupId : fixtureId)(v, row)) })))
  return {
    schema: 'venue/v4', id: main.guid, name: main.name, fixtures,
    positions: main.positions.map((p) => ({ id: p.guid, name: named(p.name, 'Unnamed position'), aim: venues.flatMap((v) => (v.positions.find((x) => x.guid === p.guid)?.aim ?? []).map((a) => ({ fixture: fixtureId(v, a.row), pan: unit(a.pan), tilt: unit(a.tilt) }))) })),
    attributeCues: main.attributeCues.map((c) => ({
      id: c.guid, name: named(c.name, 'Unnamed cue'),
      settings: venues.flatMap((v) => (v.attributeCues.find((x) => x.guid === c.guid)?.settings ?? []).map((s) => ({ fixture: fixtureId(v, s.row), attribute: attributeName(v, s.row, s.attribute), value: toByte(s.value) }))),
    })),
    lookSlots: main.looks.length,
    ...(groups.length ? { groups } : {}), ...(many ? { venues: venues.map((v) => ({ id: v.guid, name: v.name, lookSlots: v.looks.length, ...(v.tag ? { tag: v.tag } : {}) })) } : {}),
  }
}

/** Compares venues without caring in which order lights, groups, aims and settings are listed. */
export const sameVenue = (a: VenueInfo, b: VenueInfo) => {
  const sorted = (v: VenueInfo) => ({
    ...v, fixtures: [...v.fixtures].sort((x, y) => (x.id < y.id ? -1 : 1)), ...(v.groups ? { groups: [...v.groups].sort((x, y) => (x.id < y.id ? -1 : 1)) } : {}), positions: v.positions.map((p) => ({ ...p, aim: [...p.aim].sort((x, y) => (x.fixture < y.fixture ? -1 : 1)) })),
    attributeCues: v.attributeCues.map((c) => ({ ...c, settings: [...c.settings].sort((x, y) => (x.fixture + x.attribute < y.fixture + y.attribute ? -1 : 1)) })),
  })
  return same(sorted(a), sorted(b))
}

/** The raw venues with the project's groups, positions and attribute cues. Values that were not edited stay exactly as stored. */
export function editedVenues(venues: Venue[], next: VenueInfo): { venues: Venue[]; positions: boolean; cues: boolean; groups: boolean } {
  const was = describeVenues(venues)
  const positions = !same(was.positions, next.positions), cues = !same(was.attributeCues, next.attributeCues), groups = !same(was.groups ?? [], next.groups ?? [])
  return {
    positions, cues, groups,
    venues: venues.map((venue) => {
      /** Its own part of a list, by row. */
      const mine = <T extends { fixture: string }>(list: T[]) => list.flatMap((x) => { const row = venue.fixtures.find((f) => fixtureId(venue, f.row) === x.fixture)?.row; return row === undefined ? [] : [{ ...x, row }] })
      return {
        ...venue,
        groups: groups ? (next.groups ?? []).filter((g) => (next.venues ? g.venue : next.id) === venue.guid).map((g) => {
          const row = rowOf(g.id), raw = venue.groups.find((x) => x.row === row)
          return { row, name: raw && was.groups!.find((x) => x.id === g.id)!.name === g.name ? raw.name : g.name, members: g.members.map(rowOf) }
        }) : venue.groups,
        positions: positions ? next.positions.map((p, index): Position => {
          const raw = venue.positions.find((x) => x.guid === p.id), old = was.positions.find((x) => x.id === p.id)
          return { guid: p.id, index, name: p.name, aim: mine(p.aim).map(({ row, ...a }) => (same(a, old?.aim.find((x) => x.fixture === a.fixture)) ? raw!.aim.find((x) => x.row === row)! : { row, pan: a.pan / 100, tilt: a.tilt / 100 })) }
        }) : venue.positions,
        attributeCues: cues ? next.attributeCues.map((c, index): AttributeCue => {
          const raw = venue.attributeCues.find((x) => x.guid === c.id), old = was.attributeCues.find((x) => x.id === c.id), settings = mine(c.settings)
          if (raw && same(mine(old!.settings), settings)) return { ...raw, index, name: c.name }
          return { guid: c.id, index, name: c.name, settings: settings.map(({ row, ...s }) => {
            const type = [...attributeNames(venue, row)].find(([, n]) => n === s.attribute)?.[0] ?? Number(/^attribute (\d+)$/.exec(s.attribute)?.[1])
            return { row, attribute: type, value: fromByte(s.value) }
          }) }
        }) : venue.attributeCues,
      }
    }),
  }
}

/** Everything with a track in a loop, by id: the lights of every venue and their groups. */
const rowsOf = (venues: Venue[]) => venues.flatMap((venue) => [...venue.groups.map((g) => ({ id: groupId(venue, g.row), venue, row: g.row })), ...venue.fixtures.map((f) => ({ id: fixtureId(venue, f.row), venue, row: f.row }))])

// ---------------------------------------------------------------- autoloops

interface ReadableColour { from: number; to: number; start: string; end: string; startExtra?: Extra | undefined; endExtra?: Extra | undefined }
/** Only written down where there is any. */
const extras = (a: Extra | undefined, b: Extra | undefined) => { const startExtra = tidyExtra(a), endExtra = tidyExtra(b); return { ...(startExtra ? { startExtra } : {}), ...(endExtra ? { endExtra } : {}) } }
const colourOut = (c: ColourBlock): ReadableColour => ({ from: toBeat(c.start), to: toBeat(c.end), start: toHex(c.from), end: toHex(c.to), ...extras(unpackExtra(c.fromExtra), unpackExtra(c.toExtra)) })
const movementOut = (m: MovementBlock) => ({
  from: toBeat(m.start), to: toBeat(m.end), shape: MOVEMENT_SHAPES[m.shape]!, ...(m.flag ? { reverse: true } : {}),
  speed: { start: unit(m.params[0]!), end: unit(m.params[1]!) }, size: { start: unit(m.params[2]!), end: unit(m.params[3]!) },
})
/** SoundSwitch can hold a movement without a shape. It does nothing, so it is not shown. */
const shaped = (list: MovementBlock[]) => list.filter((m) => m.shape >= 0).map(movementOut)
type ReadableMovement = Omit<ReturnType<typeof movementOut>, 'reverse'> & { reverse?: boolean | undefined }
const colourIn = (c: ReadableColour): ColourBlock => ({ start: toTick(c.from), end: toTick(c.to), from: fromHex(c.start), to: fromHex(c.end), fromExtra: packExtra(c.startExtra), toExtra: packExtra(c.endExtra) })
const movementIn = (m: ReadableMovement): MovementBlock => ({
  start: toTick(m.from), end: toTick(m.to), shape: MOVEMENT_SHAPES.indexOf(m.shape), flag: m.reverse ? 1 : 0,
  params: [m.speed.start / 100, m.speed.end / 100, m.size.start / 100, m.size.end / 100],
})
const strobeOut = (s: StrobeBlock) => ({ from: toBeat(s.start), to: toBeat(s.end), start: round(s.from, 2), end: round(s.to, 2) })
const strobeIn = (s: { from: number; to: number; start: number; end: number }): StrobeBlock => ({ a: 1, b: 1, start: toTick(s.from), end: toTick(s.to), from: s.start, to: s.end })
const pointOut = (p: { tick: number; value: number }) => ({ beat: toBeat(p.tick), percent: toPercent(p.value) })
const pointIn = (p: { beat: number; percent: number }) => ({ tick: toTick(p.beat), tick2: toTick(p.beat), value: fromPercent(p.percent), flag: 0 })

export function loopToReadable(file: AutoloopFile, venues: Venue[], slot: number, name: string): Autoloop {
  const m = file.main
  const place = (map: IdIndex[], known: { guid: string }[]) => {
    const ids = new Set(known.map((k) => k.guid))
    const byIndex = new Map(map.filter((e) => ids.has(e.guid)).map((e) => [e.index, e.guid]))
    return (p: { tick: number; index: number }) => byIndex.get(p.index)
  }
  const position = place(m.positionMap, venues[0]!.positions), cue = place(file.cueMap, venues[0]!.attributeCues)
  const placed = (list: { tick: number; index: number }[]) => list.flatMap((p) => { const g = position(p); return g ? [{ beat: toBeat(p.tick), position: g }] : [] })
  return {
    schema: 'autoloop/v1', id: loopId(slot), slot, name: named(name, `Autoloop ${slot}`), lengthBeats: file.lengthBars * BEATS_PER_BAR,
    main: tidy({
      intensity: m.intensity.map(pointOut),
      colour: m.colours.map(colourOut),
      strobe: m.strobe.map(strobeOut),
      positions: placed(m.positions),
      movements: shaped(m.movements),
      cues: file.cues.flatMap((c) => { const g = cue(c); return g ? [{ beat: toBeat(c.tick), cue: g }] : [] }),
    }),
    tracks: rowsOf(venues).flatMap(({ id, venue, row }): FixtureTrack[] => {
      const t = file.sections.find((s) => s.venue === venue.guid)?.tracks.find((x) => x.id === row)
      if (!t || !(t.intensity.length || t.intensityActive.length || t.colours.length || t.strobe.length || t.positions.length || t.extraRanges.length || t.movements.some((x) => x.shape >= 0))) return []
      return [normalTrack({
        fixture: id,
        intensity: { active: t.intensityActive.map((r) => ({ from: toBeat(r.start), to: toBeat(r.end) })), points: t.intensity.map(pointOut) },
        colour: t.colours.map(colourOut), strobe: t.strobe.map(strobeOut), movements: shaped(t.movements),
        positions: { active: t.extraRanges.map((r) => ({ from: toBeat(r.start), to: toBeat(r.end) })), points: placed(t.positions) },
      })]
    }),
  }
}

const normalTrack = (t: FixtureTrack): FixtureTrack =>
  tidy({ ...t, intensity: t.intensity && (t.intensity.active.length || t.intensity.points.length) ? t.intensity : undefined, positions: t.positions && (t.positions.active.length || t.positions.points.length) ? t.positions : undefined })

/**
 * The order lights and groups have inside loops and looks: per venue, groups first, by number. Not the order SoundSwitch lists them in, because
 * that changes with the groups, and then everything would look edited.
 */
export function placeOf(venue: VenueInfo): Map<string, number> {
  const venues = venuesOf(venue).map((v) => v.id), rank = (t: Target) => venues.indexOf(t.venue ?? venues[0]!) * 2 + (t.members ? 0 : 1)
  return new Map(targetsOf(venue).sort((a, b) => rank(a) - rank(b) || rowOf(a.id) - rowOf(b.id)).map((t, i) => [t.id, i]))
}
/** The same loops and looks, with their lights in that order. */
export function arranged(p: Project): Project {
  const place = placeOf(p.venue), sorted = <T extends { fixture: string }>(l: T[]) => { const at = (x: T) => place.get(x.fixture) ?? 9999; return l.every((x, i) => !i || at(l[i - 1]!) <= at(x)) ? l : [...l].sort((a, b) => at(a) - at(b)) }
  return { ...p, autoloops: p.autoloops.map((l) => ({ ...l, tracks: sorted(l.tracks) })), staticLooks: p.staticLooks.map((l) => ({ ...l, fixtures: sorted(l.fixtures) })) }
}
/**
 * One canonical spelling per loop: no empty lists, movements without "reverse: false", tracks in a
 * fixed order, and only times and levels SoundSwitch can store, so a loop reads back exactly as written.
 */
export function normaliseLoop(loop: Autoloop, venue: VenueInfo): Autoloop {
  const beat = (b: number) => toBeat(toTick(b)), level = (v: number) => round(v, 2)
  const span = <T extends { from: number; to: number }>(e: T): T => ({ ...e, from: beat(e.from), to: beat(e.to) })
  const tint = ({ startExtra, endExtra, ...c }: ReadableColour) => ({ ...span(c), ...extras(startExtra, endExtra) })
  const points = (list?: { beat: number; percent: number }[]) => list?.map((q) => ({ beat: beat(q.beat), percent: level(q.percent) }))
  const pair = (q: { start: number; end: number }) => ({ start: level(q.start), end: level(q.end) })
  const mv = (list?: ReadableMovement[]) => list?.map(({ reverse, ...m }) => ({ ...span(m), speed: pair(m.speed), size: pair(m.size), ...(reverse ? { reverse } : {}) }))
  const strobes = (list?: { from: number; to: number; start: number; end: number }[]) => list?.map((s) => ({ ...span(s), ...pair(s) }))
  const order = placeOf(venue)
  const m = loop.main
  return {
    ...loop,
    main: tidy({
      ...m, intensity: points(m.intensity), colour: m.colour?.map(tint), strobe: strobes(m.strobe), movements: mv(m.movements),
      positions: m.positions?.map((p) => ({ ...p, beat: beat(p.beat) })), cues: m.cues?.map((c) => ({ ...c, beat: beat(c.beat) })),
    }),
    tracks: loop.tracks.map((t) => normalTrack({
      ...t, colour: t.colour?.map(tint), movements: mv(t.movements),
      intensity: t.intensity && { active: t.intensity.active.map(span), points: points(t.intensity.points)! },
      strobe: strobes(t.strobe), positions: t.positions && { active: t.positions.active.map(span), points: t.positions.points.map((p) => ({ ...p, beat: beat(p.beat) })) },
    }))
      .filter((t) => Object.keys(t).length > 1 || !order.has(t.fixture))
      .sort((a, b) => (order.get(a.fixture) ?? 9999) - (order.get(b.fixture) ?? 9999)),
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
export function readableToLoop(loop: Autoloop, venues: Venue[], before?: { file: AutoloopFile; readable: Autoloop }): AutoloopFile {
  const venue = venues[0]!, rows = rowsOf(venues), rowsIn = (v: Venue) => rows.filter((r) => r.venue === v).map((r) => r.row)
  // In a venue with groups SoundSwitch lists the tracks by number.
  const listed = (v: Venue) => (v.groups.length ? rowsIn(v).sort((a, b) => a - b) : rowsIn(v))
  const file = before ? structuredClone(before.file) : newAutoloop(venue, listed(venue), idMap(venue.positions), idMap(venue.attributeCues), loop.lengthBeats / BEATS_PER_BAR)
  if (!before) for (const v of venues.slice(1)) {
    file.sections.push({ venue: v.guid, tracks: listed(v).map((row) => emptyFixtureTrack(row, file.main.positionMap)) })
    file.rowDefaults!.push(...rowsIn(v).map(() => UNSET))
  }
  file.lengthBars = loop.lengthBeats / BEATS_PER_BAR
  const old = before?.readable
  const m = file.main, main = loop.main
  const changed = (key: keyof Autoloop['main']) => !same(main[key], old?.main[key])

  if (changed('intensity')) { m.intensity = (main.intensity ?? []).map(pointIn); if (!before || m.sel === -1 || !m.intensity.length) m.sel = m.intensity.length ? 0 : -1 }
  if (changed('colour')) m.colours = (main.colour ?? []).map(colourIn)
  if (changed('strobe')) m.strobe = (main.strobe ?? []).map(strobeIn)
  if (changed('movements')) m.movements = (main.movements ?? []).map(movementIn)
  /** Every track of a loop carries the same map of positions, so a new one goes into all of them. */
  const place = (list: { beat: number; position: string }[]) => {
    const out = list.map((p) => {
      const got = indexFor(m.positionMap, p.position, venue.positions.find((x) => x.guid === p.position)!.index)
      m.positionMap = got.map
      return { tick: toTick(p.beat), index: got.index }
    })
    for (const s of file.sections) for (const t of s.tracks) t.positionMap = m.positionMap
    return out
  }
  if (changed('positions')) m.positions = place(main.positions ?? [])
  if (changed('cues')) {
    file.cues = (main.cues ?? []).map((c) => {
      const got = indexFor(file.cueMap, c.cue, venue.attributeCues.find((x) => x.guid === c.cue)!.index)
      file.cueMap = got.map
      return { tick: toTick(c.beat), index: got.index }
    })
  }

  for (const { id, venue: home, row } of rows) {
    const now = loop.tracks.find((t) => t.fixture === id), was = old?.tracks.find((t) => t.fixture === id)
    if (same(now, was)) continue
    let section = file.sections.find((s) => s.venue === home.guid)
    if (!section) file.sections.push(section = { venue: home.guid, tracks: [] })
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
    if (!same(now?.strobe, was?.strobe)) track.strobe = (now?.strobe ?? []).map(strobeIn)
    if (!same(now?.positions, was?.positions)) {
      track.positions = place(now?.positions?.points ?? [])
      track.extraRanges = (now?.positions?.active ?? []).map((r) => ({ start: toTick(r.from), end: toTick(r.to) }))
    }
    if (!same(now?.movements, was?.movements)) track.movements = (now?.movements ?? []).map(movementIn)
  }
  return file
}

/** Removes rows of fixtures that are no longer patched. Returns what was dropped. */
export function cleanLoop(file: AutoloopFile, venues: Venue[]): string[] {
  const removed: string[] = [], main = venues[0]!
  // What belongs to a light that could not be read is no leftover.
  if (!venues.every((v) => v.complete)) return removed
  const rows = new Map(venues.map((v) => [v.guid, new Set([...v.fixtures, ...v.groups].map((f) => f.row))]))
  const count = () => file.sections.reduce((n, s) => n + s.tracks.length, 0), uniform = !!file.rowDefaults && file.rowDefaults.length === count() && file.rowDefaults.every((v) => v === UNSET)
  // Factory loops carry programming for the venues of whoever made them. Without those venues it can never play.
  const foreign = file.sections.filter((s) => !rows.has(s.venue))
  if (foreign.length) {
    file.sections = file.sections.filter((s) => rows.has(s.venue))
    if (!file.sections.length) file.sections.push({ venue: main.guid, tracks: [...rows.get(main.guid)!].sort((a, b) => a - b).map((row) => emptyFixtureTrack(row, file.main.positionMap)) })
    removed.push(`programming for ${foreign.length} venue${foreign.length > 1 ? 's' : ''} that ${foreign.length > 1 ? 'are' : 'is'} not in this project`)
  }
  const drop = file.sections.flatMap((s) => s.tracks.filter((t) => !rows.get(s.venue)!.has(t.id)))
  if (drop.length) {
    const full = drop.filter((t) => t.intensity.length || t.colours.length || t.movements.length || t.positions.length || t.extraRanges.length || t.strobe.length)
    for (const s of file.sections) s.tracks = s.tracks.filter((t) => rows.get(s.venue)!.has(t.id))
    if (full.length) removed.push(`programming on ${full.length} removed fixture${full.length > 1 ? 's' : ''} (old row ${full.map((t) => t.id).join(', ')})`)
    if (drop.length > full.length) removed.push(`${drop.length - full.length} empty row${drop.length - full.length > 1 ? 's' : ''} of removed fixtures`)
  }
  if (uniform) file.rowDefaults = Array.from({ length: count() }, () => UNSET)
  const prune = (map: IdIndex[], known: { guid: string }[]) => {
    const ids = new Set(known.map((k) => k.guid))
    const dead = new Set(map.filter((e) => !ids.has(e.guid)).map((e) => e.index))
    return { dead, map: map.filter((e) => ids.has(e.guid)) }
  }
  const p = prune(file.main.positionMap, main.positions), c = prune(file.cueMap, main.attributeCues)
  if (p.dead.size) {
    const n = [file.main, ...file.sections.flatMap((s) => s.tracks)].flatMap((t) => t.positions).filter((x) => p.dead.has(x.index)).length
    file.main.positions = file.main.positions.filter((x) => !p.dead.has(x.index))
    file.main.positionMap = p.map
    for (const t of file.sections.flatMap((s) => s.tracks)) { t.positionMap = p.map; t.positions = t.positions.filter((x) => !p.dead.has(x.index)) }
    if (n) removed.push(`${n} use${n > 1 ? 's' : ''} of deleted positions`)
  }
  if (c.dead.size) {
    const n = file.cues.filter((x) => c.dead.has(x.index)).length
    file.cues = file.cues.filter((x) => !c.dead.has(x.index))
    file.cueMap = c.map
    if (n) removed.push(`${n} use${n > 1 ? 's' : ''} of deleted attribute cues`)
  }
  return removed
}

// ---------------------------------------------------------------- static looks


export function lookToReadable(look: Look, venue: Venue, slot: number, many = false): StaticLook {
  return {
    schema: 'static-look/v1', id: lookId(slot, venue.tag), slot, ...(many ? { venue: venue.guid } : {}), name: named(look.name, String(slot)),
    fixtures: venue.fixtures.flatMap((f): LookFixture[] => {
      const at = <T extends { key: number }>(l: T[]) => l.find((e) => e.key === f.device)
      const i = at(look.intensity), s = at(look.strobe), c = at(look.colour), p = at(look.position)
      const attributes = Object.fromEntries(look.attributes.filter((a) => a.row === f.row).map((a) => [attributeName(venue, f.row, a.attribute), toByte(a.value)]))
      const entry: LookFixture = {
        fixture: fixtureId(venue, f.row),
        ...(i ? { intensity: unit(i.value) } : {}), ...(s ? { strobe: unit(s.value) } : {}), ...(c ? { colour: toHex(c.argb), ...(unpackExtra(c.extra) ? { colourExtra: unpackExtra(c.extra) } : {}) } : {}),
        ...(p && venue.positions.some((x) => x.guid === p.guid) ? { position: p.guid } : {}),
        ...(Object.keys(attributes).length ? { attributes } : {}),
      }
      return Object.keys(entry).length > 1 ? [entry] : []
    }),
  }
}

export function normaliseLook(look: StaticLook, venue: VenueInfo): StaticLook {
  const order = placeOf(venue)
  return {
    ...look,
    fixtures: look.fixtures.map((f) => {
      const { attributes, colourExtra, ...rest } = f, extra = tidyExtra(colourExtra)
      if (extra) Object.assign(rest, { colour: rest.colour ?? '#000000', colourExtra: extra })
      if (rest.intensity !== undefined) rest.intensity = round(rest.intensity, 2)
      if (rest.strobe !== undefined) rest.strobe = round(rest.strobe, 2)
      return attributes && Object.keys(attributes).length ? { ...rest, attributes } : rest
    })
      .filter((f) => Object.keys(f).length > 1 || !order.has(f.fixture))
      .sort((a, b) => (order.get(a.fixture) ?? 9999) - (order.get(b.fixture) ?? 9999)),
  }
}

export function readableToLook(look: StaticLook, venue: Venue, before?: { raw: Look; readable: StaticLook }): Look {
  const out: Look = before ? structuredClone(before.raw) : { name: '', intensity: [], strobe: [], colour: [], position: [], attributes: [] }
  out.name = look.name
  for (const f of venue.fixtures) {
    const now = look.fixtures.find((x) => x.fixture === fixtureId(venue, f.row)), was = before?.readable.fixtures.find((x) => x.fixture === fixtureId(venue, f.row))
    const put = <T extends { key: number }>(list: T[], entry: T | undefined): T[] =>
      [...list.filter((e) => e.key !== f.device), ...(entry ? [entry] : [])].sort((a, b) => a.key - b.key)
    if (now?.intensity !== was?.intensity) out.intensity = put(out.intensity, now?.intensity === undefined ? undefined : { key: f.device, value: now.intensity / 100 })
    if (now?.strobe !== was?.strobe) out.strobe = put(out.strobe, now?.strobe === undefined ? undefined : { key: f.device, value: now.strobe / 100 })
    if (now?.colour !== was?.colour || !same(now?.colourExtra, was?.colourExtra)) { const extra = packExtra(now?.colourExtra); out.colour = put(out.colour, now?.colour === undefined ? undefined : { key: f.device, argb: fromHex(now.colour), ...(extra ? { extra } : {}) }) }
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
  if (!venue.complete) return []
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
