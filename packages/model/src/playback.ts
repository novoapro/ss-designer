import { headSetup, motorSigns, restAim, type MotorAim } from './direction.ts'
import { mixExtra, said, seen, type Extra } from './extra.ts'
import { groupsOf } from './rig.ts'
import type { Autoloop, Fixture, Project, VenueInfo } from './schema.ts'

/** What the lights do at a moment in a loop. Used by the app's preview and by "ssd sheet". */
type Move = NonNullable<Autoloop['main']['movements']>[number]
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase()
}
export function levelAt(points: { beat: number; percent: number }[] | undefined, beat: number): number | undefined {
  if (!points?.length) return undefined
  const i = points.findLastIndex((p) => p.beat <= beat)
  if (i < 0) return points[0]!.percent
  const a = points[i]!, b = points[i + 1]
  return b && b.beat > a.beat ? a.percent + ((b.percent - a.percent) * (beat - a.beat)) / (b.beat - a.beat) : a.percent
}
interface Block { from: number; to: number; start: string; end: string; startExtra?: Extra | undefined; endExtra?: Extra | undefined }
function tintAt(blocks: Block[] | undefined, beat: number) {
  const c = blocks?.find((x) => x.from <= beat && x.to > beat)
  if (!c) return undefined
  const t = (beat - c.from) / (c.to - c.from)
  return { colour: mix(c.start, c.end, t), extra: mixExtra(c.startExtra, c.endExtra, t) }
}
/** With white, amber and UV in it. */
export const colourAt = (blocks: Block[] | undefined, beat: number) => { const c = tintAt(blocks, beat); return c && seen(c.colour, c.extra) }
export interface Light { /** As the eye gets it. */ colour: string | undefined; /** The same in words, with white, amber and UV apart. */ said: string | undefined; level: number; strobe: boolean; position: string | undefined; moving: boolean }

/** The tracks that decide what a light does, the strongest first: its own, then those of the groups it is in. The main track comes after them. */
export const tracksFor = (venue: Pick<VenueInfo, 'fixtures' | 'groups'>, loop: Autoloop, id: string) => [id, ...groupsOf(venue, id).map((g) => g.id)].flatMap((x) => loop.tracks.find((t) => t.fixture === x) ?? [])

type Placed = { beat: number; position: string }
/** Everywhere a loop uses a position: on the main track and on those of lights and groups. */
export const placesIn = (loop: Autoloop): Placed[] => [...(loop.main.positions ?? []), ...loop.tracks.flatMap((t) => t.positions?.points ?? [])]
/** Where a head is sent, in time order: its own positions inside their ranges, then those of its group, and the main ones everywhere else. */
export function placesFor(venue: Pick<VenueInfo, 'fixtures' | 'groups'>, loop: Autoloop, id: string): Placed[] {
  const sorted = (l: Placed[] | undefined) => [...(l ?? [])].sort((a, b) => a.beat - b.beat), main = sorted(loop.main.positions)
  const own = tracksFor(venue, loop, id).flatMap((t) => (t.positions ? [{ active: t.positions.active, points: sorted(t.positions.points) }] : []))
  if (!own.length) return main
  const last = (l: Placed[], beat: number) => l.findLast((p) => p.beat <= beat)?.position
  const at = (beat: number) => { for (const t of own) if (t.active.some((r) => r.from <= beat && r.to > beat)) { const p = last(t.points, beat); if (p) return p } return last(main, beat) }
  const beats = [...new Set([...main.map((p) => p.beat), ...own.flatMap((t) => [...t.points.map((p) => p.beat), ...t.active.flatMap((r) => [r.from, r.to])])])].filter((b) => b < loop.lengthBeats || main.some((p) => p.beat === b)).sort((a, b) => a - b)
  const out: Placed[] = []
  for (const beat of beats) { const position = at(beat); if (position && (out.at(-1)?.position !== position || main.some((p) => p.beat === beat))) out.push({ beat, position }) }
  return out
}

/** What a fixture should roughly be doing at a beat: its own track wins over its group, and that over the main track. */
export function lightAt(venue: Pick<VenueInfo, 'fixtures' | 'groups'>, loop: Autoloop, f: Fixture, beat: number): Light {
  const tracks = tracksFor(venue, loop, f.id), c = f.capabilities
  const own = tracks.map((t) => (t.intensity?.active.some((r) => r.from <= beat && r.to > beat) ? levelAt(t.intensity.points, beat) : undefined)).find((x) => x !== undefined)
  const tint = tracks.map((t) => tintAt(t.colour, beat)).find((x) => x !== undefined) ?? tintAt(loop.main.colour, beat), has = f.colourExtras?.map((x) => x.part) ?? []
  const extra = tint?.extra && Object.fromEntries(Object.entries(tint.extra).filter(([p]) => (has as string[]).includes(p))), base = tint && (c.colour === 'none' && has.length ? '#000000' : tint.colour)
  let colour = base && seen(base, extra), words = base && said(base, extra)
  if (tint && f.wheelColours?.length) {
    const want = rgb(tint.colour), far = (h: string) => { const x = rgb(h); return Math.hypot(x[0] - want[0], x[1] - want[1], x[2] - want[2]) }
    colour = f.wheelColours.reduce((a, b) => (far(b.colour) < far(a.colour) ? b : a)).colour
    words = said(colour, extra)
  }
  const at = (l?: { from: number; to: number }[]) => !!l?.some((r) => r.from <= beat && r.to > beat)
  return {
    colour, said: words, level: own ?? levelAt(loop.main.intensity, beat) ?? 100, strobe: c.strobe && (tracks.some((t) => at(t.strobe)) || at(loop.main.strobe)),
    position: c.position ? placesFor(venue, loop, f.id).findLast((p) => p.beat <= beat)?.position : undefined, moving: c.position && (tracks.some((t) => at(t.movements)) || at(loop.main.movements)),
  }
}

/** How fast a light strobes at a beat, in percent; 0 when it does not. Found on the same tracks as whether it does. */
export function strobeAt(venue: Pick<VenueInfo, 'fixtures' | 'groups'>, loop: Autoloop, f: Fixture, beat: number): number {
  if (!f.capabilities.strobe) return 0
  const b = [...tracksFor(venue, loop, f.id).map((t) => t.strobe), loop.main.strobe].map((l) => l?.find((r) => r.from <= beat && r.to > beat)).find(Boolean)
  return b ? b.start + ((b.end - b.start) * (beat - b.from)) / (b.to - b.from) : 0
}

const PATHS: Record<Move['shape'], (a: number) => [number, number]> = {
  circle: (a) => [Math.cos(a), Math.sin(a)], 'scan-horizontal': (a) => [Math.sin(a), 0], 'scan-vertical': (a) => [0, Math.sin(a)], 'oval-horizontal': (a) => [Math.cos(a), Math.sin(a) / 2], 'oval-vertical': (a) => [Math.cos(a) / 2, Math.sin(a)],
  'figure-8-horizontal': (a) => [Math.sin(a), Math.sin(2 * a) / 2], 'figure-8-vertical': (a) => [Math.sin(2 * a) / 2, Math.sin(a)], square: (a) => [clamp(1.4 * Math.cos(a), -1, 1), clamp(1.4 * Math.sin(a), -1, 1)],
  'triple-8-horizontal': (a) => [Math.sin(a), Math.sin(3 * a) / 2], 'triple-8-vertical': (a) => [Math.sin(3 * a) / 2, Math.sin(a)],
}
/**
 * Motor values of a head at `beat`: it glides to each position within a beat and draws its movement shape around it.
 * The loop repeats, so before the first position it is still at the last one. How wide SoundSwitch draws a shape is an estimate.
 */
export function headAt(project: Project, loop: Autoloop, fixture: string, beat: number): MotorAim | undefined {
  const setup = headSetup(project.venue, project.context, fixture), signs = motorSigns(setup, project.venue, fixture)
  const at = (id?: string): MotorAim | undefined => project.venue.positions.find((p) => p.id === id)?.aim.find((q) => q.fixture === fixture)
  const list = placesFor(project.venue, loop, fixture), i = list.findLastIndex((p) => p.beat <= beat)
  const now = at((list[i] ?? list.at(-1))?.position), before = at(list.at(i - 1)?.position) ?? now
  const t = i >= 0 ? Math.min(1, beat - list[i]!.beat) : 1, on = (l?: Move[]) => l?.find((m) => m.from <= beat && m.to > beat)
  const m = tracksFor(project.venue, loop, fixture).map((t) => on(t.movements as Move[] | undefined)).find(Boolean) ?? on(loop.main.movements as Move[] | undefined)
  if (!now && !m) return undefined
  const to = now ?? restAim(setup), from = before ?? to
  let pan = from.pan + (to.pan - from.pan) * t, tilt = from.tilt + (to.tilt - from.tilt) * t
  if (m) {
    const d = beat - m.from, part = d / (m.to - m.from), degrees = ((m.size.start + (m.size.end - m.size.start) * part) / 100) * 40
    const turns = d * (0.04 + ((m.speed.start + ((m.speed.end - m.speed.start) * part) / 2) / 100) * 0.4), [dx, dy] = PATHS[m.shape](turns * 2 * Math.PI * (m.reverse ? -1 : 1))
    pan += (dx * degrees * 100 * signs.pan) / setup.panRange; tilt += (dy * degrees * 100 * signs.tilt) / setup.tiltRange
  }
  return { pan: clamp(pan, 0, 100), tilt: clamp(tilt, 0, 100) }
}
export function smokeAt(project: Project, loop: Autoloop, fixture: string, beat: number): boolean {
  for (const c of [...(loop.main.cues ?? [])].reverse()) if (c.beat <= beat) {
    const s = project.venue.attributeCues.find((x) => x.id === c.cue)?.settings.find((q) => q.fixture === fixture && /smoke|shoot|fog|haze/i.test(q.attribute))
    if (s) return s.value > 0
  }
  return false
}

