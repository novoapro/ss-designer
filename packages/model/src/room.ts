import { z } from 'zod'
import { bodyOf, typeFor } from './body.ts'
import type { Fixture, AiContext } from './schema.ts'

/**
 * The room for the 3D view, in metres, and always as seen from the audience looking at the lights: x to the right from the middle,
 * y from the back wall towards the audience, z up from the floor.
 */
export const OBJECTS = ['booth', 'stage', 'truss', 't-stand', 'speaker', 'table', 'bar', 'screen', 'wall', 'pillar', 'crowd'] as const
export type ObjectKind = (typeof OBJECTS)[number]
/** What lights can be put on. */
export const carries = (o: { kind: ObjectKind }) => o.kind === 'truss' || o.kind === 't-stand'
const m = (min: number, max: number) => z.number().min(min).max(max), degrees = m(-180, 180)
export const Place = z.strictObject({
  x: m(-50, 50).describe('Metres right of the middle, seen from the audience; negative is left'), y: m(-20, 100).describe('Metres from the back wall towards the audience'), z: m(0, 30).describe('Metres from the floor to the middle of the light'),
  turn: degrees.optional().describe('Where it faces: 0 is the audience, 90 the right side seen from there. For a moving head use frontPan instead'), tilt: m(-90, 90).optional().describe('Degrees up; negative is down. Not for a moving head'),
}).describe('Where the light is in the 3D view. On a truss or T-stand that `holds` it, only turn and tilt count, and turn is from where that faces')
export type Place = z.infer<typeof Place>
export const Shift = z.strictObject({ along: m(-30, 30).optional().describe('To the right along the bar'), out: m(-5, 5).optional().describe('To the front of the bar'), up: m(-5, 5).optional() }).describe('In metres; below 0 is the other way')
export type Shift = z.infer<typeof Shift>
export const RoomObject = z.strictObject({ id: z.string().max(40), kind: z.enum(OBJECTS), name: z.string().max(64).optional(), x: m(-50, 50), y: m(-20, 100), z: m(0, 30).describe('Height of its underside'), width: m(0.05, 60), depth: m(0.05, 60), height: m(0.05, 30), turn: degrees.optional(),
  colour: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'must be a colour such as #8B5A2B').optional().describe('What it is painted, for the 3D view; the usual one of its kind when missing'),
  context: z.string().optional().describe('AI Context: what agents should keep in mind about it, such as who sits there'),
  holds: z.array(z.string()).max(100).optional().describe('Only a truss or T-stand: ids of the lights on it, left to right as the audience sees them when it is not turned. They are spread evenly and move with it'),
  shares: z.record(z.string(), z.string()).optional().describe('For a light in `holds` that has no spot of its own: the light it is right above or below. Give one of the two the mount "standing", which is on top of the bar, and the other "hanging"'),
  shifts: z.record(z.string(), Shift).optional().describe('By light, how far it is moved from its even spot. One that shares a spot goes along with the other') })
export type RoomObject = z.infer<typeof RoomObject>
export const Room = z.strictObject({ width: m(2, 60), depth: m(2, 80), height: m(2, 25), open: z.boolean().optional().describe('Outdoors: no walls and no ceiling'), context: z.string().optional().describe('AI Context: what agents should keep in mind about the room'), objects: z.array(RoomObject).max(200) })
export type Room = z.infer<typeof Room>

/** The size a new one has. */
export const OBJECT_SIZES: Record<ObjectKind, [width: number, depth: number, height: number, z: number]> = {
  booth: [1.8, 0.7, 1.05, 0], stage: [4, 2.5, 0.4, 0], truss: [4, 0.3, 0.3, 3], 't-stand': [1.6, 0.9, 2.5, 0], speaker: [0.45, 0.45, 1.6, 0], table: [0.9, 0.9, 0.75, 0], bar: [2.5, 0.6, 1.1, 0], screen: [2.4, 0.08, 1.4, 1.4], wall: [3, 0.12, 2.5, 0], pillar: [0.35, 0.35, 3, 0], crowd: [4, 3, 1.75, 0],
}
/** What each is painted, for the 3D view, until the user chooses. Dark, as things are in a room with a show. */
export const OBJECT_COLOURS: Record<ObjectKind, string> = { booth: '#23262D', stage: '#2C2723', truss: '#8D949C', 't-stand': '#3B3F46', speaker: '#17181B', table: '#57432F', bar: '#4A3626', screen: '#0C0D10', wall: '#6A6A6C', pillar: '#7A7A7C', crowd: '#3A3D46' }
export const newObject = (kind: ObjectKind, id: string, x = 0, y = 3): RoomObject => { const [width, depth, height, z] = OBJECT_SIZES[kind]; return { id, kind, x, y, z, width, depth, height } }

const round = (v: number) => Math.round(v * 100) / 100
type Placed = Pick<AiContext, 'rooms' | 'fixtures' | 'models'>
/** The room of a venue; until the user describes it, a small one with a booth, a truss with the heads and effects over it, and people. */
export function roomOf(context: Placed, venue: string, fixtures: Fixture[] = []): Room {
  const own = context.rooms?.[venue]
  if (own) return own
  const width = Math.min(30, 8 + Math.max(0, fixtures.length - 10) * 0.35), height = 4
  // Effects hang in the middle, between the heads. What the user placed stays there.
  const free = fixtures.filter((f) => !context.fixtures[f.id]?.place), on = (kind: string) => free.filter((f) => usualKind(f, context) === kind).map((f) => f.id), heads = on('truss'), half = Math.ceil(heads.length / 2), holds = [...heads.slice(0, half), ...on('effect'), ...heads.slice(half)]
  return { width, depth: 10, height, objects: [newObject('booth', 'booth', 0, 1.7), { ...newObject('truss', 'truss', 0, 1.1), width: round(width * 0.68), z: height - 0.5, holds }, { ...newObject('crowd', 'crowd', 0, 6), width: round(width * 0.6), depth: 4 }] }
}

function usualKind(f: Fixture, context: Pick<AiContext, 'fixtures'>) {
  const t = typeFor(f, context), mount = context.fixtures[f.id]?.mount
  return t === 'moving-head' || f.capabilities.position ? (mount === 'standing' ? 'floor' : 'truss') : t === 'derby' || t === 'laser' ? 'effect' : t === 'smoke' ? 'smoke' : 'stand'
}
/** Where a light goes until the user places it: heads and effects on the truss, washes on stands beside the booth, smoke on the floor. In the order of the venue, left to right. */
export function usualPlaces(fixtures: Fixture[], context: Pick<AiContext, 'fixtures'>, room: Room): Map<string, Required<Place>> {
  const out = new Map<string, Required<Place>>()
  for (const where of ['truss', 'effect', 'stand', 'floor', 'smoke'] as const) {
    const here = fixtures.filter((f) => usualKind(f, context) === where), reach = room.width * { truss: 0.26, effect: 0.14, stand: 0.41, floor: 0.3, smoke: 0.24 }[where]
    here.forEach((f, i) => {
      const x = here.length > 1 ? round(-reach + (2 * reach * i) / (here.length - 1)) : 0, high = room.height
      const [y, z, tilt] = { truss: [1.1, high - 0.8, 0], effect: [1.1, high - 0.7, -30], stand: [1, Math.min(2.2, high - 0.8), -12], floor: [1, 0.25, 0], smoke: [0.9, 0.15, 8] }[where] as [number, number, number]
      out.set(f.id, { x: where === 'stand' && here.length === 1 ? round(-reach) : x, y, z: round(z), turn: where === 'stand' ? Math.round((-x / room.width) * 60) : 0, tilt })
    })
  }
  return out
}
/** An angle from -180 to 180. */
export const evenTurn = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180
/** The truss or T-stand a light is on. */
export const holderOf = (room: Pick<Room, 'objects'>, light: string) => room.objects.find((o) => carries(o) && o.holds?.includes(light))
/** The spots along a truss or T-stand, left to right: one light each, or two, where the second is above or below the first. */
export function spotsOf(o: RoomObject): string[][] {
  const holds = [...new Set(o.holds ?? [])], guests = new Map<string, string>()
  for (const id of holds) { const host = o.shares?.[id]; if (host && host !== id && holds.includes(host) && !guests.has(host) && ![...guests.values()].includes(id) && ![...guests.values()].includes(host) && !guests.has(id)) guests.set(host, id) }
  const second = new Set(guests.values())
  return holds.filter((id) => !second.has(id)).map((id) => (guests.has(id) ? [id, guests.get(id)!] : [id]))
}
export function placesOf(fixtures: Fixture[], context: Pick<AiContext, 'fixtures' | 'models'>, room: Room): Map<string, Required<Place>> {
  const out = new Map([...usualPlaces(fixtures, context, room)].map(([id, p]) => [id, { ...p, ...context.fixtures[id]?.place }]))
  for (const o of room.objects) if (carries(o)) {
    const spots = spotsOf(o).map((x) => x.filter((id) => out.has(id) && holderOf(room, id) === o)).filter((x) => x.length), turn = o.turn ?? 0
    spots.forEach((spot, i) => spot.forEach((id) => {
      const f = fixtures.find((x) => x.id === id)!, n = context.fixtures[id], by = (k: keyof Shift) => (o.shifts?.[id]?.[k] ?? 0) + (id === spot[0] ? 0 : o.shifts?.[spot[0]!]?.[k] ?? 0), out1 = by('out'), a = (turn * Math.PI) / 180, along = Math.min(o.width / 2, Math.max(-o.width / 2, ((i + 0.5) / spots.length - 0.5) * o.width + by('along'))), tall = (bodyOf(f, context).height / 100) * (f.capabilities.position ? 0.6 : 0.5) + 0.03
      const [under, top] = o.kind === 'truss' ? [o.z, o.z + Math.max(o.height, o.depth)] : [o.z + o.height - 0.05, o.z + o.height]
      out.set(f.id, { x: round(o.x + along * Math.cos(a) + out1 * Math.sin(a)), y: round(o.y - along * Math.sin(a) + out1 * Math.cos(a)), z: round(Math.max(0, (n?.mount === 'standing' ? top + tall : under - tall) + by('up'))), turn: evenTurn(turn + (n?.place?.turn ?? 0)), tilt: n?.place?.tilt ?? out.get(f.id)!.tilt })
    }))
  }
  return out
}
/** The same truss or T-stand with these spots. One that gets too full becomes wider. */
function withSpots(o: RoomObject, spots: string[][], fixtures: Fixture[], context: Pick<AiContext, 'fixtures' | 'models'>, forget: string): RoomObject {
  const { shares: _s, shifts, ...rest } = o, holds = spots.flat(), shares = Object.fromEntries(spots.flatMap(([host, guest]) => (guest ? [[guest, host!]] : []))), kept = Object.fromEntries(Object.entries(shifts ?? {}).filter(([id]) => id !== forget && holds.includes(id)))
  const widest = Math.max(0, ...fixtures.filter((f) => holds.includes(f.id)).map((f) => bodyOf(f, context).width / 100))
  return { ...rest, holds, width: Math.min(60, Math.max(o.width, Math.ceil((widest + 0.08) * spots.length * 10) / 10)), ...(Object.keys(shares).length ? { shares } : {}), ...(Object.keys(kept).length ? { shifts: kept } : {}) }
}
const without = (spots: string[][], light: string) => spots.map((x) => x.filter((id) => id !== light)).filter((x) => x.length)
/** Puts a light on a truss or T-stand, at a spot counted from the left, or takes it off when there is none. On the same one, the light that shares its spot comes along. */
export function putLight(room: Room, light: string, to: string | undefined, fixtures: Fixture[], context: Pick<AiContext, 'fixtures' | 'models'>, index = Infinity): Room {
  return { ...room, objects: room.objects.map((o) => {
    if (o.id !== to) return o.holds?.includes(light) ? withSpots(o, without(spotsOf(o), light), fixtures, context, light) : o
    const spots = spotsOf(o), own = spots.find((x) => x[0] === light) ?? [light], rest = without(spots.filter((x) => x !== own), light)
    return withSpots(o, rest.toSpliced(Math.min(rest.length, Math.max(0, index)), 0, own), fixtures, context, light)
  }) }
}
/** Puts a light right above or below another one, on what that one is on. */
export function stackLight(room: Room, light: string, host: string, fixtures: Fixture[], context: Pick<AiContext, 'fixtures' | 'models'>): Room {
  const to = holderOf(room, host)
  if (!to || light === host) return room
  return { ...room, objects: room.objects.map((o) => (o.holds?.includes(light) || o === to ? withSpots(o, without(spotsOf(o), light).map((x) => (o === to && x.length === 1 && x[0] === host ? [host, light] : x)), fixtures, context, light) : o)) }
}
/** The truss or T-stand a light would be on at this place, if it is near enough. */
export function nearHolder(room: Room, at: { x: number; y: number; z: number }): { id: string; /** 0 at the left end, 1 at the right. */ along: number } | undefined {
  for (const o of room.objects) if (carries(o)) {
    const a = ((o.turn ?? 0) * Math.PI) / 180, dx = at.x - o.x, dy = at.y - o.y, along = dx * Math.cos(a) - dy * Math.sin(a), off = dx * Math.sin(a) + dy * Math.cos(a), bar = o.kind === 'truss' ? o.z : o.z + o.height
    if (Math.abs(off) < 0.4 && Math.abs(along) < o.width / 2 + 0.3 && Math.abs(at.z - bar) < 0.8) return { id: o.id, along: along / o.width + 0.5 }
  }
  return undefined
}
