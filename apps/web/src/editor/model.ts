import { mixExtra, said, tidyExtra, type Extra } from '../../../../packages/model/src/extra.ts'
import { colourAt, levelAt, mix } from '../../../../packages/model/src/playback.ts'
import { takesColour, type Target } from '../../../../packages/model/src/rig.ts'
import type { Autoloop, Fixture, Project } from '../api'

export const LENGTHS = [8, 16, 32, 64, 128]
export const SHAPES = ['circle', 'scan-horizontal', 'scan-vertical', 'oval-horizontal', 'oval-vertical', 'figure-8-horizontal', 'figure-8-vertical', 'square', 'triple-8-horizontal', 'triple-8-vertical'] as const
export type Shape = (typeof SHAPES)[number]
/** `active` and `placed` are the ranges in which a light follows its own intensity and its own positions. */
export type Kind = 'intensity' | 'active' | 'placed' | 'colour' | 'strobe' | 'positions' | 'movements' | 'cues'

/** One event on the timeline. Which fields are used depends on the kind; the server validates on save. */
export interface Ev {
  beat?: number; from?: number; to?: number; percent?: number; start?: string | number; end?: string | number; startExtra?: Extra | undefined; endExtra?: Extra | undefined
  position?: string; cue?: string; shape?: Shape; reverse?: boolean; speed?: { start: number; end: number }; size?: { start: number; end: number }
}
/** `id` stays the same while an event is dragged past others, unlike its place in the list. */
export interface Item { id: number; owner: string; kind: Kind; ev: Ev }

export const isBlock = (k: Kind) => k === 'active' || k === 'placed' || k === 'colour' || k === 'strobe' || k === 'movements'
export const startOf = (e: Ev) => e.beat ?? e.from ?? 0
export const endOf = (e: Ev) => e.to ?? e.beat ?? 0
export const TITLES: Record<Kind, string> = { intensity: 'Intensity', active: 'Override', placed: 'Position override', colour: 'Colour', strobe: 'Strobe', positions: 'Positions', movements: 'Movement', cues: 'Attribute cues' }

let nextId = 1
export const newItem = (owner: string, kind: Kind, ev: Ev): Item => ({ id: nextId++, owner, kind, ev })

/** The position or cue an event uses. */
export const usedBy = (i: Item) => (i.kind === 'positions' ? i.ev.position : i.kind === 'cues' ? i.ev.cue : undefined)
/** Both ends of a colour block in words, with white, amber and UV. */
export const ends = (e: Ev) => [said(String(e.start), e.startExtra), said(String(e.end), e.endExtra)]
/** An event with other values. A new colour comes with its own white, amber and UV, or none. */
export function changed(ev: Ev, by: Ev): Ev {
  const out = { ...ev, ...by }
  if (typeof by.start === 'string') { const x = tidyExtra(by.startExtra); if (x) out.startExtra = x; else delete out.startExtra }
  if (typeof by.end === 'string') { const x = tidyExtra(by.endExtra); if (x) out.endExtra = x; else delete out.endExtra }
  return out
}
/** The block with one colour swapped for another, at the ends that have it. The other end of a fade stays. */
export const swapped = (ev: Ev, from: Ev, to: Ev): Ev => {
  const [a, b] = ends(ev), old = ends(from)[0]
  return changed(ev, { ...(a === old ? { start: to.start!, startExtra: to.startExtra } : {}), ...(b === old ? { end: to.end!, endExtra: to.endExtra } : {}) })
}
/** Something from the library, to find in the loop. */
export interface Mark { kind: Kind; ev: Ev }
/** Whether an event is, or for a colour starts or ends on, this thing from the library. */
export const isMark = (i: Item, { kind, ev }: Mark) => i.kind === kind && (kind === 'colour' ? ends(i.ev).includes(ends(ev)[0]!) : kind === 'movements' ? i.ev.shape === ev.shape : usedBy(i) !== undefined && usedBy(i) === usedBy({ ...i, ev }))
/** The positions and cues that do something in this venue, but only to lights that are hidden. One that sets nothing here is not about hidden lights, so it stays. */
export function onlyFor(project: Project, hidden: ReadonlySet<string>): Set<string> {
  const lights = new Set(project.venue.fixtures.map((f) => f.id)), away = (list: { fixture: string }[]) => { const here = list.filter((x) => lights.has(x.fixture)); return here.length > 0 && here.every((x) => hidden.has(x.fixture)) }
  return new Set([...project.venue.positions.filter((p) => away(p.aim)), ...project.venue.attributeCues.filter((c) => away(c.settings))].map((x) => x.id))
}

export function toItems(loop: Autoloop): Item[] {
  const out: Item[] = []
  const add = (owner: string, kind: Kind, list?: Ev[]) => { for (const ev of list ?? []) out.push(newItem(owner, kind, ev)) }
  for (const k of ['intensity', 'colour', 'strobe', 'positions', 'movements', 'cues'] as const) add('main', k, loop.main[k] as Ev[] | undefined)
  for (const t of loop.tracks) {
    add(t.fixture, 'active', t.intensity?.active); add(t.fixture, 'intensity', t.intensity?.points)
    add(t.fixture, 'placed', t.positions?.active); add(t.fixture, 'positions', t.positions?.points); add(t.fixture, 'strobe', t.strobe)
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
    const active = list(fixture, 'active'), points = list(fixture, 'intensity'), colour = list(fixture, 'colour'), movements = list(fixture, 'movements'), strobe = list(fixture, 'strobe'), placed = list(fixture, 'placed'), places = list(fixture, 'positions')
    return { fixture, ...(active.length || points.length ? { intensity: { active, points } } : {}), ...(colour.length ? { colour } : {}), ...(strobe.length ? { strobe } : {}), ...(placed.length || places.length ? { positions: { active: placed, points: places } } : {}), ...(movements.length ? { movements } : {}) }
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
  intensity: { percent: 100 }, active: {}, placed: {}, colour: { start: '#FFFFFF', end: '#FFFFFF' }, strobe: { start: 50, end: 50 }, positions: {}, cues: {},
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
    // The same goes for its own positions. Before the first of them it follows the main track, so the range starts there.
    const ranges = laneItems(items, owner, 'placed')
    if (kind === 'positions' && owner !== 'main' && at < length && !ranges.some((r) => r.ev.from! <= at && r.ev.to! > at)) out.push(newItem(owner, 'placed', { from: at, to: ranges.find((r) => r.ev.from! > at)?.ev.from ?? length }))
    return { items: out, item }
  }
  const lane = laneItems(items, owner, kind)
  const inside = lane.find((i) => i.ev.from! <= at && i.ev.to! > at)
  if (inside) {
    if (!Object.keys(ev).length) return undefined
    const item = { ...inside, ev: changed(inside.ev, ev) }
    return { items: items.map((i) => (i === inside ? item : i)), item }
  }
  const next = lane.find((i) => i.ev.from! >= at), to = Math.min(at + 4, next?.ev.from ?? length, length)
  if (to - at < 0.05) return undefined
  const item = newItem(owner, kind, { ...DEFAULTS[kind], ...ev, from: at, to })
  return { items: [...items, item], item }
}

/** The part of a block between two beats, with the colour or level it had there. */
function part(ev: Ev, from: number, to: number): Ev {
  const a = Math.max(0, (from - ev.from!) / (ev.to! - ev.from!)), b = Math.min(1, (to - ev.from!) / (ev.to! - ev.from!))
  const at = (p: { start: number; end: number }) => { const v = (t: number) => Math.round((p.start + (p.end - p.start) * t) * 100) / 100; return { start: v(a), end: v(b) } }
  return {
    ...ev, from: Math.max(ev.from!, from), to: Math.min(ev.to!, to),
    ...(ev.startExtra || ev.endExtra ? { startExtra: mixExtra(ev.startExtra, ev.endExtra, a), endExtra: mixExtra(ev.startExtra, ev.endExtra, b) } : {}),
    ...(typeof ev.start === 'string' ? { start: mix(ev.start, String(ev.end), a), end: mix(ev.start, String(ev.end), b) } : typeof ev.start === 'number' ? at({ start: ev.start, end: Number(ev.end) }) : {}),
    ...(ev.speed ? { speed: at(ev.speed) } : {}), ...(ev.size ? { size: at(ev.size) } : {}),
  }
}
/** Puts these events in the place of what one lane has between two beats. Outside them nothing changes: blocks and ramps that cross an edge are cut there. */
export function replaceIn(items: Item[], length: number, owner: string, kind: Kind, from: number, to: number, events: Ev[]): { items: Item[]; made: Set<number> } {
  const fresh = events.map((ev) => newItem(owner, kind, ev)), made = new Set(fresh.map((i) => i.id)), here = (i: Item) => i.owner === owner && i.kind === kind
  if (isBlock(kind)) return { made, items: [...items.flatMap((i) => (!here(i) || endOf(i.ev) <= from || startOf(i.ev) >= to ? [i] : [
    ...(startOf(i.ev) < from ? [{ ...i, ev: part(i.ev, -Infinity, from) }] : []), ...(endOf(i.ev) > to ? [newItem(owner, kind, part(i.ev, to, Infinity))] : []),
  ])), ...fresh] }
  const inside = (i: Item) => here(i) && startOf(i.ev) >= from && startOf(i.ev) <= to
  if (kind !== 'intensity') return { made, items: [...items.filter((i) => !inside(i)), ...fresh] }
  // A level runs on from point to point, so both edges get a point that holds what was there.
  const points = laneItems(items, owner, kind).map((i) => ({ beat: i.ev.beat!, percent: i.ev.percent! })), ranges = laneItems(items, owner, 'active'), level = (v: number | undefined) => Math.round((v ?? 100) * 100) / 100
  const edge = (beat: number, percent: number, next: Ev | undefined) => (next?.percent === percent || (owner !== 'main' && !ranges.length) ? [] : [newItem(owner, kind, { beat, percent })])
  let out = [...items.filter((i) => !inside(i)),
    ...(from > 0 ? edge(from, level(points.find((p) => p.beat === from)?.percent ?? levelAt(points, from)), events[0]) : []), ...fresh,
    ...(to < length ? edge(to, level(levelAt(points, to)), events.at(-1)) : [])]
  // A light's own levels only count inside an override range.
  if (owner !== 'main' && !ranges.some((r) => r.ev.from! <= from && r.ev.to! >= to)) {
    const near = ranges.filter((r) => r.ev.from! <= to && r.ev.to! >= from)
    out = [...out.filter((i) => !near.includes(i)), newItem(owner, 'active', { from: Math.min(from, ...near.map((r) => r.ev.from!)), to: Math.max(to, ...near.map((r) => r.ev.to!)) })]
  }
  return { items: out, made }
}
/** Beats of one track that were selected where nothing is. `kinds` are the lanes that were dragged over; what is put there can be of any kind the track takes. */
export interface Span { owner: string; kinds: Kind[]; from: number; to: number }
/** The lanes of a track; without a target, those of the main track. */
export const kindsOf = (t?: Pick<Target, 'capabilities' | 'colourExtras'>): Kind[] => (!t ? ['intensity', 'colour', 'strobe', 'positions', 'movements', 'cues'] : [
  ...(t.capabilities.dimmer ? ['active', 'intensity'] as const : []), ...(takesColour(t) ? ['colour'] as const : []), ...(t.capabilities.strobe ? ['strobe'] as const : []), ...(t.capabilities.position ? ['placed', 'positions', 'movements'] as const : [])])
/** Puts one thing in selected beats: a block fills them, a level holds through them, and a position or cue goes to their start. Undefined when something of that kind is there already. */
export function fillSpan(items: Item[], length: number, { owner, from, to }: Span, kind: Kind, ev: Ev = {}): { items: Item[]; made: Set<number> } | undefined {
  const lane = laneItems(items, owner, kind), full = { ...DEFAULTS[kind], ...ev }
  if (isBlock(kind)) return lane.some((i) => i.ev.from! < to && i.ev.to! > from) ? undefined : replaceIn(items, length, owner, kind, from, to, [{ ...full, from, to }])
  if (kind === 'intensity') return lane.some((i) => i.ev.beat! > from && i.ev.beat! < to) ? undefined : replaceIn(items, length, owner, kind, from, to, [{ ...full, beat: from }, { ...full, beat: to }])
  if (lane.some((i) => i.ev.beat === from)) return undefined
  const item = newItem(owner, kind, { ...full, beat: from }), out = [...items, item], ranges = laneItems(items, owner, 'placed')
  // A light's own position holds for the selected beats, and then the light follows the main track again.
  if (kind === 'positions' && owner !== 'main' && !ranges.some((r) => r.ev.from! <= from && r.ev.to! > from)) out.push(newItem(owner, 'placed', { from, to: Math.min(to, ranges.find((r) => r.ev.from! > from)?.ev.from ?? to) }))
  return { items: out, made: new Set([item.id]) }
}
/** Everything that happens before `beat`; ramps and fades that cross it end on the value they had there. */
function upTo(items: Item[], beat: number): Item[] {
  const out = items.flatMap((i) => (isBlock(i.kind) ? (i.ev.from! >= beat ? [] : [i.ev.to! > beat ? { ...i, ev: part(i.ev, -Infinity, beat) } : i]) : i.ev.beat! < beat || (i.kind === 'intensity' && i.ev.beat === beat) ? [i] : []))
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
    case 'placed': return 'Own positions'
    case 'colour': { const [a, b] = ends(e); return a === b ? a! : `${a} to ${b}` }
  }
}
/** What an event is, wherever it is used: one position, one cue, one shape of movement, one strobe speed, one colour or fade. */
export const itemKey = ({ kind, ev }: Pick<Item, 'kind' | 'ev'>) => `${kind} ${ev.position ?? ev.cue ?? ev.shape ?? (kind === 'colour' ? ends(ev).join('-') : `${ev.start ?? ''}-${ev.end ?? ''}`)}`

export const shapeName = (s: string) => { const t = s.replaceAll('-', ' '); return t[0]!.toUpperCase() + t.slice(1) }
/** "Bar 3.2" = second beat of bar three, the way musicians count. */
export const barBeat = (b: number) => { const v = Math.max(0, b), beat = Math.floor(v % 4), part = Math.round((v % 1) * 100); return `${Math.floor(v / 4) + 1}.${beat + 1}${part && part < 100 ? `.${String(part).padStart(2, '0')}` : ''}` }

// ---------------------------------------------------------------- preview

/** Colour and brightness of the main track in equal steps, for loop thumbnails. */
export const strip = (loop: Autoloop, steps = 32): { colour: string; level: number }[] => Array.from({ length: steps }, (_, i) => {
  const b = ((i + 0.25) / steps) * loop.lengthBeats
  return { colour: colourAt(loop.main.colour, b) ?? loop.tracks.map((t) => colourAt(t.colour, b)).find(Boolean) ?? '#5A626C', level: levelAt(loop.main.intensity, b) ?? 100 }
})
