import { useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { bodyOf } from '../../../packages/model/src/body.ts'
import { seen } from '../../../packages/model/src/extra.ts'
import { alike, takesColour } from '../../../packages/model/src/rig.ts'
import { roomOf } from '../../../packages/model/src/room.ts'
import { blackout, DARK, effectsOf, withLook, type Signal } from '../../../packages/model/src/simulate.ts'
import type { Fixture, LookFixture, Project } from './api'
import type { ViewName } from './live/engine'
import { allowFlashes } from './live/flashes'
import { BEAM } from './live/show'
import RoomView, { VIEWS, type Source } from './live/RoomView'
import { useHiddenLights } from './hidden'
import { Colour, dmxRange, fill, fixtureLabel, Icon, InGroup, Num, partsOf, Slider } from './ui'
import { FixtureWidget, glowOf, typeOf } from './widgets'

/** What a static look or an attribute cue does with its lights. A cue only has what no track of a loop can do. */
export type Kind = 'look' | 'cue'
type Part = { [K in keyof LookFixture]?: LookFixture[K] | undefined }

/** Whether the light gets no colour or level from the look or cue, so that nothing else it does could be seen. White LEDs, lasers and smoke show by themselves. */
function needsBeam(project: Project, f: Fixture, v: LookFixture) {
  if (!(f.capabilities.dimmer || takesColour(f))) return false
  if (v.colour !== undefined || v.intensity !== undefined || v.strobe !== undefined || v.position !== undefined) return v.colour === undefined
  const e = effectsOf(f, project.context, v.attributes ?? {})
  return !(e.white || e.flash || e.smoke || e.laser)
}
const shows = (project: Project, f: Fixture, v: LookFixture | undefined, hidden: ReadonlySet<string>): Signal => { const s = withLook(project, v && needsBeam(project, f, v) ? { ...DARK, colour: BEAM, level: 100 } : DARK, v); return hidden.has(f.id) ? blackout(s) : s }

/** The lights in the room, with nothing else on. */
function Room({ project, kind, values, hidden, showAll }: { project: Project; kind: Kind; values: LookFixture[]; hidden: ReadonlySet<string>; showAll: () => void }) {
  const [view, setView] = useState<ViewName>('front'), [flash, setFlash] = useState(false), options = useMemo(() => ({ flash }), [flash])
  const room = useMemo(() => roomOf(project.context, project.venue.id, project.venue.fixtures), [project]), valueOf = (f: Fixture) => values.find((x) => x.fixture === f.id)
  const source = useMemo<Source>(() => ({ running: () => true, at: () => performance.now() / 1000, beat: () => 0, signal: (f) => shows(project, f, values.find((x) => x.fixture === f.id), hidden), subscribe: () => () => {} }), [project, values, hidden])
  const plain = project.venue.fixtures.some((f) => { const v = valueOf(f); return v && !hidden.has(f.id) && needsBeam(project, f, v) }), strobes = values.some((v) => v.strobe && !hidden.has(v.fixture)), off = project.venue.fixtures.filter((f) => hidden.has(f.id)).length
  return <>
    <div className="room-box"><RoomView project={project} room={room} source={source} view={view} options={options} label={`The ${kind} in your room`}>
      <div className="live-views segments" role="group" aria-label="Look from">{VIEWS.map(([v, name, hint]) => <button key={v} title={hint} aria-pressed={view === v} onClick={() => setView(v)}>{name}</button>)}<button aria-pressed={flash} title={flash ? 'Strobes flash' : 'Strobes are shown as steady light'} onClick={async () => { if (flash || await allowFlashes()) setFlash(!flash) }}>Strobe</button></div>
    </RoomView></div>
    <small className="room-says">{!values.length ? `This ${kind} sets nothing yet. Choose lights on the left and tick what they should do.` : [strobes && !flash && 'Strobes are shown as steady light: press Strobe to see them flash.', plain && `Lights that get no colour from this ${kind} are shown with a plain, warm beam.`].filter(Boolean).join(' ')}{off > 0 && <> {off === 1 ? '1 light is' : `${off} lights are`} hidden, so dark here and in the loop editor. <button className="plain link" onClick={showAll}>Show all</button></>}</small>
  </>
}

/** What is set on a light, in a few words. */
function summary(project: Project, v: LookFixture | undefined): string {
  if (!v) return 'Nothing set'
  return [v.intensity !== undefined && `${v.intensity}%`, v.strobe !== undefined && `strobe ${v.strobe}%`, v.position && (project.venue.positions.find((p) => p.id === v.position)?.name ?? 'position'), ...Object.entries(v.attributes ?? {}).map(([a, x]) => `${a} ${x}`)].filter(Boolean).join(', ') || 'Colour'
}

/**
 * The editor of a look or cue: the lights by kind, the room, and what the chosen lights do. A whole kind can be chosen, or some of its lights.
 * Only what is changed goes to all of them; the rest stays as it is on each.
 */
export function LightEditor({ project, kind, values, change, except, children }: {
  project: Project; kind: Kind; values: LookFixture[]
  /** Gets the ids to change, and what makes the new values of a light from its old ones. */
  change: (ids: string[], edit: (old: LookFixture) => LookFixture) => void
  /** The cue on the screen, which is not named as having the same value. */
  except?: string
  /** What there is to say about the look or cue itself, under the room. */
  children: ReactNode
}) {
  const { venue, context } = project, valueOf = (f: Fixture) => values.find((v) => v.fixture === f.id), name = (f: Fixture) => fixtureLabel(f, context)
  // White, amber and UV are part of the colour on a track, so a cue leaves them out too, unless it has them already.
  const own = (f: Fixture) => f.attributes.filter((a) => kind === 'look' || !f.colourExtras?.some((x) => x.channel === a.channel)).map((a) => a.name)
  const lights = kind === 'cue' ? venue.fixtures.filter((f) => own(f).length || valueOf(f)) : venue.fixtures
  const kinds = lights.filter((f, i) => lights.findIndex((o) => alike(o, f)) === i).map((f) => lights.filter((o) => alike(o, f)))
  const titleOf = (k: Fixture[]) => (k.every((f) => name(f) === name(k[0]!)) ? name(k[0]!) : k[0]!.profile)
  const [picked, setPicked] = useState<string[]>(() => (kinds.find((k) => k.some(valueOf)) ?? kinds[0] ?? []).map((f) => f.id))
  const [hidden, setHidden] = useHiddenLights()
  const eye = (of: Fixture[], what: string) => { const off = of.every((f) => hidden.has(f.id)), text = `${off ? 'Show' : 'Hide'} ${what}`; return <button className="icon-button eye" aria-label={text} title={`${text} in the preview`} onClick={() => { const next = new Set(hidden); for (const f of of) if (off) next.delete(f.id); else next.add(f.id); setHidden(next) }}><Icon name={off ? 'eye-off' : 'eye'} /></button> }
  const chosen = lights.filter((f) => picked.includes(f.id)), first = chosen[0]
  /** Cmd, Ctrl or Shift adds a light of the same kind, or lets go of it. */
  const press = (e: MouseEvent, f: Fixture) => {
    if (!(e.metaKey || e.ctrlKey || e.shiftKey) || !first || !alike(first, f)) return setPicked([f.id])
    const next = picked.includes(f.id) ? picked.filter((id) => id !== f.id) : [...picked, f.id]
    if (next.length) setPicked(next)
  }
  const row = (f: Fixture) => { const v = valueOf(f); return <div key={f.id} className={`light-row ${hidden.has(f.id) ? 'off' : ''}`}><button className="light" aria-pressed={picked.includes(f.id)} aria-label={`${name(f)}, DMX ${dmxRange(f)}`} onClick={(e) => press(e, f)}>
    <FixtureWidget type={typeOf(f, context)} body={bodyOf(f, context)} glow={glowOf(project, f, shows(project, f, v, hidden))} />
    <span><b>{name(f)}</b><small>DMX {dmxRange(f)}</small><small className={v ? 'set' : ''}>{v?.colour && <i style={{ background: seen(v.colour, v.colourExtra) }} />}{summary(project, v)}</small></span></button>{eye([f], `${name(f)}, DMX ${dmxRange(f)}`)}</div> }
  if (!lights.length) return <div className="body"><p className="muted">No light in this venue has anything {kind === 'cue' ? 'a cue can set' : 'to set'}.</p>{children}</div>
  return (
    <div className="light-editor">
      <div className="light-list" role="group" aria-label="Lights">{kinds.map((k) => k.length === 1 ? row(k[0]!) : <div key={k[0]!.id} className="light-kind" role="group" aria-label={titleOf(k)}>
        <div className="light-row"><button className="whole" aria-pressed={k.every((f) => picked.includes(f.id))} aria-label={`All ${k.length} ${titleOf(k)}`} title={k[0]!.profile} onClick={() => setPicked(k.map((f) => f.id))}><b>{titleOf(k)}</b><small>All {k.length}</small></button>{eye(k, `all ${k.length} ${titleOf(k)}`)}</div>{k.map(row)}</div>)}
        {kinds.some((k) => k.length > 2) && <small className="room-says">Hold Cmd or Ctrl to choose several lights of a kind.</small>}</div>
      <div className="light-room"><Room project={project} kind={kind} values={values} hidden={hidden} showAll={() => { const here = new Set(venue.fixtures.map((f) => f.id)); setHidden(new Set([...hidden].filter((id) => !here.has(id)))) }} />{children}</div>
      {first && <Properties key={kinds.findIndex((k) => k.includes(first))} {...{ project, kind, values, except }} chosen={chosen} title={chosen.length > 1 ? titleOf(chosen) : name(first)} attributes={[...new Set([...own(first), ...chosen.flatMap((f) => Object.keys(valueOf(f)?.attributes ?? {}))])]} change={(edit) => change(chosen.map((f) => f.id), edit)} />}
    </div>
  )
}

/** What the chosen lights do, which are all of one kind. */
function Properties({ project, kind, values, chosen, title, attributes, change, except }: { project: Project; kind: Kind; values: LookFixture[]; chosen: Fixture[]; title: string; attributes: string[]; change: (edit: (old: LookFixture) => LookFixture) => void; except?: string | undefined }) {
  const f = chosen[0]!, c = f.capabilities, { venue } = project, all = chosen.map((x) => values.find((v) => v.fixture === x.id))
  const edit = (part: Part | ((old: LookFixture) => Part)) => change((old) => Object.fromEntries(Object.entries({ ...old, ...(typeof part === 'function' ? part(old) : part) }).filter(([, x]) => x !== undefined)) as LookFixture)
  /** One property: a tick for whether it is set, and under it how. Lights that differ say so, and the first change makes them the same. */
  const property = <T,>(text: string, get: (v: LookFixture) => T | undefined, put: (x: T | undefined) => void, initial: T, say: (x: T) => string, control: (x: T) => ReactNode) => {
    const got = all.map((v) => (v ? get(v) : undefined)), set = got.filter((x) => x !== undefined), x = set[0], some = set.length > 0 && set.length < got.length, differ = new Set(set.map((s) => JSON.stringify(s))).size > 1
    return <div className="property" key={text}><label className="check"><input type="checkbox" aria-label={text} checked={set.length === got.length} ref={(el) => { if (el) el.indeterminate = some }} onChange={() => put(set.length === got.length ? undefined : x ?? initial)} />{text}</label>
      {x !== undefined && <>{control(x)}{(some || differ) && <small className="mixed">Not the same on all: {got.map((s) => (s === undefined ? 'not set' : say(s))).join(', ')}. A change goes to all {got.length}.</small>}</>}</div>
  }
  const sameAs = (a: string, value: number) => {
    const same = venue.attributeCues.filter((q) => q.id !== except && q.settings.some((s) => s.fixture === f.id && s.attribute === a && s.value === value)).map((q) => q.name)
    return same.length > 0 && <small>Same value as {same.slice(0, 2).join(', ')}{same.length > 2 && ` and ${same.length - 2} more`}</small>
  }
  type Tint = Pick<LookFixture, 'colour' | 'colourExtra'>
  const rgb = c.colour !== 'none', none: Tint = rgb ? { colour: '#FFFFFF' } : { colour: '#000000', colourExtra: { [f.colourExtras?.[0]?.part ?? 'white']: 255 } }
  const list = attributes.map((a) => property<number>(a, (v) => v.attributes?.[a],
    // One attribute at a time, so each light keeps its other ones.
    (x) => edit((old) => { const { [a]: _o, ...rest } = old.attributes ?? {}, next = x === undefined ? rest : { ...rest, [a]: Math.round(x) }; return { attributes: Object.keys(next).length ? next : undefined } }), 0, String,
    (x) => { const put = (n: number) => edit((old) => ({ attributes: { ...old.attributes, [a]: Math.round(n) } })); return <div className="slider raw"><input type="range" aria-label={`${a} slider`} min={0} max={255} value={x} style={fill(x, 255)} onChange={(e) => put(e.target.valueAsNumber)} /><Num label={`${a} value`} value={x} min={0} max={255} onChange={put} />{sameAs(a, x)}</div> }))
  return (
    <section className="light-set" aria-label="What they do">
      <header><div><h2>{title}</h2><small>{chosen.length > 1 ? `Changes go to all ${chosen.length} lights` : `DMX ${dmxRange(f)}, only this light`}</small></div>{all.some(Boolean) && <button className="plain link" onClick={() => change((old) => ({ fixture: old.fixture }))}>Set nothing</button>}</header>
      {chosen.length === 1 && <InGroup project={project} id={f.id} />}
      {kind === 'look' && <>
        {c.dimmer && property<number>('Intensity', (v) => v.intensity, (intensity) => edit({ intensity }), 100, (x) => `${x}%`, (x) => <Slider label="Level" value={x} onChange={(intensity) => edit({ intensity })} />)}
        {takesColour(f) && property<Tint>('Colour', (v) => (v.colour === undefined ? undefined : { colour: v.colour, ...(v.colourExtra ? { colourExtra: v.colourExtra } : {}) }), (x) => edit({ colour: x?.colour, colourExtra: x?.colourExtra }), none, (x) => x.colour!, (x) => <Colour label="Light colour" value={x.colour!} extra={x.colourExtra} parts={partsOf(project, chosen)} rgb={rgb} fixture={f} onChange={(colour, colourExtra) => edit({ colour, colourExtra })} />)}
        {c.strobe && property<number>('Strobe', (v) => v.strobe, (strobe) => edit({ strobe }), 50, (x) => `${x}%`, (x) => <Slider label="Speed" value={x} onChange={(strobe) => edit({ strobe })} />)}
        {c.position && venue.positions.length > 0 && property<string>('Position', (v) => v.position, (position) => edit({ position }), venue.positions[0]!.id, (x) => venue.positions.find((p) => p.id === x)?.name ?? x, (x) => <select aria-label="Aim" value={x} onChange={(e) => edit({ position: e.target.value })}>{venue.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>)}
        {list.length > 0 && <h3>Other attributes</h3>}</>}
      {list}
      {list.length > 0 && <p className="muted">These are raw DMX values, 0 to 255. The fixture's manual says what each number does.</p>}
    </section>
  )
}
