import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as RPointer } from 'react'
import type { Fixture, Project } from '../api'
import { groupsOf, type Branch } from '../../../../packages/model/src/rig.ts'
import { dmxRange, fixtureLabel, Icon } from '../ui'
import { barBeat, endOf, isBlock, label, laneItems, moveItems, resizeItem, startOf, TITLES, type Ev, type Item, type Kind } from './model'
import { useBeat, type Playhead } from './playhead'

/** Where beat 0 sits: the track names plus a small gap, so events on the first beat are fully visible. */
export const HEAD = 190
const GAP = 8
export const DRAG_TYPE = 'application/x-ssd-event'
export interface Dropped { kind: Kind; ev: Ev }
interface Props {
  project: Project; items: Item[]; tree: Branch[]; /** The tracks on the screen; the others keep what they have. */ owners: ReadonlySet<string>; /** Which tracks were opened or closed by hand. */ toggled: Record<string, boolean>; length: number; selected: Set<number>; snap: number; zoom: number; playhead: Playhead; scroll: { left: number; top: number }
  onSelect: (ids: Set<number>) => void
  onCommit: (items: Item[]) => void
  onAdd: (owner: string, kind: Kind, beat: number, ev?: Ev) => void
  onZoom: (zoom: number) => void
}
/** What has lanes of its own: the main track, a group of lights, or one light. */
interface Group { id: string; title: string; note: string; kinds: Kind[]; parents?: string[]; inside: Group[] }

const EDGE = 7
const NEAR = 6

export function Timeline({ project, tree, owners, toggled: kept, items, length, selected, snap, zoom, playhead, scroll, onSelect, onCommit, onAdd, onZoom }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(900)
  const [live, setLive] = useState<Item[]>()
  const [guide, setGuide] = useState<number>()
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number }>()
  const [toggled, setToggled] = useState(kept)
  const shown = live ?? items
  const ppb = Math.max(0.5, (width - HEAD - 24) / length) * zoom, maxZoom = Math.max(16, length / 4)

  const groups = useMemo<Group[]>(() => {
    const group = ({ target: f, inside }: Branch): Group => ({ id: f.id, title: f.members ? f.name : fixtureLabel(f as Fixture, project.notes), note: f.members ? `group of ${f.members.length}` : `DMX ${dmxRange(f as Fixture)}`, parents: groupsOf(project.venue, f.id).map((g) => g.id), inside: inside.map(group), kinds: [...(f.capabilities.dimmer ? ['active', 'intensity'] as const : []), ...(f.capabilities.colour !== 'none' ? ['colour'] as const : []), ...(f.capabilities.position ? ['movements'] as const : [])] })
    return [{ id: 'main', inside: [], title: 'Main track', note: 'all fixtures', kinds: ['intensity', 'colour', 'strobe', 'positions', 'movements', 'cues'] }, ...tree.map(group)]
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

  const beatAt = (clientX: number) => { const el = scroller.current!; return (clientX - el.getBoundingClientRect().left + el.scrollLeft - HEAD) / ppb }
  /** Nearest visible event edge or playhead within a few pixels, otherwise the grid. Alt turns snapping off. */
  const snapTo = (beat: number, skip: Set<number>, off: boolean): { beat: number; guide?: number } => {
    if (off || !snap) return { beat }
    const el = scroller.current!, lo = el.scrollLeft / ppb, hi = (el.scrollLeft + el.clientWidth - HEAD) / ppb
    let best: number | undefined
    for (const t of [playhead.beat, ...items.flatMap((i) => (skip.has(i.id) || !owners.has(i.owner) ? [] : [startOf(i.ev), endOf(i.ev)]))]) {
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
    }, (up) => { setLive(undefined); setGuide(undefined); if (up && moved && result) onCommit(result) })
  }

  /** Empty space: click places the playhead, dragging selects everything in the box. */
  const press = (e: RPointer) => {
    if (e.button !== 0) return
    const el = scroller.current!, r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, keep = e.shiftKey ? selected : new Set<number>()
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
      onSelect(hit)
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
    focus: (i) => { if (!selected.has(i.id)) onSelect(new Set([i.id])) },
  }
  const handlers = useMemo<Handlers>(() => ({
    grab: (e, i) => latest.current.grab(e, i), press: (e) => latest.current.press(e), add: (...a) => latest.current.add(...a), focus: (i) => latest.current.focus(i),
  }), [])

  const has = new Set(shown.map((i) => i.owner)), titleOf = (id: string | undefined) => project.venue.groups?.find((g) => g.id === id)?.name ?? 'the main track'
  const away = project.venue.fixtures.filter((f) => !owners.has(f.id))
  /** One track and, for a group, the tracks of what is in it. A group starts open, so its lights are there to be given something of their own. */
  const section = (g: Group, depth: number) => {
    if (!owners.has(g.id) || !(g.kinds.length || g.inside.length)) return null
    const mine = has.has(g.id), open = toggled[g.id] ?? (g.id === 'main' || g.inside.length > 0 || mine), above = titleOf(g.parents?.find((id) => has.has(id)) ?? (mine ? g.parents?.[0] : undefined))
    return (
      <section key={g.id} aria-label={g.title} style={{ '--deep': depth } as React.CSSProperties}>
        <div className="group"><button className="plain" aria-expanded={open} onClick={() => { const next = { ...toggled, [g.id]: !open }; Object.assign(kept, next); setToggled(next) }}><span className={`chevron ${open ? 'open' : ''}`}><Icon name="chevron" /></span><b title={g.title}>{g.title}</b><small>{g.note}</small></button>{g.parents && <span className="follows">{mine ? 'Overrides' : 'Follows'} {above}</span>}</div>
        {open && g.kinds.map((k) => <Lane key={k} project={project} owner={g.id} title={g.title} kind={k} items={laneItems(shown, g.id, k)} selected={selected} ppb={ppb} length={length} on={handlers} ranges={k === 'intensity' && g.parents ? laneItems(shown, g.id, 'active').map((i) => `${i.ev.from}-${i.ev.to}`).join() : undefined} />)}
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
        </div></div>
        {groups.map((g) => section(g, 0))}
        {away.length > 0 && <p className="away">{away.length === project.venue.fixtures.length ? 'All lights are' : away.length === 1 ? '1 light is' : `${away.length} lights are`} hidden here. {away.some((f) => has.has(f.id)) ? 'What they have in this loop still plays.' : 'They still play.'}</p>}
        {guide !== undefined && <div className="guide" style={{ left: HEAD + guide * ppb }} />}
        <Needle playhead={playhead} ppb={ppb} />
        {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
      </div>
    </div>
  )
}

const Needle = ({ playhead, ppb }: { playhead: Playhead; ppb: number }) => <div className="needle" style={{ transform: `translateX(${HEAD + useBeat(playhead) * ppb}px)` }} />

interface Handlers { grab: (e: RPointer, i: Item) => void; press: (e: RPointer) => void; add: (owner: string, kind: Kind, x: number, ev?: Ev) => void; focus: (i: Item) => void }
interface LaneProps { project: Project; owner: string; title: string; kind: Kind; items: Item[]; selected: Set<number>; ppb: number; length: number; on: Handlers; ranges: string | undefined }

const Lane = memo(function Lane({ project, owner, title, kind, items, selected, ppb, length, on, ranges }: LaneProps) {
  const [over, setOver] = useState(false)
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(`${DRAG_TYPE}-${kind}`)
  const drop = (e: DragEvent) => {
    setOver(false)
    if (!accepts(e)) return
    e.preventDefault()
    on.add(owner, kind, e.clientX, (JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Dropped).ev)
  }
  const activate = (e: KeyboardEvent, i: Item) => { if (e.key === 'Enter') { e.preventDefault(); on.focus(i) } }
  const line = kind === 'intensity' && items.length > 0 ? [...(items[0]!.ev.beat! > 0 ? [`0,${y(items[0]!.ev.percent!)}`] : []), ...items.map((i) => `${i.ev.beat! * ppb},${y(i.ev.percent!)}`), `${length * ppb},${y(items.at(-1)!.ev.percent!)}`].join(' ') : ''
  return (
    <div className="lane">
      <div className="lane-head">{TITLES[kind]}</div>
      <div className={`lane-body ${kind} ${over ? 'over' : ''}`} data-lane={`${owner}:${kind}`} title={items.length ? undefined : 'Double-click to add'} onPointerDown={on.press}
        onDoubleClick={(e) => { if (e.target === e.currentTarget) on.add(owner, kind, e.clientX) }}
        onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={drop}>
        {line && <svg aria-hidden>{ranges === undefined ? <polyline points={line} /> : <>
          <clipPath id={`own-${owner}`}>{ranges.split(',').filter(Boolean).map((r) => { const [a, b] = r.split('-').map(Number); return <rect key={r} x={a! * ppb} y={0} width={(b! - a!) * ppb} height={60} /> })}</clipPath>
          <polyline className="unused" points={line} /><polyline points={line} clipPath={`url(#own-${owner})`} /></>}</svg>}
        {items.map((i) => {
          const e = i.ev, text = label(project, i), block = isBlock(kind)
          return (
            <button key={i.id} data-item={i.id} className={`${block ? 'block' : kind === 'intensity' ? 'dot' : 'flag'} ${selected.has(i.id) ? 'selected' : ''}`}
              aria-label={`${title}, ${TITLES[kind]} at bar ${barBeat(startOf(e))}: ${text}`} aria-pressed={selected.has(i.id)} title={`${text}\nBar ${barBeat(startOf(e))}${block ? ` to ${barBeat(e.to!)}` : ''}`}
              onPointerDown={(p) => on.grab(p, i)} onKeyDown={(k) => activate(k, i)}
              style={{ left: startOf(e) * ppb, ...(block ? { width: Math.max(2, (e.to! - e.from!) * ppb - 1) } : {}), ...(kind === 'intensity' ? { top: y(e.percent!) } : {}), ...(kind === 'colour' ? { background: `linear-gradient(90deg, ${e.start}, ${e.end})` } : {}) }}>
              {kind !== 'intensity' && kind !== 'colour' && <span>{text}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}, (a, b) => a.ppb === b.ppb && a.length === b.length && a.ranges === b.ranges && a.selected === b.selected && a.project === b.project && a.title === b.title && a.items.length === b.items.length && a.items.every((x, i) => x === b.items[i]))

/** Percent to pixels in the 60px intensity lane, leaving room for the dots at both ends. */
const y = (percent: number) => 6 + (1 - percent / 100) * 48
