import { useMemo, useState } from 'react'
import { bodyOf } from '../../../packages/model/src/body.ts'
import { alike, takesColour } from '../../../packages/model/src/rig.ts'
import { roomOf } from '../../../packages/model/src/room.ts'
import { DARK, withLook, type Signal } from '../../../packages/model/src/simulate.ts'
import type { Fixture, LookFixture, Project } from './api'
import { useSelection } from './bulk'
import { BEAM } from './live/show'
import RoomView, { type Source } from './live/RoomView'
import { Colour, dmxRange, fill, fixtureLabel, InGroup, Num, partsOf, Slider } from './ui'
import { FixtureWidget, glowOf, typeOf } from './widgets'

/** What a static look or an attribute cue does with its lights. A cue only has their attributes. */
export type Kind = 'look' | 'cue'
type Part = { [K in keyof LookFixture]?: LookFixture[K] | undefined }

/** What a light shows. A look is all there is; a cue has no light of its own, so a plain beam makes its gobos and patterns visible. */
const shows = (project: Project, kind: Kind, f: Fixture, v: LookFixture | undefined): Signal =>
  withLook(project, kind === 'cue' && v && (f.capabilities.dimmer || takesColour(f)) ? { ...DARK, colour: BEAM, level: 80 } : DARK, v)

/** The lights in the room, with nothing else on. Only drawn while it is open. */
export function InRoom({ project, kind, values }: { project: Project; kind: Kind; values: LookFixture[] }) {
  const [open, setOpen] = useState(false)
  return <details className="in-room" onToggle={(e) => setOpen(e.currentTarget.open)}><summary>See it in the room</summary>{open && <Room project={project} kind={kind} values={values} />}</details>
}
function Room({ project, kind, values }: { project: Project; kind: Kind; values: LookFixture[] }) {
  const room = useMemo(() => roomOf(project.context, project.venue.id, project.venue.fixtures), [project])
  const source = useMemo<Source>(() => ({ running: () => true, at: () => performance.now() / 1000, beat: () => 0, signal: (f) => shows(project, kind, f, values.find((x) => x.fixture === f.id)), subscribe: () => () => {} }), [project, kind, values])
  return <div className="room-box"><RoomView project={project} room={room} source={source} label={`The ${kind} in your room`} /></div>
}

/**
 * A card for every light, with what the look or cue sets on it. Ticked lights of the same kind are changed together: only what is changed goes to
 * all of them, the rest stays as it is on each.
 */
export function Lights({ project, kind, values, change, except }: {
  project: Project; kind: Kind; values: LookFixture[]
  /** Gets the ids to change, and what makes the new values of a light from its old ones. */
  change: (ids: string[], edit: (old: LookFixture) => LookFixture) => void
  /** The cue on the screen, which is not named as having the same value. */
  except?: string
}) {
  const { venue, context } = project, lights = kind === 'cue' ? venue.fixtures.filter((f) => f.attributes.length || values.some((v) => v.fixture === f.id)) : venue.fixtures
  const kinds = lights.filter((f, i) => lights.findIndex((o) => alike(o, f)) === i).map((f) => lights.filter((o) => alike(o, f))).filter((l) => l.length > 1), several = lights.filter((f) => kinds.some((k) => k.includes(f))).map((f) => f.id)
  const sel = useSelection(several, several)
  const nameOf = (k: Fixture[]) => (kinds.filter((o) => o[0]!.profile === k[0]!.profile).length > 1 ? `${k[0]!.profile}, ${k[0]!.name}` : k[0]!.profile)
  if (!lights.length) return <p className="muted">No light in this venue has attributes to set.</p>
  return <>
    {kinds.length > 0 && <div className="together" role="group" aria-label="Change lights together"><span>Change together</span>{kinds.map((k) => <label className="check" key={k[0]!.id}>{sel.group(k.map((f) => f.id), nameOf(k))}{nameOf(k)}<small>×{k.length}</small></label>)}{sel.active && <button className="plain link" onClick={sel.clear}>Clear selection</button>}</div>}
    <div className="cards">{lights.map((f) => {
      const v = values.find((x) => x.fixture === f.id), c = f.capabilities, name = fixtureLabel(f, context)
      const reach = sel.has(f.id) ? lights.filter((o) => sel.has(o.id) && alike(o, f)) : [f]
      const edit = (part: Part | ((old: LookFixture) => Part)) => change(reach.map((o) => o.id), (old) => Object.fromEntries(Object.entries({ ...old, ...(typeof part === 'function' ? part(old) : part) }).filter(([, x]) => x !== undefined)) as LookFixture)
      const toggle = <K extends keyof LookFixture>(key: K, text: string, initial: NonNullable<LookFixture[K]>) => <label className="check"><input type="checkbox" aria-label={`${name} ${text}`} checked={v?.[key] !== undefined} onChange={(e) => edit({ [key]: e.target.checked ? initial : undefined })} />{text}</label>
      // One attribute at a time, so lights that are changed together keep their other ones.
      const put = (attribute: string, x: number | undefined) => edit((old) => { const { [attribute]: _o, ...rest } = old.attributes ?? {}, next = x === undefined ? rest : { ...rest, [attribute]: Math.round(x) }; return { attributes: Object.keys(next).length ? next : undefined } })
      const attributes = [...new Set([...f.attributes.map((a) => a.name), ...Object.keys(v?.attributes ?? {})])].map((a) => {
        const value = v?.attributes?.[a], same = value === undefined ? [] : venue.attributeCues.filter((q) => q.id !== except && q.settings.some((s) => s.fixture === f.id && s.attribute === a && s.value === value)).map((q) => q.name)
        return <div key={a}><label className="check"><input type="checkbox" aria-label={`${name} ${a}`} checked={value !== undefined} onChange={(e) => put(a, e.target.checked ? 0 : undefined)} />{a}</label>
          {value !== undefined && <div className="slider raw"><input type="range" aria-label={`${name} ${a} slider`} min={0} max={255} value={value} style={fill(value, 255)} onChange={(e) => put(a, e.target.valueAsNumber)} /><Num label={`${name} ${a} value`} value={value} min={0} max={255} onChange={(x) => put(a, x)} />{same.length > 0 && <small>Same value as {same.slice(0, 2).join(', ')}{same.length > 2 && ` and ${same.length - 2} more`}</small>}</div>}</div>
      })
      return (
        <article className={`card ${v ? 'used' : ''} ${sel.has(f.id) ? 'picked' : ''}`} key={f.id} aria-label={`${name}, DMX ${dmxRange(f)}`}>
          <header className="row between"><h2>{name}</h2><span className="row"><small>DMX {dmxRange(f)}</small>{several.includes(f.id) && sel.box(f.id, `${name}, DMX ${dmxRange(f)}`)}</span></header>
          <InGroup project={project} id={f.id} />
          <div className="showcase"><FixtureWidget type={typeOf(f, context)} body={bodyOf(f, context)} glow={glowOf(project, f, shows(project, kind, f, v))} /></div>
          {reach.length > 1 && <p className="reach">Changes go to {reach.length} lights</p>}
          {kind === 'cue' ? attributes : <>
            {c.dimmer && <>{toggle('intensity', 'Intensity', 100)}{v?.intensity !== undefined && <Slider label="Level" value={v.intensity} onChange={(intensity) => edit({ intensity })} />}</>}
            {takesColour(f) && <><label className="check"><input type="checkbox" aria-label={`${name} Colour`} checked={v?.colour !== undefined} onChange={(e) => edit({ colour: !e.target.checked ? undefined : c.colour === 'none' ? '#000000' : '#FFFFFF', colourExtra: e.target.checked && c.colour === 'none' ? { [f.colourExtras![0]!.part]: 255 } : undefined })} />Colour</label>
              {v?.colour && <Colour label={`${name} colour`} value={v.colour} extra={v.colourExtra} parts={partsOf(project, reach)} rgb={c.colour !== 'none'} fixture={f} onChange={(colour, colourExtra) => edit({ colour, colourExtra })} />}</>}
            {c.strobe && <>{toggle('strobe', 'Strobe', 50)}{v?.strobe !== undefined && <Slider label="Speed" value={v.strobe} onChange={(strobe) => edit({ strobe })} />}</>}
            {c.position && venue.positions.length > 0 && <>{toggle('position', 'Position', venue.positions[0]!.id)}{v?.position && <select aria-label={`${name} aim`} value={v.position} onChange={(e) => edit({ position: e.target.value })}>{venue.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</>}
            {attributes.length > 0 && <details open={!!v?.attributes}><summary>Other attributes (0 to 255)</summary>{attributes}</details>}</>}
        </article>
      )
    })}</div>
  </>
}
