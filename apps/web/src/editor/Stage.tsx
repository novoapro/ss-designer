import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Autoloop, Fixture, Project } from '../api'
import { fixtureLabel } from '../ui'
import { effectWords, glowOf, isAlive, Lamp, useFittingSize } from '../widgets'
import { lightAt } from '../../../../packages/model/src/playback.ts'
import type { Branch } from '../../../../packages/model/src/rig.ts'
import { blackout, effectsOf, loopSignal, type Signal } from '../../../../packages/model/src/simulate.ts'
import { roomOf } from '../../../../packages/model/src/room.ts'
import type { ViewName } from '../live/engine'
import { allowFlashes } from '../live/flashes'
import RoomView, { VIEWS, type Source } from '../live/RoomView'
import { barBeat } from './model'
import { useBeat, type Playhead } from './playhead'

interface Props { project: Project; loop: Autoloop; playhead: Playhead; tree: Branch[]; /** Lights that stay dark, as the filter leaves them out. */ hidden: ReadonlySet<string>; /** In the room, in 3D, instead of as cards. */ deep?: boolean; onFail: () => void }

/** Roughly what every fixture is doing under the playhead. Strobe is written, never flashed, on purpose. Lights that the filter leaves out of the timeline are dark here too. */
export function Stage({ deep, ...rest }: Props) {
  if (!deep) return <Cards {...rest} />
  const { project, loop, playhead, hidden, onFail } = rest
  return <div className="stage rig deep" aria-label="Preview at the playhead"><Room project={project} loop={loop} playhead={playhead} hidden={hidden} /><Deep project={project} loop={loop} playhead={playhead} hidden={hidden} onFail={onFail} /></div>
}

/** Every light as a card, sized to fit. */
function Cards({ project, loop, playhead, tree, hidden }: Omit<Props, 'deep' | 'onFail'>) {
  const lights = project.venue.fixtures, { ref, size, card } = useFittingSize<HTMLDivElement>(JSON.stringify([lights.length, project.venue.groups]))
  const show = (b: Branch) => {
    const { id, name, members } = b.target
    if (!members) return <Light key={id} project={project} loop={loop} playhead={playhead} off={hidden.has(id)} fixture={lights.find((x) => x.id === id)!} />
    return <div key={id} className="lamp-group" role="group" aria-label={name} style={{ '--n': Math.max(1, members.length) } as React.CSSProperties}>
      <span className="lamp-group-name">{name}</span>
      <div className="lamps">{b.inside.map(show)}</div>
    </div>
  }
  return (
    <div className={`stage rig ${size}`} aria-label="Preview at the playhead" style={{ '--card': `${card}px` } as React.CSSProperties}>
      <Room project={project} loop={loop} playhead={playhead} hidden={hidden} />
      <div className="clock"><Clock playhead={playhead} length={loop.lengthBeats} /></div>
      <div className="lamps" ref={ref}>{tree.map(show)}</div>
    </div>
  )
}

/** The same moment of the loop in the room. */
function Deep({ project, loop, playhead, hidden, onFail }: Omit<Props, 'tree' | 'deep'>) {
  const now = useRef({ project, loop }), [view, setView] = useState<ViewName>('front'), [flash, setFlash] = useState(false), room = useMemo(() => roomOf(project.context, project.venue.id, project.venue.fixtures), [project]), options = useMemo(() => ({ flash }), [flash])
  now.current = { project, loop }
  // A changed loop makes a new source, so the picture is drawn again while it stands still.
  const source = useMemo<Source>(() => ({ running: () => playhead.playing, at: () => (playhead.beat * 60) / playhead.bpm, beat: () => playhead.beat, signal: (f) => { const s = loopSignal(now.current.project, now.current.loop, f, playhead.beat); return hidden.has(f.id) ? blackout(s) : s }, subscribe: playhead.subscribe }), [playhead, project, loop, hidden])
  return <RoomView project={project} room={room} source={source} view={view} options={options} onFail={onFail} label="The loop in your room"><div className="clock"><Clock playhead={playhead} length={loop.lengthBeats} /></div>
    <div className="live-views segments" role="group" aria-label="Look from">{VIEWS.map(([v, name, hint]) => <button key={v} title={hint} aria-pressed={view === v} onClick={() => setView(v)}>{name}</button>)}<button aria-pressed={flash} title={flash ? 'Strobes flash' : 'Strobes are shown as steady light'} onClick={async () => { if (flash || await allowFlashes()) setFlash(!flash) }}>Strobe</button></div></RoomView>
}

function Clock({ playhead, length }: { playhead: Playhead; length: number }) {
  const beat = useBeat(playhead)
  return <><b>{barBeat(Math.min(beat, length - 0.001)).split('.').slice(0, 2).join('.')}</b><small>bar.beat</small><span className="pips" aria-hidden>{[0, 1, 2, 3].map((n) => <i key={n} className={Math.floor(beat % 4) === n ? 'on' : ''} />)}</span></>
}

/** The header takes the colour the room has now. Only the colour, and slowly: it must never flash along with the loop. */
function Room({ project, loop, playhead, hidden }: Pick<Props, 'project' | 'loop' | 'playhead' | 'hidden'>) {
  const now = () => { for (const f of project.venue.fixtures) if (!hidden.has(f.id)) { const l = lightAt(project.venue, loop, f, playhead.beat); if (l.colour && l.level > 0) return l.colour } return undefined }
  const room = useSyncExternalStore(playhead.subscribe, now)
  useEffect(() => { if (room) document.documentElement.style.setProperty('--room', room) }, [room])
  useEffect(() => () => { document.documentElement.style.removeProperty('--room') }, [])
  return null
}

interface LightProps { project: Project; loop: Autoloop; playhead: Playhead; fixture: Fixture; /** Hidden by the filter. */ off: boolean }
/** Follows the playhead by itself and is drawn again only when it looks different, so a big rig plays as smoothly as a small one. */
const Light = memo(function Light({ project, loop, playhead, fixture: f, off }: LightProps) {
  const seen = useSyncExternalStore(playhead.subscribe, () => {
    const beat = playhead.beat, given = loopSignal(project, loop, f, beat), s = off ? blackout(given) : given, fx = effectsOf(f, project.context, s.values), lit = f.capabilities.dimmer
    const text = off ? 'hidden' : [lit && `${Math.round(s.level)}%`, s.strobe > 0 && 'strobe', ...effectWords(fx).slice(0, 2), s.position && project.venue.positions.find((p) => p.id === s.position)?.name].filter(Boolean).join(' · ') || 'off'
    return JSON.stringify({ text, signal: { ...s, colour: lit ? s.colour : undefined, level: Math.round(s.level), strobe: s.strobe > 0 ? 1 : 0, aim: s.aim && { pan: Math.round(s.aim.pan * 20) / 20, tilt: Math.round(s.aim.tilt * 20) / 20 } }, at: isAlive(fx) ? Math.round(((beat * 60) / playhead.bpm) * 24) / 24 : 0 })
  })
  const { text, signal, at } = useMemo(() => JSON.parse(seen) as { text: string; signal: Signal; at: number }, [seen]), name = fixtureLabel(f, project.context)
  return <Lamp fixture={f} context={project.context} text={text} glow={glowOf(project, f, signal, at)} title={`${name}, DMX ${f.dmx.start}: ${text}`} />
}, (a, b) => a.project === b.project && a.loop === b.loop && a.playhead === b.playhead && a.fixture === b.fixture && a.off === b.off)
