import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from 'react'
import { carries, evenTurn, holderOf, nearHolder, newObject, OBJECT_COLOURS, OBJECTS, placesOf, putLight, roomOf, spotsOf, stackLight, type ObjectKind, type Room, type RoomObject, type Shift } from '../../../../packages/model/src/room.ts'
import { headSetup, poseOf } from '../../../../packages/model/src/direction.ts'
import { contextOf, roomContext } from '../../../../packages/model/src/context.ts'
import { landing, roomText } from '../../../../packages/model/src/room-text.ts'
import { AiContextField } from '../ai-context'
import type { AiContext, Project } from '../api'
import { KindMark, tone as toneStyle } from '../marks'
import { barBeat } from '../editor/model'
import RoomView, { OPTIONS, VIEWS, type Moved } from '../live/RoomView'
import type { Options, Picked, ViewName } from '../live/engine'
import { allowFlashes } from '../live/flashes'
import { LiveShow } from '../live/show'
import { fill, fixtureLabel, Icon, Menu, Num, Thumb, useUnsaved, type ScreenProps } from '../ui'

const OBJECT_NAMES: Record<ObjectKind, string> = { booth: 'DJ booth', stage: 'Stage', truss: 'Truss', 't-stand': 'T-stand', speaker: 'Speaker', table: 'Table', bar: 'Bar', screen: 'Screen', wall: 'Wall', pillar: 'Pillar', crowd: 'People' }
const KEPT = 'ssd-live-options'
const remembered = (): Partial<Options> => { try { const { haze, daylight, crowd } = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Partial<Options>; return { ...(haze === undefined ? {} : { haze }), ...(daylight === undefined ? {} : { daylight }), ...(crowd === undefined ? {} : { crowd }) } } catch { return {} } }

const opposite = (m: 'hanging' | 'standing') => (m === 'standing' ? 'hanging' as const : 'standing' as const), sideOf = (n: AiContext, id: string) => n.fixtures[id]?.mount ?? 'hanging'

export function Live({ project, save, item }: ScreenProps & { item: string | undefined }) {
  const [show] = useState(() => new LiveShow(project)), [view, setView] = useState<{ name: ViewName }>({ name: 'front' }), [options, setOptions] = useState<Options>(() => ({ ...OPTIONS, ...remembered(), flash: false })), [arranging, setArranging] = useState(false), [list, setList] = useState<'loops' | 'looks' | 'positions'>(() => (project.venue.positions.some((p) => p.id === item) ? 'positions' : 'loops'))
  const [context, setContext] = useState<AiContext>(project.context), dirty = JSON.stringify(context) !== JSON.stringify(project.context), [chosen, setChosen] = useState<Picked>(), [step, setStep] = useState(0.05)
  useUnsaved(dirty); useSyncExternalStore(show.subscribe, show.stamp)
  const venue = project.venue, shown = useMemo(() => ({ ...project, context }), [project, context]), room = useMemo(() => roomOf(context, venue.id, venue.fixtures), [context, venue])
  useEffect(() => { show.use(shown) }, [show, shown])
  useEffect(() => () => show.stop(), [show])
  useEffect(() => { const l = project.autoloops.find((x) => x.id === item); if (l) show.choose(l); else if (project.venue.positions.some((p) => p.id === item)) show.point(item) }, [show, item])
  useEffect(() => { localStorage.setItem(KEPT, JSON.stringify(options)) }, [options])
  const keys = useRef((_e: KeyboardEvent) => {})
  keys.current = (e) => {
    if ((e.target as HTMLElement).closest('input, textarea, select, dialog') || e.metaKey || e.ctrlKey) return
    if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); show.toggle() }
    if (arranging && chosen && e.key.startsWith('Arrow')) { e.preventDefault(); const far = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -step : step; nudge(chosen, e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? { x: far } : e.shiftKey ? { z: -far } : { y: far }) }
    if (arranging && chosen?.kind === 'object' && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); drop(chosen.id) }
    if (e.key === 'Escape') setChosen(undefined)
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  // ---- Arranging
  const places = useMemo(() => placesOf(venue.fixtures, context, room), [venue, context, room])
  const setRoom = (next: Partial<Room>) => setContext((n) => ({ ...n, rooms: { ...n.rooms, [venue.id]: { ...roomOf(n, venue.id, venue.fixtures), ...next } } }))
  const setObject = (id: string, part: object) => setRoom({ objects: room.objects.map((o) => (o.id === id ? { ...o, ...part } : o)) })
  const setLight = (id: string, part: AiContext['fixtures'][string]) => setContext((n) => ({ ...n, fixtures: { ...n.fixtures, [id]: { ...n.fixtures[id], ...part } } }))
  /** Takes it off when there is no `to`; it then goes to `at`, or to a free spot in front of where it was. */
  const putOn = (id: string, to: string | undefined, index?: number, at?: object) => setContext((n) => {
    const fixtures = venue.fixtures, r = roomOf(n, venue.id, fixtures), next = putLight(r, id, to, fixtures, n, index), { place, ...rest } = n.fixtures[id] ?? {}, now = placesOf(fixtures, n, r), { z, turn, tilt } = now.get(id)!, same = to !== undefined && holderOf(r, id)?.id === to
    let { x, y } = now.get(id)!
    if (!to && !at) { y = Math.round((y + 0.7) * 100) / 100; for (let i = 0; i < 100 && [...now].some(([k, o]) => k !== id && Math.hypot(o.x - x, o.y - y) < 0.5); i++) x = Math.round((x < 49 ? x + 0.55 : -49) * 100) / 100 }
    const kept = to ? (same && place ? { place } : {}) : { place: { x, y, z, ...(fixtures.find((f) => f.id === id)!.capabilities.position ? {} : { turn, tilt }), ...at } }
    return { ...n, rooms: { ...n.rooms, [venue.id]: next }, fixtures: { ...n.fixtures, [id]: { ...rest, ...kept } } }
  })
  /** Under the bar or on top of it. Of two that share a spot, the other one changes sides. */
  const setMount = (id: string, mount: 'hanging' | 'standing') => setContext((n) => {
    const r = roomOf(n, venue.id, venue.fixtures), on = holderOf(r, id), other = on && spotsOf(on).find((x) => x.includes(id))!.find((x) => x !== id)
    return { ...n, rooms: { ...n.rooms, [venue.id]: r }, fixtures: { ...n.fixtures, [id]: { ...n.fixtures[id], mount }, ...(other ? { [other]: { ...n.fixtures[other], mount: opposite(mount) } } : {}) } }
  })
  /** Right above the other light, or below it when that one is on top. */
  const stack = (id: string, host: string) => setContext((n) => { const { place: _p, ...rest } = n.fixtures[id] ?? {}; return { ...n, rooms: { ...n.rooms, [venue.id]: stackLight(roomOf(n, venue.id, venue.fixtures), id, host, venue.fixtures, n) }, fixtures: { ...n.fixtures, [host]: { ...n.fixtures[host], mount: sideOf(n, host) }, [id]: { ...rest, mount: opposite(sideOf(n, host)) } } } })
  const placeOf = (p: Picked) => (p.kind === 'light' ? places.get(p.id) : room.objects.find((o) => o.id === p.id))
  const inside = (m: Moved): Moved => { const c = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)); return { ...(m.x === undefined ? {} : { x: c(m.x, -50, 50) }), ...(m.y === undefined ? {} : { y: c(m.y, -20, 100) }), ...(m.z === undefined ? {} : { z: c(m.z, 0, 30) }) } }
  const setPlace = (id: string, part: { turn?: number; tilt?: number } & Moved) => { const { x, y, z, turn, tilt } = places.get(id)!, moves = venue.fixtures.find((f) => f.id === id)!.capabilities.position, on = holderOf(room, id), all = { x, y, z, ...(moves ? {} : { turn, tilt }), ...part }; setLight(id, { place: { ...all, ...(on && all.turn !== undefined ? { turn: evenTurn(all.turn - (on.turn ?? 0)) } : {}) } }) }
  const move = (p: Picked, to: Moved) => { if (p.kind === 'object') return setObject(p.id, inside(to))
    const on = holderOf(room, p.id), at = { ...places.get(p.id)!, ...inside(to) }, near = nearHolder(room, at)
    // Along the bar changes the order, up or down the side of the bar; away from it takes the light off, and near one puts it on.
    if (to.z !== undefined) { if (!on) setPlace(p.id, inside(to)); else { const side = to.z > (on.kind === 'truss' ? on.z + Math.max(on.height, on.depth) / 2 : on.z + on.height) ? 'standing' : 'hanging'; if (side !== sideOf(context, p.id)) setMount(p.id, side) } } else if (near) { const bar = room.objects.find((o) => o.id === near.id)!, spots = seats(bar), n = spots.length + (on === bar ? 0 : 1), index = Math.min(n - 1, Math.max(0, Math.floor(near.along * n))); if (on !== bar || spotAt(bar, p.id) !== index) putOn(p.id, near.id, index) }
    else if (on) putOn(p.id, undefined, undefined, inside(to)); else setPlace(p.id, inside(to))
  }
  /** Bit by bit from where it is. On a bar x is along it, y to its front and z up. */
  const nudge = (p: Picked, by: Moved) => {
    const at = placeOf(p), on = p.kind === 'light' ? holderOf(room, p.id) : undefined, sum = (a = 0, b = 0) => Math.round((a + b) * 1000) / 1000
    if (on) { const s = on.shifts?.[p.id]; setShift(on, p.id, { along: sum(s?.along, by.x), out: sum(s?.out, by.y), up: sum(s?.up, by.z) }) }
    else if (at) { const to = inside({ ...(by.x ? { x: sum(at.x, by.x) } : {}), ...(by.y ? { y: sum(at.y, by.y) } : {}), ...(by.z ? { z: sum(at.z, by.z) } : {}) }); if (p.kind === 'light') setPlace(p.id, to); else setObject(p.id, to) }
  }
  const setShift = (on: RoomObject, id: string, s: Shift) => {
    const { [id]: _old, ...others } = on.shifts ?? {}, most = { along: 30, out: 5, up: 5 }, next = Object.fromEntries((['along', 'out', 'up'] as const).filter((k) => s[k]).map((k) => [k, Math.min(most[k], Math.max(-most[k], s[k]!))]))
    setObject(on.id, { shifts: Object.keys(next).length ? { ...others, [id]: next } : others })
  }
  const seats = (o: RoomObject) => spotsOf(o).map((x) => x.filter((id) => places.has(id))).filter((x) => x.length), spotAt = (o: RoomObject, id: string) => seats(o).findIndex((x) => x.includes(id))
  const drop = (id: string) => { setRoom({ objects: room.objects.filter((o) => o.id !== id) }); setChosen(undefined) }
  const add = (kind: ObjectKind) => { let n = 1; while (room.objects.some((o) => o.id === `${kind}-${n}`)) n++; const o = newObject(kind, `${kind}-${n}`, 0, Math.min(3, room.depth / 2)); setRoom({ objects: [...room.objects, o] }); setChosen({ kind: 'object', id: o.id }) }
  const arrange = (on: boolean) => { setArranging(on); setChosen(undefined); if (on) setView({ name: 'side' }) }

  const pointed = venue.positions.find((p) => p.id === show.position)
  const set = (part: Partial<Options>) => setOptions((o) => ({ ...o, ...part }))
  return (
    <main className="view live">
      <header className="toolbar"><h1>{arranging ? 'Arrange the room' : 'Live show'}</h1><p className="muted">{arranging ? 'Drag things where they stand; Shift changes the height. Lights move with the truss or T-stand they are on' : 'Play loops, looks and positions in your room, before the real lights do'}</p>{dirty && <span className="tag">Not saved</span>}<span className="grow" />
        {arranging ? <><button onClick={() => { setContext(project.context); arrange(false) }}>{dirty ? 'Discard' : 'Close'}</button><button className="primary" disabled={!dirty} onClick={async () => { const done = await save({ context }, { keep: true }); if (done) setContext(done.project.context) }}>Save</button></> : <button onClick={() => arrange(true)}><Icon name="positions" />Arrange the room</button>}</header>
      <div className="with-side">
        <div className="live-stage">
          <RoomView project={shown} room={room} source={show} options={arranging ? { ...options, daylight: Math.max(0.55, options.daylight), haze: Math.min(0.25, options.haze) } : options} view={view.name} {...(arranging ? { edit: { chosen, choose: setChosen, placeOf, move } } : {})}>
            <div className="live-views segments" role="group" aria-label="Look from">{VIEWS.map(([v, name, hint]) => <button key={v} title={hint} aria-pressed={view.name === v} onClick={() => setView({ name: v })}>{name}</button>)}</div>
            {pointed && <div className="live-position" role="status"><KindMark kind="positions" style={toneStyle(project, 'positions', pointed.id)} /><b>{pointed.name}</b><button className="icon-button" aria-label="Stop showing this position" onClick={() => show.point(undefined)}><Icon name="close" /></button></div>}
          </RoomView>
          <Transport show={show} />
        </div>
        <aside>{arranging ? <Arrange shown={shown} saved={project} {...{ venue, context, room, places, chosen, setChosen, setRoom, setObject, setPlace, setLight, putOn, setMount, stack, seats, drop, add, step, setStep, nudge, setShift }} /> : <section className="live-side">
          <div className="segments" role="group" aria-label="What to play">{([['loops', 'Autoloops'], ['looks', 'Static looks'], ['positions', 'Positions']] as const).map(([v, t]) => <button key={v} aria-pressed={list === v} onClick={() => setList(v)}>{t}{v === 'looks' && show.looks.length > 0 && <em> {show.looks.length} on</em>}</button>)}</div>
          {list === 'loops' ? <Loops show={show} project={project} /> : list === 'looks' ? <LooksOn show={show} project={project} /> : <Positions show={show} project={shown} room={room} places={places} />}
          <details className="live-settings"><summary>Haze, room light and strobes</summary>
            <Dial label="Haze in the air" value={options.haze} set={(haze) => set({ haze })} /><Dial label="Light in the room" value={options.daylight} set={(daylight) => set({ daylight })} />
            <label className="check"><input type="checkbox" checked={options.crowd} onChange={(e) => set({ crowd: e.target.checked })} />Show people</label>
            <label className="check"><input type="checkbox" checked={options.flash} onChange={async (e) => { const on = e.target.checked; if (!on || await allowFlashes()) set({ flash: on }) }} />Show strobes as real flashes</label>
            <small>{options.flash ? 'Strobes flash roughly as fast as the real lights.' : 'Strobes are shown as steady, dimmer light.'}</small>
          </details>
          <p className="muted fine">An estimate: brightness, gobo pictures, built-in programs and how wide movements are drawn depend on what is known about your lights. Describe them on the Venue page to bring it closer.</p>
        </section>}</aside>
      </div>
    </main>
  )
}
const Dial = ({ label, value, set }: { label: string; value: number; set: (v: number) => void }) => <label className="field"><span>{label}</span><input type="range" min={0} max={100} value={Math.round(value * 100)} style={fill(value, 1)} onChange={(e) => set(e.target.valueAsNumber / 100)} /></label>

function Transport({ show }: { show: LiveShow }) {
  const l = show.loop
  return <div className="transport">
    <button className={`icon-button play ${show.playing ? 'on' : ''}`} aria-label={show.playing ? 'Stop' : 'Play'} title="Play or stop (Space)" disabled={!l} onClick={() => show.toggle()}><Icon name={show.playing ? 'stop' : 'play'} /></button>
    <div className="now"><b>{l?.name ?? 'Choose what to play'}</b><small>{show.next ? `Next: ${show.next.name}` : l ? `${l.lengthBeats / 4} bars` : show.position ? 'Nothing plays' : 'Everything is dark'}</small></div>
    {l && <Progress show={show} />}
    <label className="inline">BPM<input type="number" aria-label="BPM" min={40} max={220} key={show.bpm} defaultValue={show.bpm} onBlur={(e) => { const v = e.target.valueAsNumber; if (v >= 40 && v <= 220) show.set({ bpm: v }); else e.target.value = String(show.bpm) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
    <button onClick={() => show.tap()} title="Press on every beat of the music">Tap</button>
    <button aria-pressed={show.onward} title="At the end of a loop, go on with the next one in its bank" onClick={() => show.set({ onward: !show.onward })}>Play the bank</button>
    <button aria-pressed={show.onBar} title="Another loop starts at the end of the bar instead of at once" onClick={() => show.set({ onBar: !show.onBar })}>On the bar</button>
  </div>
}
/** Follows the time by itself, so the rest is not drawn again. */
function Progress({ show }: { show: LiveShow }) {
  const beat = useSyncExternalStore(show.subscribe, () => Math.floor(show.beat() * 8) / 8), l = show.loop!
  const go = (e: PointerEvent<HTMLElement>) => { const b = e.currentTarget.getBoundingClientRect(); show.seek(((e.clientX - b.left) / b.width) * l.lengthBeats) }
  return <div className="progress"><code>{barBeat(beat).split('.').slice(0, 2).join('.')}</code><span className="track" role="slider" aria-label="Place in the loop" aria-valuemin={0} aria-valuemax={l.lengthBeats} aria-valuenow={Math.floor(beat)} aria-valuetext={`Bar ${barBeat(Math.floor(beat))}`} tabIndex={0} onPointerDown={go} onPointerMove={(e) => { if (e.buttons & 1) go(e) }} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 4 : e.key === 'ArrowLeft' ? -4 : 0; if (d) { e.preventDefault(); e.stopPropagation(); show.seek(show.beat() + d) } }} style={{ '--at': `${(beat / l.lengthBeats) * 100}%` } as CSSProperties}><Thumb loop={l} /></span></div>
}
function Loops({ show, project }: { show: LiveShow; project: ScreenProps['project'] }) {
  const banks = project.banks.banks, [at, setAt] = useState(() => Math.max(0, banks.findIndex((b) => show.loop && b.loops.includes(show.loop.id)))), all = useMemo(() => new Map(project.autoloops.map((l) => [l.id, l])), [project])
  return <><div className="tabs">{banks.map((b, i) => <button key={b.number} aria-pressed={i === at} title={b.name} onClick={() => setAt(i)}>{b.name}</button>)}</div>
    <div className="cueing">{banks[at]?.loops.map((id) => { const l = all.get(id); return l && <button key={id} aria-pressed={show.loop === l} className={show.next === l ? 'next' : ''} title={l.about?.context} onClick={() => show.choose(l)}><b>{l.name}</b><Thumb loop={l} /></button> })}</div></>
}
function LooksOn({ show, project }: { show: LiveShow; project: ScreenProps['project'] }) {
  const looks = project.staticLooks.filter((l) => l.fixtures.length)
  return <><div className="row between"><small>Looks lie over the loop and take over only what they set.</small>{show.looks.length > 0 && <button className="plain link" onClick={() => show.looks.forEach((id) => show.hold(id, false))}>All off</button>}</div>
    <div className="cueing">{looks.map((l) => { const on = show.looks.includes(l.id); return <button key={l.id} aria-pressed={on} title={l.about?.context} onClick={() => show.hold(l.id, !on)}><b>{l.name}</b><small>{l.fixtures.length} {l.fixtures.length === 1 ? 'light' : 'lights'}</small></button> })}</div>{!looks.length && <p className="hint">No static looks yet.</p>}</>
}

/** Every position, and what the beams of the chosen one meet in the room as it is on the screen. */
function Positions({ show, project, room, places }: { show: LiveShow; project: Project; room: Room; places: ReturnType<typeof placesOf> }) {
  const { venue, context } = project, heads = venue.fixtures.filter((f) => f.capabilities.position), aimed = (p: Project['venue']['positions'][number]) => heads.flatMap((f) => { const a = p.aim.find((x) => x.fixture === f.id); return a ? [{ f, a }] : [] }), on = venue.positions.find((p) => p.id === show.position)
  const meets = (id: string, aim: { pan: number; tilt: number }) => { const hit = landing(room, places.get(id)!, poseOf(headSetup(venue, context, id), aim)), o = room.objects.find((x) => x.id === hit?.id); return o ? o.name || OBJECT_NAMES[o.kind] : hit?.on ?? 'the open air' }
  if (!heads.length) return <p className="hint">This venue has no moving heads.</p>
  return <><div className="row between"><small>The moving heads turn there with a plain beam. Other lights go on as they are.</small>{on && <a className="button" href={`${location.hash.split('/')[0]}/positions/${on.id}`}>Edit</a>}</div>
    <div className="cueing">{venue.positions.map((p) => { const n = aimed(p).length; return <button key={p.id} aria-pressed={p === on} disabled={!n} title={context.positions[p.id]} onClick={() => show.point(p === on ? undefined : p.id)}><b><KindMark kind="positions" style={toneStyle(project, 'positions', p.id)} />{p.name}</b><small>{n ? `${n} ${n === 1 ? 'head' : 'heads'}` : 'not set here'}</small></button> })}</div>{!venue.positions.length && <p className="hint">No positions yet.</p>}
    {on && <ul className="beam-hits" aria-label="What the beams meet">{aimed(on).map(({ f, a }) => <li key={f.id}><span>{fixtureLabel(f, context)}, DMX {f.dmx.start}</span><b>{meets(f.id, a)}</b></li>)}</ul>}</>
}

interface ArrangeProps {
  /** As it is on the screen, and as it was saved. */ shown: Project; saved: Project
  venue: ScreenProps['project']['venue']; context: AiContext; room: Room; places: ReturnType<typeof placesOf>; chosen: Picked | undefined; setChosen: (p: Picked | undefined) => void; setRoom: (r: Partial<Room>) => void; setObject: (id: string, part: object) => void
  setPlace: (id: string, part: object) => void; setLight: (id: string, part: AiContext['fixtures'][string]) => void; putOn: (light: string, to: string | undefined, index?: number) => void; setMount: (id: string, m: 'hanging' | 'standing') => void; stack: (id: string, host: string) => void; seats: (o: RoomObject) => string[][]; drop: (id: string) => void; add: (k: ObjectKind) => void
  step: number; setStep: (v: number) => void; nudge: (p: Picked, by: Moved) => void; setShift: (on: RoomObject, id: string, s: Shift) => void
}
function Arrange({ shown, saved, venue, context, room, places, chosen, setChosen, setRoom, setObject, setPlace, setLight, putOn, setMount, stack, seats, drop, add, step, setStep, nudge, setShift }: ArrangeProps) {
  const [dragged, setDragged] = useState<string>(), holders = room.objects.filter(carries), called = (o: RoomObject) => { const same = room.objects.filter((x) => x.kind === o.kind); return o.name || `${OBJECT_NAMES[o.kind]}${same.length > 1 ? ` ${same.indexOf(o) + 1}` : ''}` }, nameOf = (id: string) => { const f = venue.fixtures.find((x) => x.id === id); if (!f) return id; const name = fixtureLabel(f, context); return venue.fixtures.some((x) => x !== f && fixtureLabel(x, context) === name) ? `${name}, DMX ${f.dmx.start}` : name }
  const light = chosen?.kind === 'light' ? venue.fixtures.find((f) => f.id === chosen.id) : undefined, thing = chosen?.kind === 'object' ? room.objects.find((o) => o.id === chosen.id) : undefined, at = light && places.get(light.id), on = light && holderOf(room, light.id), i1 = on ? seats(on).findIndex((x) => x.includes(light.id)) : -1, spot1 = on && seats(on)[i1], mate = spot1?.find((x) => x !== light!.id), head = light?.capabilities.position ? headSetup(venue, context, light.id) : undefined
  const back = <button className="icon-button" aria-label="Done with this one" onClick={() => setChosen(undefined)}><Icon name="close" /></button>
  const pad = (bar = false) => <div className="field"><span>Move bit by bit</span><div className="nudge" role="group" aria-label="Move bit by bit">
    {([['Left', { x: -step }], ['Right', { x: step }], ['Back', { y: -step }], [bar ? 'Front' : 'Nearer', { y: step }], ['Down', { z: -step }], ['Up', { z: step }]] as [string, Moved][]).map(([t, by]) => <button key={t} aria-label={`${t} by ${Math.round(step * 100)} cm`} onClick={() => nudge(chosen!, by)}>{t}</button>)}
    <select aria-label="Size of a step" value={step} onChange={(e) => setStep(Number(e.target.value))}>{[0.01, 0.02, 0.05, 0.1, 0.25, 0.5].map((v) => <option key={v} value={v}>Steps of {Math.round(v * 100)} cm</option>)}</select></div><small>Or with the arrow keys; with Shift, up and down.</small></div>
  const spot = (v: { x: number; y: number; z: number }, set: (part: object) => void, high: string) => <>{pad()}<div className="pair"><Num label="Right of the middle" unit="m" value={v.x} min={-50} max={50} step={0.01} onChange={(x) => set({ x })} /><Num label="From the back wall" unit="m" value={v.y} min={-20} max={100} step={0.01} onChange={(y) => set({ y })} /></div><Num label={high} unit="m" value={v.z} min={0} max={30} step={0.01} onChange={(z) => set({ z })} /></>
  if (light && at) return <section className="panel" key={light.id}><header><h2>{nameOf(light.id)}</h2>{back}</header>
    <label className="field"><span>Where it is</span><select value={on?.id ?? ''} onChange={(e) => putOn(light.id, e.target.value || undefined)}><option value="">On its own</option>{holders.map((o) => <option key={o.id} value={o.id}>On: {called(o)}</option>)}</select></label>
    {on && spot1 ? <><div className="row between"><small>Spot {i1 + 1} of {seats(on).length} from the left</small><span className="row"><button disabled={i1 === 0} onClick={() => putOn(spot1[0]!, on.id, i1 - 1)}>Move left</button><button disabled={i1 === seats(on).length - 1} onClick={() => putOn(spot1[0]!, on.id, i1 + 1)}>Move right</button></span></div>
      <div className="field"><span>Side of the bar</span><div className="segments two" role="group" aria-label="Side of the bar">{([['standing', 'On top'], ['hanging', 'Under it']] as const).map(([v, t]) => <button key={v} aria-pressed={sideOf(context, light.id) === v} onClick={() => setMount(light.id, v)}>{t}</button>)}</div></div>
      <label className="field"><span>Shares its spot with</span><select value={mate ?? ''} onChange={(e) => (e.target.value ? stack(light.id, e.target.value) : putOn(light.id, on.id, i1 + 1))}><option value="">No other light</option>{seats(on).filter((x) => x.length === 1 && x[0] !== light.id || x.includes(light.id) && x.length > 1).map((x) => x.find((id) => id !== light.id)!).map((id) => <option key={id} value={id}>{id === mate ? (sideOf(context, id) === 'standing' ? 'Under: ' : 'Above: ') : sideOf(context, id) === 'standing' ? 'Put under: ' : 'Put above: '}{nameOf(id)}</option>)}</select></label>
      {pad(true)}
      <div className="three">{([['along', 'To the right', 30], ['out', 'To the front', 5], ['up', 'Up', 5]] as const).map(([k, t, most]) => <Num key={k} label={t} unit="m" value={on.shifts?.[light.id]?.[k] ?? 0} min={-most} max={most} step={0.01} onChange={(v) => setShift(on, light.id, { ...on.shifts?.[light.id], [k]: v })} />)}</div>
      {on.shifts?.[light.id] && <button className="plain link" onClick={() => setShift(on, light.id, {})}>Back to its even spot</button>}
      <p className="muted">Counted from its even spot on the bar; below 0 is the other way.{mate && spot1[0] === light.id ? ` ${nameOf(mate)} comes along.` : ''}</p></> : spot(at, (p) => setPlace(light.id, p), 'Height')}
    {head ? <>{!on && <div className="field"><span>How it is mounted</span><div className="segments two" role="group" aria-label="How it is mounted">{([['hanging', 'Upside down'], ['standing', 'Right side up']] as const).map(([v, t]) => <button key={v} aria-pressed={head.mount === v} onClick={() => setMount(light.id, v)}>{t}</button>)}</div></div>}
      <div className="row wrap"><button onClick={() => setLight(light.id, { frontPan: Math.round(((((head.frontPan / 100) * head.panRange + 90) % 360) / head.panRange) * 10000) / 100 })}>Turn a quarter</button><button aria-pressed={head.panReversed} onClick={() => setLight(light.id, { panReversed: !head.panReversed })}>Swap left and right</button></div><p className="muted">If a position points the wrong way here but right on the real light, correct it with these. It moves no real light.</p></>
      : <div className="pair"><Num label="Turned right" unit="°" value={at.turn} min={-180} max={180} step={1} onChange={(turn) => setPlace(light.id, { turn })} /><Num label="Tilted up" unit="°" value={at.tilt} min={-90} max={90} step={1} onChange={(tilt) => setPlace(light.id, { tilt })} /></div>}
    <p className="muted">Left and right are as seen by the audience, looking at the lights.</p></section>
  if (thing) return <section className="panel" key={thing.id}><header><h2>{called(thing)}</h2>{back}</header>
    {carries(thing) && <><h3>Lights on it, left to right</h3>
      <ol className="arrange-list held" aria-label="Lights on it">{seats(thing).flatMap((pair, i, list) => pair.map((id, k) => <li key={id} draggable className={`${dragged === id ? 'dragging' : ''} ${k ? 'second' : ''}`} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', nameOf(id)); setDragged(id) }} onDragEnd={() => setDragged(undefined)} onDragOver={(e) => { if (dragged) e.preventDefault() }} onDrop={(e) => { e.preventDefault(); if (dragged && dragged !== id) putOn(dragged, thing.id, i); setDragged(undefined) }}>
        <button className="plain" onClick={() => setChosen({ kind: 'light', id })}><b>{nameOf(id)}</b></button>
        <button className="plain side" title="Change the side of the bar" aria-label={`${nameOf(id)} is ${sideOf(context, id) === 'standing' ? 'on top' : 'under the bar'}, change`} onClick={() => setMount(id, opposite(sideOf(context, id)))}>{sideOf(context, id) === 'standing' ? 'on top' : 'under'}</button>
        {!k && <><button className="icon-button up" title="Move left" aria-label={`Move ${nameOf(id)} left`} disabled={i === 0} onClick={() => putOn(id, thing.id, i - 1)}><Icon name="chevron" /></button><button className="icon-button down" title="Move right" aria-label={`Move ${nameOf(id)} right`} disabled={i === list.length - 1} onClick={() => putOn(id, thing.id, i + 1)}><Icon name="chevron" /></button></>}<button className="icon-button" title="Take it off" aria-label={`Take ${nameOf(id)} off`} onClick={() => putOn(id, undefined)}><Icon name="close" /></button></li>))}</ol>
      {seats(thing).length ? <p className="muted">Click a light to move it along the bar, or to put it right above or below another one.</p> : <p className="hint">Nothing on it yet. Choose lights below.</p>}
      {venue.fixtures.some((f) => holderOf(room, f.id) !== thing) && <><div className="row between"><h3>Put on it</h3><button className="plain link" onClick={() => venue.fixtures.filter((f) => holderOf(room, f.id) !== thing).forEach((f) => putOn(f.id, thing.id))}>All of them</button></div>
        <ul className="arrange-list" aria-label="Put on it">{venue.fixtures.filter((f) => holderOf(room, f.id) !== thing).map((f) => { const o = holderOf(room, f.id); return <li key={f.id}><button className="plain" onClick={() => putOn(f.id, thing.id)}><b>{nameOf(f.id)}</b><small>{o ? `now on ${called(o)}` : 'on its own'}</small></button></li> })}</ul></>}
      <label className="field"><span>Name</span><input maxLength={64} placeholder={OBJECT_NAMES[thing.kind]} value={thing.name ?? ''} onChange={(e) => setObject(thing.id, { name: e.target.value || undefined })} /></label></>}
    {spot(thing, (p) => setObject(thing.id, p), 'Height of its underside')}
    <div className="pair"><Num label="Width" unit="m" value={thing.width} min={0.05} max={60} step={0.1} onChange={(width) => setObject(thing.id, { width })} /><Num label="Depth" unit="m" value={thing.depth} min={0.05} max={60} step={0.1} onChange={(depth) => setObject(thing.id, { depth })} /></div>
    <div className="pair"><Num label="Tall" unit="m" value={thing.height} min={0.05} max={30} step={0.1} onChange={(height) => setObject(thing.id, { height })} /><Num label="Turned" unit="°" value={thing.turn ?? 0} min={-180} max={180} step={1} onChange={(turn) => setObject(thing.id, { turn })} /></div>
    <div className="field"><span>Colour</span><span className="row"><input type="color" aria-label="Colour" value={(thing.colour ?? OBJECT_COLOURS[thing.kind]).toLowerCase()} onChange={(e) => setObject(thing.id, { colour: e.target.value.toUpperCase() })} />{thing.colour ? <button className="plain link" onClick={() => setObject(thing.id, { colour: undefined })}>Back to the usual colour</button> : <small>The usual one</small>}</span></div>
    <AiContextField label="AI Context" value={thing.context ?? ''} placeholder={thing.kind === 'crowd' ? 'Guests sit here until ten. Nothing in their faces.' : 'What to keep in mind about it'} onChange={(v) => setObject(thing.id, { context: v || undefined })} hint="Agents read this with where it is and how big it is. It is never sent to SoundSwitch." />
    <button className="danger" onClick={() => drop(thing.id)}><Icon name="trash" />Remove</button></section>
  return <section className="panel"><header><h2>The room</h2><Menu label="Add something to the room" text="Add">{OBJECTS.map((k) => <button key={k} onClick={() => add(k)}>{OBJECT_NAMES[k]}</button>)}</Menu></header>
    <div className="pair"><Num label="Room width" unit="m" value={room.width} min={2} max={60} step={0.5} onChange={(width) => setRoom({ width })} /><Num label="Room depth" unit="m" value={room.depth} min={2} max={80} step={0.5} onChange={(depth) => setRoom({ depth })} /></div>
    <Num label="Ceiling height" unit="m" value={room.height} min={2} max={25} step={0.1} onChange={(height) => setRoom({ height })} /><label className="check"><input type="checkbox" checked={!!room.open} onChange={(e) => setRoom({ open: e.target.checked })} />Outdoors, without walls and ceiling</label>
    <AiContextField about={roomContext(venue.id)} label="AI Context of the room" value={room.context ?? ''} edited={contextOf(shown, roomContext(venue.id)) !== contextOf(saved, roomContext(venue.id))} placeholder="The white wall on the left takes light well. Keep beams off the mirror behind the bar." onChange={(v) => setRoom({ context: v || undefined })} hint="What to take into consideration in this room. Agents read it with where everything is and how far apart." />
    <details className="told"><summary>What agents are told about this room</summary><pre>{roomText(shown, venue.id).join('\n')}</pre></details>
    <h3>Lights</h3><ul className="arrange-list">{venue.fixtures.map((f) => <li key={f.id}><button className="plain" onClick={() => setChosen({ kind: 'light', id: f.id })}><b>{nameOf(f.id)}</b><small>{holderOf(room, f.id) ? `on ${called(holderOf(room, f.id)!)}` : context.fixtures[f.id]?.place ? 'on its own' : 'place assumed'}</small></button></li>)}</ul>
    <h3>Things</h3><ul className="arrange-list">{room.objects.map((o) => <li key={o.id}><button className="plain" onClick={() => setChosen({ kind: 'object', id: o.id })}><b>{called(o)}</b><small>{carries(o) ? `${seats(o).flat().length} ${seats(o).flat().length === 1 ? 'light' : 'lights'}` : `${o.width} x ${o.depth} m`}</small></button></li>)}</ul></section>
}
