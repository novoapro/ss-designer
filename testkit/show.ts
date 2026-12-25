import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  BUTTON_FILES, compareGuids, emptyFixtureTrack, newAutoloop, UNSET, writeAutoloop, writeButtons, writeLoopIndex, writeVenueButtons,
  type Button, type FixtureTrack, type IdIndex, type Look,
} from '../packages/codec/src/index.ts'
import { deviceOf, venueFile, type MadeAttribute, type MadeCue, type MadeFile, type MadePosition, type MadeProfile } from './venue-file.ts'

/**
 * Two made-up SoundSwitch projects for the tests: `showFiles()` is one venue with a small rig, 108 autoloops and the leftovers of an older
 * rig, and `tourFiles()` has three venues with groups. Always the same bytes. Nothing in here comes from anybody's project.
 */
export type Files = Map<string, Uint8Array>
export const guid = (kind: number, n: number) => `${kind.toString(16).padStart(8, '0').toUpperCase()}-5D00-4000-8000-${n.toString(16).padStart(12, '0').toUpperCase()}`
export const HOME_VENUE = guid(0x40e00001, 1), GONE_VENUE = guid(0x60e00001, 1)
const byte = (v: number) => v * 0x01010101, FULL = 4294967200, TICKS = 600
const level = (percent: number) => Math.round((percent / 100) * 65535)

const attribute = (type: number, name: string, channel: number, fine?: number): MadeAttribute => ({ type, name, channel, ...(fine === undefined ? {} : { fine }) })
const wheel = (names: [string, number][]) => names.map(([name, rgb], i) => ({ name, argb: (0xff000000 | rgb) >>> 0, from: i * 10, to: i * 10 + 9 }))
const one = (id: number, name: string, maker: string, channels: number, attributes: MadeAttribute[]): MadeProfile => ({ guid: guid(0x9f0f11e0, id), name, maker, modes: [{ name: 'Mode 1', channels, cells: [{ name: '', attributes }] }] })

export const HEAD = 'MNP 120W MJ-OS-016 Moving Head Light', PANEL = 'MNP 500W - 960 LEDs Stage Light And Strobe'
const smoke = one(1, 'MNP Smoke', 'Unknown', 1, [attribute(60, 'Shoot', 0)])
const head = one(2, HEAD, 'Unknown', 12, [
  attribute(3, 'Pan', 0, 1), attribute(4, 'Tilt', 2, 3), attribute(17, 'Motor Speed', 4), attribute(1, 'Dimmer', 5), attribute(41, 'Strobe', 6),
  { ...attribute(2, 'Color', 7), wheel: wheel([['White', 0xffffff], ['Red', 0xff0000], ['Green', 0x00ff00], ['Blue', 0x0000ff], ['Magenta / Fuchsia', 0xff00ff], ['Yellow', 0xffff00], ['Web Orange', 0xffa500], ['Cyan / Aqua', 0x00ffff]]) },
  attribute(8, 'Gobo', 8), attribute(12, 'Prism', 9), attribute(88, 'Auto Mode', 10), attribute(89, 'Reset', 11),
])
const panel = one(3, PANEL, 'Unknown', 11, [
  attribute(1, 'Intensity', 0), attribute(14, 'Red', 4), attribute(15, 'Green', 5), attribute(16, 'Blue', 6), attribute(87, 'Inner White Intensity', 10), attribute(82, 'Outer RGB Mode', 2),
  attribute(83, 'Outer RGB Speed', 3), attribute(84, 'Inner White Strobe', 7), attribute(85, 'Inner White Mode', 8), attribute(86, 'Inner White Speed', 9), attribute(41, 'Strobe', 1),
])
const ledSmoke = one(4, 'MNP LED SMOKE MACHINE', 'UKing', 6, [attribute(60, 'Smoke', 0), attribute(14, 'Red', 1), attribute(15, 'Green', 2), attribute(16, 'Blue', 3), attribute(41, 'Strobe', 4), attribute(82, 'MODE', 5)])
const laser = one(5, 'Kinta FX ILS', 'Chauvet', 9, [
  attribute(82, 'Auto Program', 0), attribute(83, 'Program Speed', 1),
  { ...attribute(2, 'Color Wheel', 2), wheel: wheel([['Red', 0xff0000], ['Green', 0x00ff00], ['Blue', 0x0000ff], ['White', 0xffffff], ['Yellow', 0xffff00], ['Magenta / Fuchsia', 0xff00ff], ['Cyan / Aqua', 0x00ffff], ['Black', 0x000000]]) },
  attribute(84, 'Motor', 4), attribute(85, 'Pattern Options', 5), attribute(86, 'Laser Colors', 6), attribute(87, 'Laser Strobe', 7), attribute(88, 'Laser Rotation', 8),
])

const HEADS = [31, 34] as const, PANELS = [51, 52] as const, GONE_ROW = 14
const POSITIONS: [string, [number, number], [number, number]][] = [
  ['Stage Left', [27, 89], [27, 89]], ['Stage Right', [37, 87.4], [35.5, 87.4]], ['Dance Floor Center', [33.7, 87.6], [30.7, 89]], ['Up', [31, 99.3], [33.7, 100]],
  ['DJ Booth', [34.4, 73.2], [29.3, 74.8]], ['Down', [30.5, 83.5], [35.8, 82.8]], ['Crossed Over', [38.8, 94.3], [26.3, 94.3]], ['Out', [22.8, 97.3], [42.3, 97.3]],
]
const positions: MadePosition[] = POSITIONS.map(([name, a, b], i) => ({
  guid: guid(0x90500000 + i * 0x01010101, i + 1), name,
  values: { [HOME_VENUE]: [{ row: GONE_ROW, pan: 32639, tilt: 32639 }, ...[a, b].map(([pan, tilt], k) => ({ row: HEADS[k]!, pan: level(pan), tilt: level(tilt) }))], [GONE_VENUE]: [{ row: 9, pan: 1, tilt: 2 }] },
}))
const PATTERNS: [string, number][] = [['No Pattern', 0], ['Pattern 1 White', 53], ['Pattern 1 Yellow', 42], ['Pattern 1 Blue', 40], ['Pattern 1 Multi', 56], ['Pattern 1 Green', 38], ['Pattern 1 Red', 35], ['Pattern 2 Red', 59], ['Pattern 2 White', 75], ['Pattern 2 Multi', 79], ['Pattern 3 Green', 84], ['Pattern 3 White', 100], ['Pattern 3 Multi', 103], ['Pattern 4 White', 125], ['Pattern 4 Blue', 111], ['Pattern 4 Multi', 127], ['Pattern 5 Blue and White', 170], ['Pattern 5 Red and Green', 154], ['Pattern 6 Red and Green', 155]]
const both = (rows: readonly number[], list: [number, number][]) => rows.flatMap((row) => list.map(([type, value]) => ({ row, attribute: type, value: byte(value) })).sort((a, b) => a.attribute - b.attribute))
const CUES: [string, { row: number; attribute: number; value: number }[]][] = [
  ...[...PATTERNS, ['Multicolor', 254] as [string, number]].map(([n, v]): [string, ReturnType<typeof both>] => [`RGB - ${n}`, both(PANELS, [[82, v], [83, v ? 50 : 0]])]),
  ...([['No Strobe', 0, 0, 0, 0], ['Standard', 134, 0, 0, 255], ['Pattern 1', 0, 90, 141, 0], ['Pattern 2', 0, 110, 141, 0], ['Pattern 3', 0, 151, 141, 0]] as const).map(([n, a, b, c, d]): [string, ReturnType<typeof both>] => [`Strobe - ${n}`, both(PANELS, [[84, a], [85, b], [86, c], [87, d]])]),
  ...([['No Gobo', 8, 0], ['Gobo Star', 8, 86], ['Gobo Cross Flower', 8, 67], ['Gobo Cross', 8, 50], ['Gobo Ciclon', 8, 110], ['No Prism', 12, 0], ['Prism Static', 12, 130], ['Prism Moving', 12, 165]] as const).map(([n, t, v]): [string, ReturnType<typeof both>] => [`MH - ${n}`, both(HEADS, [[t, v]])]),
  ['Smoke ON', [{ row: 27, attribute: 60, value: byte(255) }]], ['Smoke OFF', [{ row: 27, attribute: 60, value: 0 }]],
  ['Laser Tunnel', both([83], [[82, 0], [83, 0], [84, 227], [85, 45], [86, 110], [87, 0], [88, 221]])],
]
/** One cue still has a value for a light that is gone. */
const cues: MadeCue[] = CUES.map(([name, own], i) => ({ guid: guid(0xc0e00000 + i * 0x00030201, i + 1), name, values: { [HOME_VENUE]: i === 28 ? [{ row: GONE_ROW, attribute: 8, value: byte(1) }, ...own] : own } }))
const span = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i)
const folders = [{ name: 'RGB', row: 0, items: span(0, 20) }, { name: 'Strobes', row: 1, items: span(20, 5) }, { name: 'Moving Head', row: 2, items: span(25, 8) }, { name: 'Smoke', row: 3, items: span(33, 2) }, { name: 'Derby', row: 4, items: [] }]

const key = (row: number) => deviceOf(row), at = (name: string) => positions.find((p) => p.name === name)!.guid
const pattern = (n: number) => ({ attributes: both(PANELS, [[82, n], [83, 50]]) }), white = (n: number) => ({ attributes: both(PANELS, [[84, n], [87, 255]]) }), gobo = (n: number) => ({ attributes: both(HEADS, [[8, n]]) })
const aimed = (name: string) => ({ position: HEADS.map((r) => ({ key: key(r), guid: at(name) })) })
const all = (rows: readonly number[], value: number) => rows.map((r) => ({ key: key(r), value }))
/** Slot to look. The empty ones only have a name; "Smoke" still sets a light that is gone. */
const LOOKS: Record<number, Partial<Look>> = {
  1: { name: 'Smoke', attributes: [{ row: GONE_ROW, attribute: 60, value: byte(255) }] }, 2: { name: 'Strobe 20%', ...white(51) }, 3: { name: 'RGB Multicolor', ...pattern(254) }, 4: { name: 'MH Gobo Mix', ...gobo(200) }, 5: { name: 'MH -  Dance Floor', ...aimed('Dance Floor Center') },
  6: { name: 'Laser OFF' }, 7: { name: 'Laser Dolphin' }, 9: { name: 'Smoke LED' }, 10: { name: 'Strobe 50%', ...white(128) }, 11: { name: 'RGB Pattern 1', ...pattern(56) }, 12: { name: 'MH Gobo Circles', ...gobo(30) }, 13: { name: 'MH - Up', ...aimed('Up'), ...gobo(0) },
  14: { name: 'Laser Line' }, 15: { name: 'Laser Rotating Line' }, 17: { name: '17', attributes: [{ row: 82, attribute: 82, value: byte(100) }] }, 18: { name: 'Strobe 90%', ...white(230) }, 19: { name: 'RGB Pattern 2', ...pattern(79) }, 20: { name: 'MH Gobo Stars', ...gobo(86) }, 21: { name: 'MH - Crossover', ...aimed('Crossed Over') },
  22: { name: 'Laser Dots' }, 23: { name: 'Laser Rotating Cube' }, 26: { name: 'Strobe Lamp 70%', intensity: all(PANELS, 0.7) }, 27: { name: 'RGB Strobe', intensity: all(PANELS, 1), strobe: all(PANELS, 0.6) }, 28: { name: 'MH Gobo Hurricane', ...gobo(110) }, 29: { name: 'MH - DJ Booth', ...aimed('DJ Booth'), ...gobo(0) },
  30: { name: 'Laser Dots Chasing' }, 31: { name: 'Laser Dots Shower' },
}

const show: MadeFile = {
  venues: [{
    guid: HOME_VENUE, name: 'Default', profiles: [smoke, head, panel, ledSmoke, laser], looks: LOOKS,
    fixtures: [
      { row: 27, name: smoke.name, profile: smoke.guid, address: 0 }, { row: 31, name: head.name, profile: head.guid, address: 36 }, { row: 34, name: head.name, profile: head.guid, address: 24 }, { row: 51, name: panel.name, profile: panel.guid, address: 2 },
      { row: 52, name: panel.name, profile: panel.guid, address: 13 }, { row: 82, name: ledSmoke.name, profile: ledSmoke.guid, address: 69 }, { row: 83, name: laser.name, profile: laser.guid, address: 49 },
    ],
  }],
  positions, cues, folders, staleBanks: [GONE_VENUE],
}

// ---------------------------------------------------------------- autoloops

const COLOURS = [0xffff0000, 0xffffa500, 0xffffff00, 0xff00ff00, 0xff00ffff, 0xff0000ff, 0xffff00ff, 0xffffffff]
const tick = (beat: number) => Math.round(beat * TICKS)
const point = (beat: number, percent: number) => ({ tick: tick(beat), tick2: tick(beat), value: Math.round((percent / 100) * FULL), flag: 0 })
const colour = (from: number, to: number, a: number, b = a) => ({ start: tick(from), end: tick(to), from: COLOURS[a % 8]!, to: COLOURS[b % 8]! })
const move = (from: number, to: number, shape: number, speed: number) => ({ start: tick(from), end: tick(to), params: [speed, speed, 0.5, 0.5], flag: shape % 2, shape })
const ids = (items: { guid: string }[]): IdIndex[] => items.map(({ guid: g }, index) => ({ guid: g, index })).sort((a, b) => compareGuids(a.guid, b.guid))

/** Slots per bank, in the order of the pads: the first 8 of every bank are in slots 1 to 32, as SoundSwitch wants it. */
const BANKS: [string, number[]][] = [
  ['Bank 1 : Dynamic', [5, 6, 7, 1, 8, 2, 9, 10, 33, 34, 35, 36]], ['Bank 2 : Upbeat', [...span(11, 8), ...span(41, 24)]],
  ['Bank 3 : Smooth', [3, 4, ...span(19, 6), ...span(73, 24)]], ['Bank 4 : Random', [...span(25, 8), ...span(105, 24)]],
]

function autoloop(slot: number): Uint8Array {
  const positionMap = [...ids(positions), { guid: guid(0xdead0001, 1), index: 40 }].sort((a, b) => compareGuids(a.guid, b.guid)), cueMap = [...ids(cues), { guid: guid(0xdead0002, 1), index: 90 }].sort((a, b) => compareGuids(a.guid, b.guid))
  const f = newAutoloop({ guid: HOME_VENUE, name: 'Default' }, [GONE_ROW, 27, 31, 34, 51, 52, 82, 83], positionMap, cueMap, 16)
  const m = f.main, tracks = f.sections[0]!.tracks, own = (row: number, part: Partial<FixtureTrack>) => Object.assign(tracks.find((t) => t.id === row)!, part)
  m.sel = 0
  m.intensity = span(0, 5 + (slot % 4)).flatMap((i) => [point(i * 8, 100), point(i * 8 + 4 + (slot % 3), 30 + ((slot * 7 + i * 11) % 50))]).filter((p) => p.tick <= tick(64))
  m.colours = span(0, 4).map((i) => colour(i * 16, i * 16 + 16, slot + i, slot + i + (slot % 2)))
  m.positions = span(0, 4).map((i) => ({ tick: tick(i * 16), index: (slot + i * 3) % positions.length }))
  // Two of its uses are of a position and a cue that were deleted.
  if (slot % 9 === 0) m.positions.push({ tick: tick(60), index: 40 })
  f.cues = [{ tick: 0, index: 20 + (slot % 5) }, { tick: 0, index: slot % 20 }, { tick: tick(32), index: 25 + (slot % 5) }, ...(slot % 9 === 0 ? [{ tick: tick(40), index: 90 }] : [])]
  m.movements = [move(0, 32, slot % 10, 0.4), move(32, 64, (slot + 3) % 10, 0.2)]
  if (slot % 4 === 0) m.strobe = [{ a: 1, b: 1, start: tick(60), end: tick(64), from: 70, to: 70 }]
  for (const [i, row] of HEADS.entries()) if (slot % 3) own(row, { colours: [colour(0, 32, slot + 2 + i)], movements: [move(0, 16, (slot + i) % 10, 0.3)] })
  own(51, { colours: [colour(0, 16, slot + 4), colour(16, 48, slot + 5, slot + 6)] })
  own(52, { intensity: [point(0, 20), point(8, 90)], intensityActive: [{ start: 0, end: tick(8) }], colours: [colour(32, 64, slot + 1)] })
  if (slot % 5 === 0) own(GONE_ROW, { colours: [colour(0, 8, 1)] })
  if (slot % 6 === 0) { f.docver = 12; f.rowDefaults = null; f.sections.push({ venue: GONE_VENUE, tracks: [{ ...emptyFixtureTrack(9, positionMap), colours: [colour(0, 64, 2)] }] }) }
  return writeAutoloop(f)
}

const LOOP = 'SoundSwitch.Controls.AutoLoopsPlayAutoloop', LOOK = 'SoundSwitch.Controls.StaticOverride'
const sorted = (l: Button[]) => l.sort((a, b) => (a.name < b.name ? -1 : 1)), none = (name: string): Button => ({ name, colour: '#000000', flag: 0 })
const buttonFiles = (venues: string[]): [string, Uint8Array][] => [
  [`recordable/${BUTTON_FILES.first}`, writeButtons(sorted(span(0, 32).flatMap((i) => [none(LOOP + i), none(LOOK + i)])))],
  [`recordable/${BUTTON_FILES.rest}`, writeButtons(sorted(span(0, 4).flatMap((b) => span(b * 32 + 8, 24)).map((i) => none(LOOP + i))))],
  [`recordable/${BUTTON_FILES.looks}`, writeVenueButtons(venues.map((v) => `{${v}}`).sort().map((venue) => ({ venue, buttons: sorted(span(0, 32).map((i) => none(LOOK + i))) })))],
]
const indexes = (banks: [string, number[]][], nameOf: (slot: number) => string, bars: number): [string, Uint8Array][] => {
  const entries = banks.flatMap(([, slots], bank) => slots.map((s) => ({ slot: s - 1, lengthBars: bars, name: nameOf(s), bank }))).sort((a, b) => a.slot - b.slot), names = banks.map(([n]) => n), order = banks.map(([, l]) => l.map((s) => s - 1))
  return [
    ['SoundSwitchAutoLoops.bin', writeLoopIndex({ docver: 3, banks: names, entries: entries.filter((e) => e.slot < 32), order: order.map((l) => l.filter((s) => s < 32)) })],
    ['SoundSwitchAutoLoopsEx.bin', writeLoopIndex({ docver: 3, banks: names, entries: entries.filter((e) => e.slot >= 32), order })],
  ]
}

/** "Dynamic Autoloop 3" is the third pad of the first bank. */
const nameOf = (slot: number) => { const [bank, slots] = BANKS.find(([, l]) => l.includes(slot))!, name = bank.split(' : ')[1]!; return `${name === 'Dynamic' ? 'Dynamic Autoloop' : name} ${slots.indexOf(slot) + 1}` }
export const positionId = at
/** A loop with one of everything at known beats, as an agent would send it. */
export const CALIBRATION = { contextOn: { 'show:goal': 'Checks the lights', [at('Stage Left')]: 'The left side', [at('Stage Right')]: 'The right side', [cues.find((c) => c.name === 'MH - Gobo Star')!.guid]: 'A star' }, autoloops: [{ schema: 'autoloop/v1', id: 'calibration', name: 'Calibration', bank: 1, lengthBeats: 64, tracks: [], about: { context: 'Shows every kind of event once, to check the timeline', energy: 'low' }, main: {
  intensity: [{ beat: 0, percent: 40 }, { beat: 16, percent: 100 }, { beat: 40, percent: 60 }, { beat: 64, percent: 40 }],
  colour: [{ from: 0, to: 16, start: '#FF0000', end: '#FF0000' }, { from: 32, to: 48, start: '#0000FF', end: '#FF0000' }],
  strobe: [{ from: 52, to: 56, start: 50, end: 50 }], positions: [{ beat: 0, position: 'Stage Left' }, { beat: 32, position: 'Stage Right' }],
  movements: [{ from: 16, to: 32, shape: 'circle', speed: { start: 40, end: 40 }, size: { start: 30, end: 30 } }], cues: [{ beat: 0, cue: 'MH - Gobo Star' }],
} }] }

let made: Files | undefined
/** The files of the show, by name. A new map each time; the bytes are shared, so copy before changing them. */
export const showFiles = (): Files => new Map(made ??= new Map([
  ['SoundSwitchVenues.bin', venueFile(show)], ...indexes(BANKS, nameOf, 16),
  ...BANKS.flatMap(([, l]) => l).sort((a, b) => a - b).map((s): [string, Uint8Array] => [`SSAutoLoop${s}.ssfile`, autoloop(s)]),
  ['SoundSwitchTrackMap.bin', new Uint8Array([1, 2, 3])], ...buttonFiles([GONE_VENUE, HOME_VENUE]),
]))

// ---------------------------------------------------------------- several venues, with groups

export const EMPTY_VENUE = guid(0x00b1a000, 1), CLUB = guid(0xc1ab0001, 1), BAR = guid(0xba400001, 1)
const par: MadeProfile = { guid: guid(0x9f0f11e0, 11), name: 'Par 64', maker: 'Acme', modes: [
  { name: '7 Channel Mode', channels: 7, cells: [{ name: '', attributes: [attribute(1, '', 6), attribute(14, '', 0), attribute(15, '', 1), attribute(16, '', 2), attribute(41, '', 4), attribute(82, 'Macro', 3)] }] },
  { name: '3 Channel Mode', channels: 3, cells: [{ name: '', attributes: [attribute(14, '', 0), attribute(15, '', 1), attribute(16, '', 2)] }] },
] }
const spot = one(12, 'Spot 250', 'Acme', 6, [attribute(3, '', 0), attribute(4, '', 1), attribute(1, '', 2), attribute(41, '', 3), { ...attribute(2, '', 4), wheel: wheel([['White', 0xffffff], ['Red', 0xff0000]]) }, attribute(8, '', 5)])
const bar: MadeProfile = { guid: guid(0x9f0f11e0, 13), name: 'Party Bar', maker: 'Acme', modes: [{ name: 'Mode 1', channels: 12, cells: [
  { name: 'Mover', attributes: [attribute(3, '', 0), attribute(4, '', 1), attribute(1, '', 2)] }, { name: 'Par', attributes: [attribute(14, '', 3), attribute(15, '', 4), attribute(16, '', 5), attribute(106, '', 6)] }, { name: 'MASTER', attributes: [attribute(41, '', 11), attribute(82, 'Laser', 10)] },
] }] }
const tourPositions: MadePosition[] = [
  { guid: guid(0x90500000, 21), name: 'Centre', values: { [EMPTY_VENUE]: [], [CLUB]: [{ row: 13, pan: level(40), tilt: level(60) }], [BAR]: [{ row: 11, pan: level(10), tilt: level(20) }] } },
  { guid: guid(0x90500000, 22), name: 'Wall', values: { [EMPTY_VENUE]: [], [CLUB]: [{ row: 13, pan: level(70), tilt: level(80) }], [BAR]: [] } },
]
const tourCues: MadeCue[] = [
  { guid: guid(0xc0e00000, 21), name: 'Gobo', values: { [CLUB]: [{ row: 13, attribute: 8, value: byte(86) }], [BAR]: [{ row: 13, attribute: 82, value: byte(9) }] } },
  { guid: guid(0xc0e00000, 22), name: 'Laser', values: { [CLUB]: [], [BAR]: [{ row: 13, attribute: 82, value: byte(200) }] } },
]
/** The rows of the club and the bar overlap on purpose: SoundSwitch counts them per venue. */
const tour: MadeFile = {
  venues: [
    { guid: EMPTY_VENUE, name: 'Blank Venue', profiles: [], fixtures: [] },
    {
      guid: CLUB, name: 'Club', profiles: [par, spot], tracks: [{ row: 2, name: 'Pars', tracks: [10, { row: 3, name: 'Back', tracks: [11, 12] }] }, 13],
      fixtures: [{ row: 10, name: 'Par front', profile: par.guid, address: 0, controlGroup: 1 }, { row: 11, name: 'Par left', profile: par.guid, address: 10, mode: 1, controlGroup: 2 }, { row: 12, name: 'Par right', profile: par.guid, address: 20, mode: 1 }, { row: 13, name: 'Spot', profile: spot.guid, address: 30 }],
      looks: { 1: { name: 'Club red', colour: [{ key: deviceOf(10), argb: 0xffff0000 }] }, 40: { name: 'Club late', intensity: [{ key: deviceOf(13), value: 0.5 }] } },
    },
    {
      guid: BAR, name: 'Bar', profiles: [bar], tracks: [{ row: 2, name: 'Party Bar', tracks: [11, 12, 13] }],
      fixtures: [{ row: 11, name: 'Party Bar', profile: bar.guid, address: 0, cells: [{ row: 11, name: 'Mover' }, { row: 12, name: 'Par' }, { row: 13, name: 'MASTER' }] }],
      looks: { 1: { name: 'Bar UV', colour: [{ key: deviceOf(12), argb: 0xff000000, extra: 0x0000ff00 }] } },
    },
  ],
  positions: tourPositions, cues: tourCues,
}
function tourLoop(): Uint8Array {
  const map = ids(tourPositions), f = newAutoloop({ guid: CLUB, name: 'Club' }, [2, 3, 10, 11, 12, 13], map, ids(tourCues), 8)
  f.sections.push({ venue: BAR, tracks: [2, 11, 12, 13].map((r) => emptyFixtureTrack(r, map)) })
  f.rowDefaults = Array.from({ length: 10 }, () => UNSET)
  f.main.intensity = [point(0, 100)]; f.main.sel = 0; f.main.colours = [colour(0, 32, 5)]; f.main.positions = [{ tick: 0, index: 0 }]; f.cues = [{ tick: 0, index: 0 }]
  const own = (section: number, row: number, part: Partial<FixtureTrack>) => Object.assign(f.sections[section]!.tracks.find((t) => t.id === row)!, part)
  own(0, 2, { colours: [colour(0, 16, 0)], intensity: [point(0, 40)], intensityActive: [{ start: 0, end: tick(8) }] })
  own(0, 3, { colours: [colour(0, 8, 3)] })
  own(0, 11, { colours: [colour(0, 4, 2)] })
  own(1, 2, { colours: [colour(0, 32, 6)] })
  own(1, 12, { colours: [{ ...colour(0, 8, 4), fromExtra: 0x0000ff00, toExtra: 0x0000ff00 }] })
  return writeAutoloop(f)
}
export const tourFiles = (): Files => new Map([
  ['SoundSwitchVenues.bin', venueFile(tour)], ...indexes([['Bank 1', [1]], ['Bank 2', []]], () => 'Opening', 8), ['SSAutoLoop1.ssfile', tourLoop()], ...buttonFiles([EMPTY_VENUE, CLUB, BAR]),
])

/** A big rig: 32 pars and 16 moving heads in groups of eight, the pars in one group around theirs. Only the first four heads stand alone. */
export const festivalFiles = (): Files => {
  const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i), names = ['Front', 'Left', 'Right', 'Back'], map = ids(tourPositions)
  const pars = names.map((name, i) => ({ row: 201 + i, name, tracks: rows(10 + i * 8, 8) }))
  const stage: MadeFile = { venues: [{
    guid: CLUB, name: 'Festival', profiles: [par, spot], tracks: [{ row: 200, name: 'All pars', tracks: pars }, ...rows(50, 4), { row: 205, name: 'Heads', tracks: rows(54, 12) }],
    fixtures: [...rows(10, 32).map((row, i) => ({ row, name: `Par ${names[i >> 3]} ${(i % 8) + 1}`, profile: par.guid, address: i * 7 })), ...rows(50, 16).map((row, i) => ({ row, name: `Spot ${i + 1}`, profile: spot.guid, address: 230 + i * 6 }))],
  }], positions: tourPositions.map((x) => ({ ...x, values: { [CLUB]: x.values[CLUB]! } })), cues: [] }
  const f = newAutoloop({ guid: CLUB, name: 'Festival' }, [...rows(10, 32), ...rows(50, 16), ...rows(200, 6)], map, [], 8)
  f.rowDefaults = Array.from({ length: 10 }, () => UNSET)
  f.main.intensity = [point(0, 100)]; f.main.sel = 0; f.main.colours = Array.from({ length: 8 }, (_, i) => colour(i * 4, i * 4 + 4, i % 7))
  return new Map([['SoundSwitchVenues.bin', venueFile(stage)], ...indexes([['Bank 1', [1]], ['Bank 2', []]], () => 'Opening', 8), ['SSAutoLoop1.ssfile', writeAutoloop(f)], ...buttonFiles([CLUB])])
}

/** Puts the files in a folder, which then is a project SoundSwitch's users would recognise. */
export function writeFiles(dir: string, files: Files): string {
  for (const [name, bytes] of files) { const to = join(dir, name); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes) }
  return dir
}
