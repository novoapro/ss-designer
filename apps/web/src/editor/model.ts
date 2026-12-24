import { colourAt, levelAt, mix } from '../../../../packages/model/src/playback.ts'
import type { Autoloop, Fixture, Project } from '../api'

export const LENGTHS = [8, 16, 32, 64, 128]
export const SHAPES = ['circle', 'scan-horizontal', 'scan-vertical', 'oval-horizontal', 'oval-vertical', 'figure-8-horizontal', 'figure-8-vertical', 'square', 'triple-8-horizontal', 'triple-8-vertical'] as const
export type Shape = (typeof SHAPES)[number]
export type Kind = 'intensity' | 'active' | 'colour' | 'strobe' | 'positions' | 'movements' | 'cues'

/** One event on the timeline. Which fields are used depends on the kind; the server validates on save. */
export interface Ev {
  beat?: number; from?: number; to?: number; percent?: number; start?: string | number; end?: string | number
  position?: string; cue?: string; shape?: Shape; reverse?: boolean; speed?: { start: number; end: number }; size?: { start: number; end: number }
}
/** `id` stays the same while an event is dragged past others, unlike its place in the list. */
export interface Item { id: number; owner: string; kind: Kind; ev: Ev }

export const isBlock = (k: Kind) => k === 'active' || k === 'colour' || k === 'strobe' || k === 'movements'
export const startOf = (e: Ev) => e.beat ?? e.from ?? 0
export const endOf = (e: Ev) => e.to ?? e.beat ?? 0
export const TITLES: Record<Kind, string> = { intensity: 'Intensity', active: 'Override', colour: 'Colour', strobe: 'Strobe', positions: 'Positions', movements: 'Movement', cues: 'Attribute cues' }

let nextId = 1
export const newItem = (owner: string, kind: Kind, ev: Ev): Item => ({ id: nextId++, owner, kind, ev })

export function toItems(loop: Autoloop): Item[] {
  const out: Item[] = []
  const add = (owner: string, kind: Kind, list?: Ev[]) => { for (const ev of list ?? []) out.push(newItem(owner, kind, ev)) }
  for (const k of ['intensity', 'colour', 'strobe', 'positions', 'movements', 'cues'] as const) add('main', k, loop.main[k] as Ev[] | undefined)
  for (const t of loop.tracks) {
    add(t.fixture, 'active', t.intensity?.active); add(t.fixture, 'intensity', t.intensity?.points)
    add(t.fixture, 'colour', t.colour); add(t.fixture, 'movements', t.movements as Ev[] | undefined)
  }
  return out
}

/** Events in time order. Events on the same beat keep their order, which matters for intensity jumps. */
export const laneItems = (items: Item[], owner: string, kind: Kind) =>
  items.filter((i) => i.owner === owner && i.kind === kind).sort((a, b) => startOf(a.ev) - startOf(b.ev))

export function toLoop(base: Autoloop, items: Item[]): Autoloop {
  const list = (owner: string, kind: Kind) => laneItems(items, owner, kind).map((i) => i.ev)
  const main: Record<string, Ev[]> = {}
  for (const k of ['intensity', 'colour', 'strobe', 'positions', 'movements', 'cues'] as const) { const l = list('main', k); if (l.length) main[k] = l }
  const owners = [...new Set(items.map((i) => i.owner))].filter((o) => o !== 'main')
  const tracks = owners.map((fixture) => {
    const active = list(fixture, 'active'), points = list(fixture, 'intensity'), colour = list(fixture, 'colour'), movements = list(fixture, 'movements')
    return { fixture, ...(active.length || points.length ? { intensity: { active, points } } : {}), ...(colour.length ? { colour } : {}), ...(movements.length ? { movements } : {}) }
  })
  return { ...base, main, tracks } as Autoloop
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const tidy = (b: number) => Math.round(b * 600) / 600

/** Blocks in a lane may not overlap: the space an event can use without touching unselected neighbours. */
function room(items: Item[], item: Item, moving: Set<number>, length: number): [number, number] {
  const s = startOf(item.ev), e = endOf(item.ev)
  let lo = Math.min(0, s), hi = Math.max(length, e)
  if (isBlock(item.kind)) for (const o of items) {
    if (o.id === item.id || moving.has(o.id) || o.owner !== item.owner || o.kind !== item.kind) continue
    if (endOf(o.ev) <= s) lo = Math.max(lo, endOf(o.ev))
    else if (startOf(o.ev) >= e) hi = Math.min(hi, startOf(o.ev))
  }
  return [lo, hi]
}

export function moveItems(items: Item[], ids: Set<number>, length: number, beats: number, percent = 0): Item[] {
  const chosen = items.filter((i) => ids.has(i.id))
  let lo = -Infinity, hi = Infinity
  for (const i of chosen) { const [a, b] = room(items, i, ids, length); lo = Math.max(lo, a - startOf(i.ev)); hi = Math.min(hi, b - endOf(i.ev)) }
  const d = clamp(beats, lo, hi)
  return items.map((i) => {
    if (!ids.has(i.id)) return i
    const ev = i.ev.beat !== undefined ? { ...i.ev, beat: tidy(i.ev.beat + d) } : { ...i.ev, from: tidy(i.ev.from! + d), to: tidy(i.ev.to! + d) }
    if (i.kind === 'intensity') ev.percent = clamp(Math.round((i.ev.percent! + percent) * 100) / 100, 0, 100)
    return { ...i, ev }
  })
}

export function resizeItem(items: Item[], id: number, length: number, edge: 'from' | 'to', beat: number, least: number): Item[] {
  return items.map((i) => {
    if (i.id !== id) return i
    const [lo, hi] = room(items, i, new Set(), length)
    const v = edge === 'from' ? clamp(beat, lo, i.ev.to! - least) : clamp(beat, i.ev.from! + least, hi)
    return { ...i, ev: { ...i.ev, [edge]: tidy(v) } }
  })
}

const DEFAULTS: Record<Kind, Ev> = {
  intensity: { percent: 100 }, active: {}, colour: { start: '#FFFFFF', end: '#FFFFFF' }, strobe: { start: 50, end: 50 }, positions: {}, cues: {},
  movements: { shape: 'circle', speed: { start: 50, end: 50 }, size: { start: 50, end: 50 } },
}

/** Adds an event at a beat, fitting a block into the free space there. Returns undefined when there is none. */
export function addItem(items: Item[], length: number, owner: string, kind: Kind, beat: number, ev: Ev = {}): { items: Item[]; item: Item } | undefined {
  const at = tidy(clamp(beat, 0, length))
  if (!isBlock(kind)) {
    const item = newItem(owner, kind, { ...DEFAULTS[kind], ...ev, beat: at })
    const out = [...items, item]
    // A fixture's own intensity only counts inside an override range, so give the first point one.
    if (kind === 'intensity' && owner !== 'main' && !items.some((i) => i.owner === owner && i.kind === 'active')) out.push(newItem(owner, 'active', { from: 0, to: length }))
    return { items: out, item }
  }
  const lane = laneItems(items, owner, kind)
  const inside = lane.find((i) => i.ev.from! <= at && i.ev.to! > at)
  if (inside) {
    if (!Object.keys(ev).length) return undefined
    const item = { ...inside, ev: { ...inside.ev, ...ev } }
    return { items: items.map((i) => (i === inside ? item : i)), item }
  }
  const next = lane.find((i) => i.ev.from! >= at), to = Math.min(at + 4, next?.ev.from ?? length, length)
  if (to - at < 0.05) return undefined
  const item = newItem(owner, kind, { ...DEFAULTS[kind], ...ev, from: at, to })
  return { items: [...items, item], item }
}

/** A block cut at `beat`, keeping the colour or level it had there. */
function cut(ev: Ev, beat: number): Ev {
  const t = (beat - ev.from!) / (ev.to! - ev.from!), at = (p: { start: number; end: number }) => ({ ...p, end: Math.round((p.start + (p.end - p.start) * t) * 100) / 100 })
  return {
    ...ev, to: beat,
    ...(typeof ev.start === 'string' ? { end: mix(ev.start, String(ev.end), t) } : typeof ev.start === 'number' ? { end: at({ start: ev.start, end: Number(ev.end) }).end } : {}),
    ...(ev.speed ? { speed: at(ev.speed) } : {}), ...(ev.size ? { size: at(ev.size) } : {}),
  }
}
/** Everything that happens before `beat`; ramps and fades that cross it end on the value they had there. */
function upTo(items: Item[], beat: number): Item[] {
  const out = items.flatMap((i) => (isBlock(i.kind) ? (i.ev.from! >= beat ? [] : [i.ev.to! > beat ? { ...i, ev: cut(i.ev, beat) } : i]) : i.ev.beat! < beat || (i.kind === 'intensity' && i.ev.beat === beat) ? [i] : []))
  for (const owner of new Set(items.map((i) => i.owner))) {
    const points = laneItems(items, owner, 'intensity')
    if (points.some((p) => p.ev.beat! > beat) && points.some((p) => p.ev.beat! < beat) && !points.some((p) => p.ev.beat === beat))
      out.push(newItem(owner, 'intensity', { beat, percent: Math.round(levelAt(points.map((p) => ({ beat: p.ev.beat!, percent: p.ev.percent! })), beat)! * 100) / 100 }))
  }
  return out
}
/** Changes the length: shorter cuts the end off; longer either repeats what is there or leaves the rest empty. */
export function changeLength(items: Item[], from: number, to: number, repeat: boolean): Item[] {
  if (to < from) return upTo(items, to)
  if (!repeat) return items
  const part = upTo(items, from), out: Item[] = []
  // A level holds before the first point and after the last. Points at both ends keep it so, instead of a ramp into the next round.
  for (const owner of new Set(part.map((i) => i.owner))) {
    const points = laneItems(part, owner, 'intensity').map((p) => ({ beat: p.ev.beat!, percent: p.ev.percent! }))
    if (!points.length) continue
    if (!points.some((p) => p.beat === 0)) part.unshift(newItem(owner, 'intensity', { beat: 0, percent: Math.round(levelAt(points, 0)! * 100) / 100 }))
    if (points.at(-1)!.beat < from) part.push(newItem(owner, 'intensity', { beat: from, percent: points.at(-1)!.percent }))
  }
  out.push(...part)
  for (let shift = from; shift < to; shift += from) for (const i of part) {
    const e = i.ev
    if (i.kind === 'intensity' && e.beat! < 0) continue // would bend the ramp that ends the previous round
    out.push(newItem(i.owner, i.kind, e.beat !== undefined ? { ...e, beat: tidy(e.beat + shift) } : { ...e, from: tidy(Math.max(0, e.from!) + shift), to: tidy(e.to! + shift) }))
  }
  return out
}

export function label(project: Project, i: Pick<Item, 'kind' | 'ev'>): string {
  const e = i.ev
  switch (i.kind) {
    case 'positions': return project.venue.positions.find((p) => p.id === e.position)?.name ?? 'Unknown position'
    case 'cues': return project.venue.attributeCues.find((c) => c.id === e.cue)?.name ?? 'Unknown cue'
    case 'movements': return shapeName(e.shape!)
    case 'strobe': return e.start === e.end ? `${e.start}%` : `${e.start} to ${e.end}%`
    case 'intensity': return `${e.percent}%`
    case 'active': return 'Own intensity'
    case 'colour': return e.start === e.end ? String(e.start) : `${e.start} to ${e.end}`
  }
}
export const shapeName = (s: string) => { const t = s.replaceAll('-', ' '); return t[0]!.toUpperCase() + t.slice(1) }
/** "Bar 3.2" = second beat of bar three, the way musicians count. */
export const barBeat = (b: number) => { const v = Math.max(0, b), beat = Math.floor(v % 4), part = Math.round((v % 1) * 100); return `${Math.floor(v / 4) + 1}.${beat + 1}${part && part < 100 ? `.${String(part).padStart(2, '0')}` : ''}` }

// ---------------------------------------------------------------- preview

/** Colour and brightness of the main track in equal steps, for loop thumbnails. */
export const strip = (loop: Autoloop, steps = 32): { colour: string; level: number }[] => Array.from({ length: steps }, (_, i) => {
  const b = ((i + 0.25) / steps) * loop.lengthBeats
  return { colour: colourAt(loop.main.colour, b) ?? loop.tracks.map((t) => colourAt(t.colour, b)).find(Boolean) ?? '#5A626C', level: levelAt(loop.main.intensity, b) ?? 100 }
})
