import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Room } from '../../../../packages/model/src/room.ts'
import type { Signal } from '../../../../packages/model/src/simulate.ts'
import type { Fixture, Project } from '../api'
import type { Options, Picked, RoomEngine, ViewName } from './engine'

/** What the lights get, now. `at` counts seconds, `beat` beats; while `running` is false the picture stands still. */
export interface Source { running: () => boolean; at: () => number; beat: () => number; signal: (f: Fixture) => Signal; subscribe: (f: () => void) => () => void }
export const VIEWS: [ViewName, string, string][] = [['front', 'Whole room', 'The whole room from behind the audience'], ['floor', 'Dance floor', 'Standing among the people'], ['booth', 'DJ', 'From behind the booth'], ['side', 'Side', 'From the side, above'], ['top', 'Above', 'Straight down, as on a plan']]
export const OPTIONS: Options = { flash: false, haze: 0.4, daylight: 0.1, crowd: true }

/** Moving something: where it goes on the floor, or with Shift how high. */
export interface Moved { x?: number; y?: number; z?: number }
interface Props {
  project: Pick<Project, 'venue' | 'context'>; room: Room; source: Source; options?: Partial<Options>; view?: ViewName; label?: string; children?: ReactNode
  /** Told when this browser cannot draw the room. */
  onFail?: () => void
  /** Given when things can be chosen and moved. */
  edit?: { chosen: Picked | undefined; choose: (p: Picked | undefined) => void; placeOf: (p: Picked) => { x: number; y: number; z: number } | undefined; move: (p: Picked, to: Moved) => void }
}

/** The room in 3D. The part that draws is only loaded when a screen needs it. */
export default function RoomView({ project, room, source, options, view = 'front', label = 'The room in 3D', children, edit, onFail }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), engine = useRef<RoomEngine>(undefined), now = useRef({ source, options, edit, project, room, view }), [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  now.current = { source, options, edit, project, room, view }
  useEffect(() => {
    let frame = 0, here = true, made: RoomEngine | undefined, ro: ResizeObserver | undefined, last = performance.now(), told = -1, before: number | undefined
    void import('./engine').then(({ RoomEngine: Engine }) => {
      if (!here) return
      const c = canvas.current!, b = box.current!
      try { made = new Engine(c) } catch { setState('failed'); return }
      const e = engine.current = made
      const fit = () => { if (b.clientWidth && b.clientHeight) e.resize(b.clientWidth, b.clientHeight) }
      fit(); e.build(now.current.project, now.current.room); e.look(now.current.view, true); e.choose(now.current.edit?.chosen)
      ro = new ResizeObserver(fit); ro.observe(b); setState('ready')
      const step = (t: number) => {
        const real = Math.min(0.1, (t - last) / 1000), { source: s, options: o } = now.current, at = s.at(), passed = before === undefined ? 0 : at - before; last = t; before = at
        // A jump, such as the start of a loop or a click on the timeline, is no time passing.
        const drawn = e.frame(s.signal, at, s.running() ? (passed > 0 && passed < 0.25 ? passed : real) : 0, real, s.beat(), { ...OPTIONS, ...o })
        if (drawn && e.lit !== told) { told = e.lit; c.dataset.lit = String(told) }
        frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    }, () => { if (here) setState('failed') })
    return () => { here = false; cancelAnimationFrame(frame); ro?.disconnect(); made?.dispose(); engine.current = undefined }
  }, [])
  const failed = useRef(onFail); failed.current = onFail
  useEffect(() => { if (state === 'failed') failed.current?.() }, [state])
  useEffect(() => source.subscribe(() => engine.current?.touch()), [source])
  useEffect(() => { engine.current?.build(project, room) }, [project, room])
  useEffect(() => { engine.current?.look(view) }, [view])
  useEffect(() => { engine.current?.touch() }, [options, source])
  useEffect(() => { engine.current?.choose(edit?.chosen) }, [edit?.chosen?.id, edit?.chosen?.kind, project, room])

  const drag = useRef<{ what: Picked; from: { x: number; y: number; z: number }; grab: { x: number; y: number }; rise: number; at: { x: number; y: number }; moved: boolean }>(undefined), down = useRef<{ x: number; y: number }>(undefined)
  const press = (ev: PointerEvent) => {
    const e = engine.current, ed = edit
    down.current = { x: ev.clientX, y: ev.clientY }
    if (!e || !ed || ev.button !== 0) return
    const what = e.pick(ev.clientX, ev.clientY), from = what && ed.placeOf(what)
    if (!what || !from) return
    e.controls.enabled = false; canvas.current!.setPointerCapture(ev.pointerId); ed.choose(what)
    const grab = e.over(ev.clientX, ev.clientY, from) ?? from
    drag.current = { what, from, grab, rise: e.heightAt(ev.clientX, ev.clientY, from) ?? from.z, at: { x: ev.clientX, y: ev.clientY }, moved: false }
  }
  const go = (ev: PointerEvent) => {
    const e = engine.current, d = drag.current
    if (!e || !d || !edit || (!d.moved && Math.hypot(ev.clientX - d.at.x, ev.clientY - d.at.y) < 4)) return
    d.moved = true
    const tidy = (v: number) => Math.round(v * 20) / 20
    if (ev.shiftKey) { const h = e.heightAt(ev.clientX, ev.clientY, d.from); if (h !== undefined) edit.move(d.what, { z: Math.max(0, tidy(d.from.z + h - d.rise)) }) } else { const p = e.over(ev.clientX, ev.clientY, d.from); if (p) edit.move(d.what, { x: tidy(d.from.x + p.x - d.grab.x), y: tidy(d.from.y + p.y - d.grab.y) }) }
  }
  const release = (ev: PointerEvent) => {
    if (engine.current) engine.current.controls.enabled = true
    const p = down.current
    if (edit && !drag.current && p && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 4) edit.choose(undefined)
    drag.current = undefined
  }
  return <div className={`room-view ${edit ? 'editing' : ''}`} ref={box} data-state={state}>
    <canvas ref={canvas} role="img" aria-label={label} onPointerDownCapture={press} onPointerMove={go} onPointerUp={release} onPointerCancel={release} />
    {state === 'loading' && <p className="room-note" role="status">Setting up the room...</p>}
    {state === 'failed' && <p className="room-note" role="alert">This browser cannot show the 3D view. It needs WebGL 2, which may be switched off in the settings of the browser.</p>}
    {children}
  </div>
}
