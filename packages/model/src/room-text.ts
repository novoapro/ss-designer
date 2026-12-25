import { aimAt, headSetup, poseOf, type HeadSetup, type MotorAim } from './direction.ts'
import { memoryOf, roomContext } from './context.ts'
import { typeFor } from './body.ts'
import { venueOf } from './rig.ts'
import { carries, placesOf, spotsOf, type Room, type RoomObject } from './room.ts'
import type { Project } from './schema.ts'

/** The room the user modelled, in words and numbers, so that agents can aim at what is there. Coordinates are those of `room.ts`. */
export interface Point { x: number; y: number; z: number }
const RAD = Math.PI / 180, n1 = (v: number) => String(Math.round(v * 10) / 10 || 0), at = (p: Point) => `${n1(p.x)},${n1(p.y)},${n1(p.z)}`
/** Its name, unless the id says as much. */
const called = (o: RoomObject) => (o.name && o.name !== o.id ? `${o.id} (${o.name}, ${o.kind})` : o.id.startsWith(o.kind) ? o.id : `${o.id} (${o.kind})`)
/** From a place along the front of a thing (`across`, to its right as the audience sees it when it is not turned) and towards its front (`out`). */
const onto = (o: RoomObject, across: number, out: number, z: number): Point => { const a = (o.turn ?? 0) * RAD; return { x: o.x + across * Math.cos(a) + out * Math.sin(a), y: o.y - across * Math.sin(a) + out * Math.cos(a), z } }

export const SIDES = ['left', 'right', 'front', 'back', 'top'] as const
/** Where to aim for a thing, or for a part of it, with left and right as the audience sees them. For people that is the chest, and never a face. */
export function targetPoint(o: RoomObject, part?: (typeof SIDES)[number]): Point {
  const a = (o.turn ?? 0) * RAD, middle = o.z + o.height * (o.kind === 'crowd' ? 0.65 : 0.5)
  if (!part) return { x: o.x, y: o.y, z: middle }
  if (part === 'top') return { x: o.x, y: o.y, z: o.z + o.height }
  // The side as seen from the room, whichever way the thing is turned.
  const w = { left: [-1, 0], right: [1, 0], front: [0, 1], back: [0, -1] }[part] as [number, number], across = w[0] * Math.cos(a) - w[1] * Math.sin(a), out = w[0] * Math.sin(a) + w[1] * Math.cos(a), most = Math.max(Math.abs(across), Math.abs(out))
  return onto(o, (across / most) * o.width * 0.35, (out / most) * o.depth * 0.35, middle)
}
/** The point a target names: "crowd", "crowd:left" or "1.5,4,0" (right of the middle, from the back wall, height). */
export function findTarget(room: Room, asked: string): Point {
  const nums = /^(-?[\d.]+),(-?[\d.]+)(?:,(-?[\d.]+))?$/.exec(asked)
  if (nums) { const p = { x: Number(nums[1]), y: Number(nums[2]), z: Number(nums[3] ?? 0) }; if (Object.values(p).every(Number.isFinite)) return p }
  const cut = asked.lastIndexOf(':'), part = SIDES.find((x) => x === asked.slice(cut + 1)), who = cut > 0 && part ? asked.slice(0, cut) : asked
  const byId = room.objects.filter((o) => o.id === who), hits = byId.length ? byId : room.objects.filter((o) => o.name?.toLowerCase() === who.toLowerCase())
  if (hits.length === 1) return targetPoint(hits[0]!, part)
  throw new Error(`${hits.length ? `Several things are called "${who}"` : `There is no "${who}" in the room`}. Use one of ${room.objects.map((o) => `${o.id}${o.name ? ` (${o.name})` : ''}`).join(', ') || 'nothing: the room is empty'}, with :left, :right, :front, :back or :top after it for a part, or a point such as 1.5,4,0.`)
}
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
/** Which way it is from one point to another, as `aimAt` takes it: degrees to the right, and up. */
export function wayTo(from: Point, to: Point): { turn: number; height: number } {
  const d = distance(from, to)
  if (d < 0.05) return { turn: 0, height: 0 }
  const flat = Math.hypot(to.x - from.x, to.y - from.y)
  return { turn: flat < 0.01 ? 0 : Math.atan2(to.x - from.x, to.y - from.y) / RAD, height: Math.asin((to.z - from.z) / d) / RAD }
}

/** How far a beam goes until it enters a thing, taken as a box. Trusses and stands let light through. */
function enters(o: RoomObject, from: Point, d: Point): number | undefined {
  const a = (o.turn ?? 0) * RAD, dx = from.x - o.x, dy = from.y - o.y
  const start = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a), from.z - o.z - o.height / 2], way = [d.x * Math.cos(a) - d.y * Math.sin(a), d.x * Math.sin(a) + d.y * Math.cos(a), d.z], half = [o.width / 2, o.depth / 2, o.height / 2]
  let near = 0.02, far = Infinity
  for (let i = 0; i < 3; i++) {
    if (Math.abs(way[i]!) < 1e-9) { if (Math.abs(start[i]!) > half[i]!) return undefined; continue }
    const p = (-half[i]! - start[i]!) / way[i]!, q = (half[i]! - start[i]!) / way[i]!
    near = Math.max(near, Math.min(p, q)); far = Math.min(far, Math.max(p, q))
  }
  // A light that stands inside a box, such as on the edge of a stage, is not stopped by it.
  return near < far && near > 0.02 ? near : undefined
}
/** What a beam meets first, and where. Outdoors it may meet nothing. */
export function landing(room: Room, from: Point, d: Point): { on: string; id?: string; point: Point } | undefined {
  const hits: { on: string; id?: string; far: number }[] = room.objects.flatMap((o) => { const far = carries(o) ? undefined : enters(o, from, d); return far === undefined ? [] : [{ on: o.name || o.id, id: o.id, far }] })
  const plane = (on: string, gap: number, speed: number) => { const far = gap / speed; if (speed !== 0 && far > 0.02) hits.push({ on, far }) }
  if (d.z < 0) plane('the floor', -from.z, d.z)
  if (!room.open) {
    if (d.z > 0) plane('the ceiling', room.height - from.z, d.z)
    if (d.y) plane(d.y < 0 ? 'the back wall' : 'the wall behind the audience', (d.y < 0 ? 0 : room.depth) - from.y, d.y)
    if (d.x) plane(d.x < 0 ? 'the left wall' : 'the right wall', (d.x < 0 ? -room.width / 2 : room.width / 2) - from.x, d.x)
  }
  const first = hits.sort((a, b) => a.far - b.far)[0]
  return first && { on: first.on, ...(first.id ? { id: first.id } : {}), point: { x: from.x + d.x * first.far, y: from.y + d.y * first.far, z: from.z + d.z * first.far } }
}

/** The room of the venue a light is in, once the user has modelled it, with where every light is. */
export function modelled(p: Project, venue: string) {
  const room = p.context.rooms?.[venue]
  return room && { room, places: placesOf(p.venue.fixtures.filter((f) => venueOf(p.venue, f).id === venue), p.context, room) }
}
/** The motors for a head to point at a target, with what is in the way. */
export function aimInRoom(setup: HeadSetup, room: Room, from: Point, to: Point): { aim: MotorAim; blocked?: string } | undefined {
  const way = wayTo(from, to), aim = aimAt(setup, way.turn, way.height)
  if (!aim) return undefined
  const far = distance(from, to), hit = landing(room, from, { x: (to.x - from.x) / far, y: (to.y - from.y) / far, z: (to.z - from.z) / far })
  const inside = hit?.id ? room.objects.find((o) => o.id === hit.id)! : undefined
  // The thing itself is met before its middle.
  const itself = inside && Math.abs(to.z - inside.z - inside.height / 2) <= inside.height / 2 + 0.01 && Math.hypot(to.x - inside.x, to.y - inside.y) <= Math.hypot(inside.width, inside.depth) / 2
  return { aim, ...(hit && !itself && distance(from, hit.point) < far - 0.1 ? { blocked: hit.on } : {}) }
}
/** Where a head's beam ends in the modelled room, such as "crowd" or "the floor at 1.2,4". */
export function landsOn(p: Project, light: string, aim: MotorAim, rooms = new Map<string, ReturnType<typeof modelled>>()): string | undefined {
  const f = p.venue.fixtures.find((x) => x.id === light), venue = f && venueOf(p.venue, f).id
  if (!venue) return undefined
  if (!rooms.has(venue)) rooms.set(venue, modelled(p, venue))
  const m = rooms.get(venue), from = m?.places.get(light), hit = m && from && landing(m.room, from, poseOf(headSetup(p.venue, p.context, light), aim))
  return hit ? (hit.id ? hit.on : `${hit.on} at ${at(hit.point)}`) : m ? 'the open air' : undefined
}

/** Where in the room, as the audience sees it, such as "back left". Outside the walls there is no such place. */
function area(room: Room, p: { x: number; y: number }): string {
  const deep = p.y < 0 ? 'behind the back wall' : p.y < room.depth / 3 ? 'back' : p.y <= (room.depth * 2) / 3 ? 'middle' : p.y <= room.depth ? 'front' : 'beyond the room', side = p.x < -room.width / 6 ? 'left' : p.x > room.width / 6 ? 'right' : 'centre'
  return `${deep} ${side}`
}
/** Where one is from another, middle to middle: "1 in front of, 0.7 left of". */
function relation(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const dx = from.x - to.x, dy = from.y - to.y
  return [Math.abs(dy) >= 0.1 && `${n1(Math.abs(dy))} ${dy > 0 ? 'in front of' : 'behind'}`, Math.abs(dx) >= 0.1 && `${n1(Math.abs(dx))} ${dx > 0 ? 'right of' : 'left of'}`].filter(Boolean).join(', ') || 'in line with'
}

/** What an agent needs to know about where things are in a venue: the lights by what they are on, everything else, and how it all relates. */
export function roomText(p: Project, venue: string): string[] {
  const m = modelled(p, venue)
  if (!m) return ['  Not modelled yet. The user can build it in the app: Live show, Arrange the room.']
  const { room, places } = m, lights = p.venue.fixtures.filter((f) => places.has(f.id)), id = roomContext(venue), memory = memoryOf(p, id), context = memory ?? room.context?.trim(), out: string[] = []
  const nameOf = (id: string) => { const label = p.context.fixtures[id]?.label; return `${label ? `${label}, ` : ''}${typeFor(lights.find((l) => l.id === id)!, p.context).replace('-', ' ')}` }, extra = (o: RoomObject) => (!memory && o.context ? `  - ${o.context.replaceAll('\n', '; ')}` : ''), turned = (o: RoomObject) => (o.turn ? `, turned ${o.turn}°` : '')
  out.push(`  ${n1(room.width)} wide, ${n1(room.depth)} deep, ${room.open ? 'outdoors' : `${n1(room.height)} high`}`)
  if (context) out.push(`  AI Context${memory ? ' (memory)' : ''}:`, ...context.split('\n').map((l) => `    ${l}`))

  out.push('', '  LIGHTS')
  const held = new Set<string>()
  for (const o of room.objects.filter(carries)) {
    // By where they really are: lights moved by hand can end up right above each other, or in another order.
    const a = (o.turn ?? 0) * RAD, across = Math.abs(Math.cos(a)) > 0.3, way = across ? Math.sign(Math.cos(a)) : 1, along = (l: string) => { const q = places.get(l)!; return way * ((q.x - o.x) * Math.cos(a) - (q.y - o.y) * Math.sin(a)) }
    const spots: string[][] = []
    for (const l of spotsOf(o).flat().filter((x) => places.has(x) && !held.has(x)).sort((x, y) => along(x) - along(y))) { held.add(l); const last = spots.at(-1); if (last && along(l) - along(last[0]!) < 0.15) last.push(l); else spots.push([l]) }
    out.push(`    On ${called(o)}, ${area(room, o)}, at ${n1(o.x)},${n1(o.y)}${turned(o)}${spots.length ? `, ${across ? 'left to right' : Math.sin(a) > 0 ? 'front to back' : 'back to front'}:` : ', empty'}`)
    spots.forEach((spot, i) => spot.sort((x, y) => places.get(y)!.z - places.get(x)!.z).forEach((l, k) => out.push(`      ${k ? '  ' : `${i + 1}.`} ${l}  ${nameOf(l)}  at ${at(places.get(l)!)}  ${p.context.fixtures[l]?.mount === 'standing' ? 'on top' : 'under the bar'}${k ? `, below ${spot[k - 1]}` : ''}`)))
  }
  const own = lights.filter((f) => !held.has(f.id)).sort((a, b) => places.get(a.id)!.x - places.get(b.id)!.x)
  if (own.length) out.push('    On their own, left to right:', ...own.map((f) => { const q = places.get(f.id)!; return `      ${f.id}  ${nameOf(f.id)}  at ${at(q)}  ${area(room, q)}${p.context.fixtures[f.id]?.place ? '' : ' (assumed)'}` }))

  const solid = room.objects.filter((o) => !carries(o))
  if (room.objects.length) out.push('', '  THINGS', ...room.objects.map((o) => `    ${called(o)}  at ${n1(o.x)},${n1(o.y)}  ${area(room, o)}  ${n1(o.width)} wide, ${n1(o.depth)} deep, ${o.z >= 0.05 ? `from ${n1(o.z)} ` : ''}up to ${n1(o.z + o.height)}${turned(o)}${extra(o)}`))

  // A light on a stand is where the stand is. In a full room, only what is nearest counts.
  const units = [...room.objects.map((o) => ({ id: o.id, x: o.x, y: o.y })), ...own.map((f) => ({ id: f.id, ...places.get(f.id)! }))], flat = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
  const pairs = units.slice(1).map((u, i) => `    ${u.id}: ${units.slice(0, i + 1).sort((a, b) => flat(u, a) - flat(u, b)).slice(0, 4).map((o) => `${relation(u, o)} ${o.id}`).join('; ')}`)
  if (pairs.length) out.push('', '  RELATIVE TO EACH OTHER (middle to middle)', ...pairs)

  const heads = lights.filter((f) => f.capabilities.position)
  if (heads.length && solid.length) out.push('', '  FROM EACH MOVING HEAD (turn/height, distance)', ...heads.map((f) => {
    const from = places.get(f.id)!, setup = headSetup(p.venue, p.context, f.id)
    return `    ${f.id}: ${solid.slice(0, 16).map((o) => { const to = targetPoint(o), way = wayTo(from, to), got = aimInRoom(setup, room, from, to); return `${o.id} ${Math.round(way.turn)}/${Math.round(way.height)} ${n1(distance(from, to))}m${!got ? ' (out of reach)' : got.blocked ? ` (behind ${got.blocked})` : ''}` }).join(', ')}`
  }))
  return out
}
