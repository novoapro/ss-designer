import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as RPointer } from 'react'
import type { Fixture, Project } from '../api'
import { PARTS } from '../../../../packages/model/src/extra.ts'
import { groupsOf, type Branch } from '../../../../packages/model/src/rig.ts'
import { flashesOf, flashesPerDash, flashRate } from '../../../../packages/model/src/strobe.ts'
import { dmxRange, fixtureLabel, Icon } from '../ui'
import { barBeat, isMark, endOf, isBlock, kindsOf, label, laneItems, moveItems, resizeItem, startOf, TITLES, type Ev, type Item, type Kind, type Mark, type Span } from './model'
import { filterOf, KINDS } from './Filter'
import { codeOf, fade, tone, toneKey } from '../marks'
import { useBeat, useBpm, type Playhead } from './playhead'

/** Where beat 0 sits: the track names plus a small gap, so events on the first beat are fully visible. */
export const HEAD = 190
const GAP = 8
export const DRAG_TYPE = 'application/x-ssd-event'
export interface Dropped { kind: Kind; ev: Ev }
interface Props {
  project: Project; items: Item[]; /** What to point out; the rest steps back. */ lit: Mark | undefined; /** Kinds of events that are not shown. */ away: ReadonlySet<Kind>; tree: Branch[]; /** The tracks on the screen; the others keep what they have. */ owners: ReadonlySet<string>; /** Whether an event is on the screen: not when only hidden lights would do something. */ isShown: (item: Item) => boolean; /** Which tracks were opened or closed by hand. */ toggled: Record<string, boolean>; length: number; selected: Set<number>; snap: number; zoom: number; playhead: Playhead; scroll: { left: number; top: number }
  /** Selected beats of one track with nothing in them. */
  span: Span | undefined
  onSelect: (ids: Set<number>, span?: Span) => void
  /** One event was clicked, not dragged, or opened with Enter. */
  onOpen: (item: Item) => void
  onCommit: (items: Item[]) => void
  onAdd: (owner: string, kind: Kind, beat: number, ev?: Ev) => void
  onZoom: (zoom: number) => void
}
/** What has lanes of its own: the main track, a group of lights, or one light. */
interface Group { id: string; title: string; note: string; kinds: Kind[]; parents?: string[]; inside: Group[] }

const EDGE = 7
const NEAR = 6

export function Timeline({ project, lit: asked, away: noKinds, tree, owners, isShown, toggled: kept, items, length, selected, span, snap, zoom, playhead, scroll, onSelect, onOpen, onCommit, onAdd, onZoom }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(900), bpm = useBpm(playhead)
  const [live, setLive] = useState<Item[]>()
  const [guide, setGuide] = useState<number>()
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number }>()
  const [toggled, setToggled] = useState(kept)
  const all = live ?? items, shown = all.filter(isShown), lit = asked && shown.some((i) => isMark(i, asked)) ? asked : undefined
  const ppb = Math.max(0.5, (width - HEAD - 24) / length) * zoom, maxZoom = Math.max(16, length / 4)

  const groups = useMemo<Group[]>(() => {
    const group = ({ target: f, inside }: Branch): Group => ({ id: f.id, title: f.members ? f.name : fixtureLabel(f as Fixture, project.context), note: f.members ? `group of ${f.members.length}` : `DMX ${dmxRange(f as Fixture)}`, parents: groupsOf(project.venue, f.id).map((g) => g.id), inside: inside.map(group), kinds: kindsOf(f) })
    return [{ id: 'main', inside: [], title: 'Main track', note: 'all fixtures', kinds: kindsOf() }, ...tree.map(group)]
  }, [project, tree])

  useLayoutEffect(() => {
    const el = scroller.current!, ro = new ResizeObserver(() => setWidth(el.clientWidth))
    setWidth(el.clientWidth)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useLayoutEffect(() => { scroller.current!.scrollTo(scroll) }, [scroll, width])
  // Zoom around the pointer (or the playhead when using the buttons), so that spot stays put.
  const anchor = useRef<{ beat: number; x: number }>(undefined)
  const oldPpb = useRef(ppb)
  useLayoutEffect(() => {
    if (ppb !== oldPpb.current) {
      const el = scroller.current!, a = anchor.current ?? { beat: playhead.beat, x: HEAD + playhead.beat * oldPpb.current - el.scrollLeft }
      el.scrollLeft = HEAD + a.beat * ppb - Math.min(Math.max(a.x, HEAD), el.clientWidth)
      anchor.current = undefined
      oldPpb.current = ppb
    }
  }, [ppb, playhead])
  useEffect(() => {
    const el = scroller.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const x = e.clientX - el.getBoundingClientRect().left
      anchor.current = { beat: (x + el.scrollLeft - HEAD) / ppb, x }
      onZoom(Math.min(maxZoom, Math.max(1, zoom * Math.exp(-e.deltaY * 0.01))))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoom, ppb, onZoom, maxZoom])
  // Keep the playhead in view during playback.
  useEffect(() => playhead.subscribe(() => {
    const el = scroller.current
    if (!el || !playhead.playing) return
    const x = HEAD + playhead.beat * ppb
    if (x > el.scrollLeft + el.clientWidth - 20 || x < el.scrollLeft + HEAD) el.scrollLeft = x - HEAD - 20
  }), [playhead, ppb])

  // Zoomed in or scrolled away, the first place found may be out of sight.
  useEffect(() => {
    const el = scroller.current!, found = [...el.querySelectorAll<HTMLElement>('.lit')], r = el.getBoundingClientRect()
    const seen = (b: DOMRect) => b.right > r.left + HEAD && b.left < r.right && b.bottom > r.top + 26 && b.top < r.bottom
    if (!found.length || found.some((x) => seen(x.getBoundingClientRect()))) return
    const b = found[0]!.getBoundingClientRect()
    el.scrollTo({ left: el.scrollLeft + b.left - r.left - HEAD - 60, top: b.top < r.top + 26 || b.bottom > r.bottom ? el.scrollTop + b.top - r.top - r.height / 2 : el.scrollTop })
  }, [asked])

  const beatAt = (clientX: number) => { const el = scroller.current!; return (clientX - el.getBoundingClientRect().left + el.scrollLeft - HEAD) / ppb }
  /** Nearest visible event edge or playhead within a few pixels, otherwise the grid. Alt turns snapping off. */
  const snapTo = (beat: number, skip: Set<number>, off: boolean): { beat: number; guide?: number } => {
    if (off || !snap) return { beat }
    const el = scroller.current!, lo = el.scrollLeft / ppb, hi = (el.scrollLeft + el.clientWidth - HEAD) / ppb
    let best: number | undefined
    for (const t of [playhead.beat, ...items.flatMap((i) => (skip.has(i.id) || !isShown(i) ? [] : [startOf(i.ev), endOf(i.ev)]))]) {
      if (t >= lo && t <= hi && Math.abs(t - beat) * ppb <= NEAR && (best === undefined || Math.abs(t - beat) < Math.abs(best - beat))) best = t
    }
    const grid = Math.round(beat / snap) * snap
    if (best !== undefined && Math.abs(best - beat) <= Math.abs(grid - beat) + 1e-6) return { beat: best, guide: best }
    return { beat: grid }
  }

  const track = (move: (e: PointerEvent) => void, done: (e: PointerEvent | undefined) => void) => {
    const end = (e?: PointerEvent) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true); done(e) }
    const up = (e: PointerEvent) => end(e), cancel = () => end(), key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); end() } }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('keydown', key, true)
  }

  const grab = (e: RPointer, item: Item) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const toggle = e.shiftKey || e.metaKey || e.ctrlKey
    if (toggle) { const next = new Set(selected); if (!next.delete(item.id)) next.add(item.id); onSelect(next); return }
    const ids = selected.has(item.id) ? selected : new Set([item.id])
    if (ids !== selected) onSelect(ids)
    const box = e.currentTarget.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY
    const laneHeight = (e.currentTarget.parentElement as HTMLElement).clientHeight
    const reach = Math.min(EDGE, box.width / 4)
    const edge = !isBlock(item.kind) ? undefined : x0 - box.left <= reach ? 'from' : box.right - x0 <= reach ? 'to' : undefined
    let result: Item[] | undefined, moved = false
    track((m) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return
      moved = true
      const d = (m.clientX - x0) / ppb
      if (edge) {
        const s = snapTo(item.ev[edge]! + d, new Set([item.id]), m.altKey)
        result = resizeItem(items, item.id, length, edge, s.beat, snap ? Math.min(snap, item.ev.to! - item.ev.from!) : 0.05)
        setGuide(s.guide)
      } else {
        const a = startOf(item.ev), b = endOf(item.ev), sa = snapTo(a + d, ids, m.altKey), sb = snapTo(b + d, ids, m.altKey)
        const useEnd = isBlock(item.kind) && sa.guide === undefined && sb.guide !== undefined
        const level = item.kind === 'intensity' ? ((y0 - m.clientY) / (laneHeight - 12)) * 100 : 0
        // Moving a point up or down should not nudge it sideways.
        const beats = item.kind === 'intensity' && Math.abs(m.clientX - x0) < 4 ? 0 : useEnd ? sb.beat - b : sa.beat - a
        result = moveItems(items, ids, length, beats, Math.abs(y0 - m.clientY) < 4 ? 0 : Math.round(level))
        setGuide(useEnd ? sb.guide : sa.guide)
      }
      setLive(result)
    }, (up) => { setLive(undefined); setGuide(undefined); if (up && moved && result) onCommit(result); if (up && !moved && ids.size === 1) onOpen(item) })
  }

  /** The beats a box covers on the track it was started on: every step of the grid it touches, give or take a few pixels. */
  const spanOf = (box: DOMRect, owner: string, free: boolean): Span | undefined => {
    const kinds = [...scroller.current!.querySelectorAll<HTMLElement>('[data-lane]')].filter((n) => { const b = n.getBoundingClientRect(); return n.dataset.lane!.startsWith(`${owner}:`) && b.top < box.bottom && b.bottom > box.top }).map((n) => n.dataset.lane!.slice(owner.length + 1) as Kind)
    const a = beatAt(box.left), b = beatAt(box.right), step = free ? 0 : snap, near = Math.min(NEAR / ppb, step / 4)
    const from = Math.max(0, step ? Math.floor((a + near) / step) * step : a), to = Math.min(length, step ? Math.ceil((b - near) / step) * step : b)
    return kinds.length && box.width >= NEAR && to - from >= 0.05 ? { owner, kinds, from, to } : undefined
  }
  /** Empty space: click places the playhead, dragging selects everything in the box or, with nothing in it, the beats themselves. */
  const press = (e: RPointer) => {
    if (e.button !== 0) return
    const el = scroller.current!, r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, owner = (e.currentTarget as HTMLElement).dataset.lane!.split(':')[0]!, keep = e.shiftKey ? selected : new Set<number>()
    let box: DOMRect | undefined
    track((m) => {
      if (!box && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return
      box = new DOMRect(Math.min(x0, m.clientX), Math.min(y0, m.clientY), Math.abs(m.clientX - x0), Math.abs(m.clientY - y0))
      setMarquee({ x: box.x - r.left + el.scrollLeft, y: box.y - r.top + el.scrollTop, w: box.width, h: box.height })
    }, (up) => {
      setMarquee(undefined)
      if (!up) return
      if (!box) { onSelect(keep); playhead.seek(snapTo(beatAt(x0), new Set(), e.altKey).beat); return }
      const hit = new Set(keep)
      for (const n of el.querySelectorAll<HTMLElement>('[data-item]')) { const b = n.getBoundingClientRect(); if (b.left < box.right && b.right > box.left && b.top < box.bottom && b.bottom > box.top) hit.add(Number(n.dataset.item)) }
      onSelect(hit, hit.size ? undefined : spanOf(box, owner, up.altKey))
    })
  }
  const scrub = (e: RPointer) => {
    if (e.button !== 0) return
    const go = (x: number, alt: boolean) => playhead.seek(alt || !snap ? beatAt(x) : Math.round(beatAt(x) / snap) * snap)
    go(e.clientX, e.altKey)
    track((m) => go(m.clientX, m.altKey), () => {})
  }

  // Lanes are memoised, so they get one stable handler object that always calls the latest closures.
  const latest = useRef({ grab, press, add: (_o: string, _k: Kind, _x: number, _ev?: Ev) => {}, focus: (_i: Item) => {} })
  latest.current = {
    grab, press,
    add: (owner, kind, x, ev) => { const b = beatAt(x); onAdd(owner, kind, Math.max(0, snap ? (isBlock(kind) && !ev ? Math.floor(b / snap) : Math.round(b / snap)) * snap : b), ev) },
    focus: (i) => { if (!selected.has(i.id)) onSelect(new Set([i.id])); if (!selected.has(i.id) || selected.size === 1) onOpen(i) },
  }
  const handlers = useMemo<Handlers>(() => ({
    grab: (e, i) => latest.current.grab(e, i), press: (e) => latest.current.press(e), add: (...a) => latest.current.add(...a), focus: (i) => latest.current.focus(i),
  }), [])

  const has = new Set(all.map((i) => i.owner)), titleOf = (id: string | undefined) => project.venue.groups?.find((g) => g.id === id)?.name ?? 'the main track'
  const away = project.venue.fixtures.filter((f) => !owners.has(f.id))
  /** One track and, for a group, the tracks of what is in it. A group starts open, so its lights are there to be given something of their own. */
  const section = (g: Group, depth: number) => {
    const kinds = g.kinds.filter((k) => !noKinds.has(filterOf(k)))
    if (!owners.has(g.id) || !(kinds.length || g.inside.length)) return null
    const mine = has.has(g.id), open = toggled[g.id] ?? (g.id === 'main' || g.inside.length > 0 || mine), above = titleOf(g.parents?.find((id) => has.has(id)) ?? (mine ? g.parents?.[0] : undefined))
    return (
      <section key={g.id} aria-label={g.title} style={{ '--deep': depth } as React.CSSProperties}>
        <div className="group"><button className="plain" aria-expanded={open} onClick={() => { const next = { ...toggled, [g.id]: !open }; Object.assign(kept, next); setToggled(next) }}><span className={`chevron ${open ? 'open' : ''}`}><Icon name="chevron" /></span><b title={g.title}>{g.title}</b><small>{g.note}</small></button>{g.parents && <span className="follows">{mine ? 'Overrides' : 'Follows'} {above}</span>}</div>
        {open && kinds.map((k) => <Lane key={k} lit={lit} project={project} owner={g.id} title={g.title} kind={k} span={span?.owner === g.id && span.kinds.includes(k) ? span : undefined} items={laneItems(shown, g.id, k)} selected={selected} ppb={ppb} bpm={k === 'strobe' ? bpm : 0} length={length} on={handlers} ranges={(k === 'intensity' || k === 'positions') && g.parents ? laneItems(shown, g.id, k === 'intensity' ? 'active' : 'placed').map((i) => `${i.ev.from}-${i.ev.to}`).join() : undefined} />)}
        {open && g.inside.map((x) => section(x, depth + 1))}
      </section>
    )
  }

  const step = [1, 2, 4, 8, 16].find((s) => ppb * 4 * s >= 34) ?? 32
  return (
    <div className="timeline" ref={scroller} onScroll={(e) => { scroll.left = e.currentTarget.scrollLeft; scroll.top = e.currentTarget.scrollTop }} style={{ '--beat': `${ppb}px`, '--head': `${HEAD - GAP}px`, '--gap': `${GAP}px`, '--length': length, '--bars': ppb * 4 < 8 ? 4 : 1, '--beat-line': ppb < 5 ? 'transparent' : '#ffffff09' } as React.CSSProperties}>
      <div className="canvas" style={{ width: HEAD + length * ppb + 24 }}>
        <div className="ruler"><div className="corner">Bar</div><div className="marks" onPointerDown={scrub} aria-label="Ruler: drag to move the playhead">
          {Array.from({ length: length / 4 }, (_, i) => i % step === 0 && <i key={i} style={{ left: i * 4 * ppb }}>{i + 1}</i>)}
          {span && <span className="span" style={{ left: span.from * ppb, width: (span.to - span.from) * ppb }} />}
        </div></div>
        {groups.map((g) => section(g, 0))}
        {KINDS.every((k) => noKinds.has(k)) && <p className="away">Everything is hidden. Choose above what to show.</p>}
        {away.length > 0 && <p className="away">{away.length === project.venue.fixtures.length ? 'All lights are' : away.length === 1 ? '1 light is' : `${away.length} lights are`} hidden here. {away.some((f) => has.has(f.id)) || shown.length < all.length ? 'What they have in this loop still plays.' : 'They still play.'}</p>}
        {guide !== undefined && <div className="guide" style={{ left: HEAD + guide * ppb }} />}
        <Needle playhead={playhead} ppb={ppb} />
        {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
      </div>
    </div>
  )
}

const Needle = ({ playhead, ppb }: { playhead: Playhead; ppb: number }) => <div className="needle" style={{ transform: `translateX(${HEAD + useBeat(playhead) * ppb}px)` }} />

interface Handlers { grab: (e: RPointer, i: Item) => void; press: (e: RPointer) => void; add: (owner: string, kind: Kind, x: number, ev?: Ev) => void; focus: (i: Item) => void }
interface LaneProps { span: Span | undefined; project: Project; lit: Mark | undefined; owner: string; title: string; kind: Kind; items: Item[]; selected: Set<number>; ppb: number; /** Only for strobes, the one thing here that runs in seconds. */ bpm: number; length: number; on: Handlers; ranges: string | undefined }

/** The size of a position or cue, the same at every zoom so its code can always be read, and the height of a row of them. */
const FLAG = 32, ROW = 28
/** A position or cue happens at one moment: its mark starts there and stays within the track. One that would cover another goes to a row below, for as long as four rows are enough. */
function placeFlags(items: Item[], ppb: number, length: number) {
  const ends: number[] = [], at = items.map((i) => {
    const left = Math.max(0, Math.min(startOf(i.ev) * ppb, length * ppb - FLAG))
    let row = ends.findIndex((end) => end <= left)
    if (row < 0) row = ends.length < 4 ? ends.length : ends.indexOf(Math.min(...ends))
    ends[row] = left + FLAG + 1
    return { left, row }
  })
  return { at, rows: Math.max(1, ends.length) }
}

/** A strobe as dashes, one for each flash or, zoomed out, for a few. */
function Flashes({ ev, ppb, bpm }: { ev: Ev; ppb: number; bpm: number }) {
  const dashes = flashesOf({ from: ev.from!, to: ev.to!, start: Number(ev.start), end: Number(ev.end) }, bpm, flashesPerDash(ppb, bpm)), r = (v: number) => Math.round(v * 100) / 100
  return <svg className="flashes" aria-hidden><path d={dashes.map((f) => { const w = r(Math.max(1.5, f.length * ppb)); return `M${r(f.at * ppb)} 0h${w}v40h${-w}z` }).join('')} /></svg>
}
/** What the dashes mean, in words. */
function flashText(e: Ev, ppb: number, bpm: number) {
  const [a, b] = [e.start, e.end].map((v) => Math.round(flashRate(Number(v)))), n = flashesPerDash(ppb, bpm)
  return `\nAbout ${a === b ? a : `${a} to ${b}`} flashes a second. Every light has its own speed, so take it as a guide${n > 1 ? `\nOne dash is ${n} flashes here. Zoom in to see each` : ''}`
}

const Lane = memo(function Lane({ span, project, lit, owner, title, kind, items, selected, ppb, bpm, length, on, ranges }: LaneProps) {
  const [over, setOver] = useState(false)
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(`${DRAG_TYPE}-${kind}`)
  const drop = (e: DragEvent) => {
    setOver(false)
    if (!accepts(e)) return
    e.preventDefault()
    on.add(owner, kind, e.clientX, (JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Dropped).ev)
  }
  const activate = (e: KeyboardEvent, i: Item) => { if (e.key === 'Enter') { e.preventDefault(); on.focus(i) } }
  const flag = kind === 'positions' || kind === 'cues', placed = flag ? placeFlags(items, ppb, length) : undefined
  /** Outside its ranges a light's own position does nothing. */
  const idle = (e: Ev) => kind === 'positions' && ranges !== undefined && !ranges.split(',').filter(Boolean).some((r) => { const [a, b] = r.split('-').map(Number); return e.beat! >= a! && e.beat! <= b! })
  const line = kind === 'intensity' && items.length > 0 ? [...(items[0]!.ev.beat! > 0 ? [`0,${y(items[0]!.ev.percent!)}`] : []), ...items.map((i) => `${i.ev.beat! * ppb},${y(i.ev.percent!)}`), `${length * ppb},${y(items.at(-1)!.ev.percent!)}`].join(' ') : ''
  return (
    <div className="lane">
      <div className="lane-head">{TITLES[kind]}</div>
      <div className={`lane-body ${kind} ${lit ? 'searched' : ''} ${over ? 'over' : ''}`} data-lane={`${owner}:${kind}`} style={placed && placed.rows > 1 ? { height: 4 + placed.rows * ROW } : undefined} title={items.length ? undefined : 'Double-click to add'} onPointerDown={on.press}
        onDoubleClick={(e) => { if (e.target === e.currentTarget) on.add(owner, kind, e.clientX) }}
        onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={drop}>
        {span && <div className="span" style={{ left: span.from * ppb, width: (span.to - span.from) * ppb }} />}
        {line && <svg aria-hidden>{ranges === undefined ? <polyline points={line} /> : <>
          <clipPath id={`own-${owner}`}>{ranges.split(',').filter(Boolean).map((r) => { const [a, b] = r.split('-').map(Number); return <rect key={r} x={a! * ppb} y={0} width={(b! - a!) * ppb} height={60} /> })}</clipPath>
          <polyline className="unused" points={line} /><polyline points={line} clipPath={`url(#own-${owner})`} /></>}</svg>}
        {items.map((i, n) => {
          const e = i.ev, text = label(project, i), block = isBlock(kind), code = flag ? codeOf(project, i) : undefined
          return (
            <button key={i.id} data-item={i.id} className={`${block ? 'block' : kind === 'intensity' ? 'dot' : 'flag'} ${selected.has(i.id) ? 'selected' : ''} ${lit && isMark(i, lit) ? 'lit' : ''} ${idle(e) ? 'idle' : ''}`}
              aria-label={`${title}, ${TITLES[kind]} at bar ${barBeat(startOf(e))}: ${text}${code ? ` (${code})` : ''}`} aria-pressed={selected.has(i.id)} title={`${code ? `${code} ` : ''}${text}\nBar ${barBeat(startOf(e))}${block ? ` to ${barBeat(e.to!)}` : ''}${kind === 'strobe' ? flashText(e, ppb, bpm) : ''}${idle(e) ? '\nOutside every position override, so it does nothing' : ''}`}
              onPointerDown={(p) => on.grab(p, i)} onKeyDown={(k) => activate(k, i)}
              style={flag ? { ...tone(project, kind, toneKey(i)), left: placed!.at[n]!.left, top: 3 + placed!.at[n]!.row * ROW } : { ...(kind === 'movements' ? tone(project, kind, toneKey(i)) : {}), left: startOf(e) * ppb, ...(block ? { width: Math.max(2, (e.to! - e.from!) * ppb - 1) } : {}), ...(kind === 'intensity' ? { top: y(e.percent!) } : {}), ...(kind === 'colour' ? { background: fade(e) } : {}) }}>
              {kind === 'strobe' && <Flashes ev={e} ppb={ppb} bpm={bpm} />}
              {kind === 'colour' && (e.startExtra || e.endExtra) && <span className="with" aria-hidden>{PARTS.filter((p) => e.startExtra?.[p] || e.endExtra?.[p]).map((p) => <i key={p}>{p === 'uv' ? 'UV' : p[0]!.toUpperCase()}</i>)}</span>}
              {flag ? <span>{code}</span> : kind !== 'intensity' && kind !== 'colour' && (e.to! - e.from!) * ppb > 40 && <span>{text}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}, (a, b) => a.span === b.span && a.ppb === b.ppb && a.bpm === b.bpm && a.length === b.length && a.ranges === b.ranges && a.lit === b.lit && a.selected === b.selected && a.project === b.project && a.title === b.title && a.items.length === b.items.length && a.items.every((x, i) => x === b.items[i]))

/** Percent to pixels in the 60px intensity lane, leaving room for the dots at both ends. */
const y = (percent: number) => 6 + (1 - percent / 100) * 48
