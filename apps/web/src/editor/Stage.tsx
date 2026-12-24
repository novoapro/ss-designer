import { memo, useEffect, useMemo, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react'
import type { Autoloop, Fixture, Project } from '../api'
import { fixtureLabel } from '../ui'
import { headPose, Lamp, useFittingSize, type Glow } from '../widgets'
import { headAt, lightAt, smokeAt } from '../../../../packages/model/src/playback.ts'
import type { Branch } from '../../../../packages/model/src/rig.ts'
import { barBeat } from './model'
import { useBeat, type Playhead } from './playhead'

interface Props { project: Project; loop: Autoloop; playhead: Playhead; tree: Branch[]; /** Lights whose tracks are not shown below. */ hidden: ReadonlySet<string>; onHide: (hidden: Set<string>) => void }

/**
 * Roughly what every fixture is doing under the playhead. Strobe is written, never flashed, on purpose.
 * Each light is also a switch for its tracks in the timeline. That is only about the view: the loop, and what plays here, stay as they are.
 */
export function Stage({ project, loop, playhead, tree, hidden, onHide }: Props) {
  const lights = project.venue.fixtures, { ref, size, card } = useFittingSize<HTMLDivElement>(JSON.stringify([lights.length, project.venue.groups]))
  const off = lights.filter((f) => hidden.has(f.id)).length
  /** On or off for one light or a whole group; with Option, everything else goes off. */
  const flip = (e: { altKey: boolean }, ids: string[]) => {
    const others = lights.map((f) => f.id).filter((id) => !ids.includes(id)), next = new Set(hidden)
    if (e.altKey) return onHide(new Set(others))
    const on = ids.some((id) => !hidden.has(id))
    for (const id of ids) { if (on) next.add(id); else next.delete(id) }
    onHide(next)
  }
  const show = (b: Branch) => {
    const { id, name, members } = b.target
    if (!members) { const f = lights.find((x) => x.id === id)!; return <Light key={id} project={project} loop={loop} playhead={playhead} fixture={f} off={hidden.has(id)} onFlip={(e) => flip(e, [id])} /> }
    const on = members.filter((f) => !hidden.has(f.id)).length
    return <div key={id} className="lamp-group" role="group" aria-label={name} style={{ '--n': Math.max(1, members.length) } as React.CSSProperties}>
      <button className="plain" aria-pressed={on === members.length ? true : on ? 'mixed' : false} title={`${on ? 'Hide' : 'Show'} the tracks of this group and its lights. Option-click: only these`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => flip(e, members.map((f) => f.id))}>{name}</button>
      <div className="lamps">{b.inside.map(show)}</div>
    </div>
  }
  return (
    <div className={`stage rig ${size}`} aria-label="Preview at the playhead" style={{ '--card': `${card}px` } as React.CSSProperties}>
      <Room project={project} loop={loop} playhead={playhead} />
      <div className="clock"><Clock playhead={playhead} length={loop.lengthBeats} />
        {lights.length > 1 && <button className="plain link" title="Only changes which tracks you see. The loop stays the same" onMouseDown={(e) => e.preventDefault()} onClick={() => onHide(new Set(off ? [] : lights.map((f) => f.id)))}>{off ? 'Show all' : 'Hide all'}</button>}</div>
      <div className="lamps" ref={ref}>{tree.map(show)}</div>
    </div>
  )
}

function Clock({ playhead, length }: { playhead: Playhead; length: number }) {
  const beat = useBeat(playhead)
  return <><b>{barBeat(Math.min(beat, length - 0.001)).split('.').slice(0, 2).join('.')}</b><small>bar.beat</small><span className="pips" aria-hidden>{[0, 1, 2, 3].map((n) => <i key={n} className={Math.floor(beat % 4) === n ? 'on' : ''} />)}</span></>
}

/** The header takes the colour the room has now. Only the colour, and slowly: it must never flash along with the loop. */
function Room({ project, loop, playhead }: Pick<Props, 'project' | 'loop' | 'playhead'>) {
  const now = () => { for (const f of project.venue.fixtures) { const l = lightAt(project.venue, loop, f, playhead.beat); if (l.colour && l.level > 0) return l.colour } return undefined }
  const room = useSyncExternalStore(playhead.subscribe, now)
  useEffect(() => { if (room) document.documentElement.style.setProperty('--room', room) }, [room])
  useEffect(() => () => { document.documentElement.style.removeProperty('--room') }, [])
  return null
}

interface LightProps { project: Project; loop: Autoloop; playhead: Playhead; fixture: Fixture; off: boolean; onFlip: (e: { altKey: boolean }) => void }
/** Follows the playhead by itself and is drawn again only when it looks different, so a big rig plays as smoothly as a small one. */
const Light = memo(function Light({ project, loop, playhead, fixture: f, off, onFlip }: LightProps) {
  const seen = useSyncExternalStore(playhead.subscribe, () => {
    const beat = playhead.beat, l = lightAt(project.venue, loop, f, beat), smoke = smokeAt(project, loop, f.id, beat), lit = f.capabilities.dimmer, aim = f.capabilities.position ? headAt(project, loop, f.id, beat) : undefined
    const text = [lit && `${Math.round(l.level)}%`, l.strobe && 'strobe', smoke && 'smoke', l.position && project.venue.positions.find((p) => p.id === l.position)?.name].filter(Boolean).join(' · ') || 'off'
    return JSON.stringify({ text, colour: lit ? l.colour : undefined, level: lit ? Math.round(l.level) : 0, smoke, aim: aim && { pan: Math.round(aim.pan * 20) / 20, tilt: Math.round(aim.tilt * 20) / 20 } })
  })
  const { text, aim, ...glow } = useMemo(() => JSON.parse(seen) as Glow & { smoke: boolean; text: string; aim?: { pan: number; tilt: number } }, [seen]), name = fixtureLabel(f, project.notes)
  const press = (e: KeyboardEvent<HTMLElement> | MouseEvent<HTMLElement>) => { e.preventDefault(); e.stopPropagation(); onFlip(e) }
  return <Lamp fixture={f} notes={project.notes} className={off ? 'off' : ''} text={text} glow={{ ...glow, pose: f.capabilities.position ? headPose(project, f.id, aim) : undefined }}
    role="button" tabIndex={0} aria-pressed={!off} aria-label={`${name}, DMX ${f.dmx.start}: tracks ${off ? 'hidden' : 'shown'}`} title={`${name}, DMX ${f.dmx.start}: ${text}\nClick to ${off ? 'show' : 'hide'} its tracks below. Option-click: only this one`}
    onMouseDown={(e) => e.preventDefault() /* the space bar keeps playing the loop */} onClick={press} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') press(e) }} />
}, (a, b) => a.project === b.project && a.loop === b.loop && a.playhead === b.playhead && a.fixture === b.fixture && a.off === b.off && a.onFlip === b.onFlip)
