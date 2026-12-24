import { useEffect } from 'react'
import type { Autoloop, Project } from '../api'
import { headPose, Lamp } from '../widgets'
import { headAt, lightAt, smokeAt } from '../../../../packages/model/src/playback.ts'
import { barBeat } from './model'
import { useBeat, type Playhead } from './playhead'

/** Roughly what every fixture is doing under the playhead. Strobe is written, never flashed, on purpose. */
export function Stage({ project, loop, playhead }: { project: Project; loop: Autoloop; playhead: Playhead }) {
  const beat = useBeat(playhead)
  // The header takes the colour the room has now. Only the colour, and slowly: it must never flash along with the loop.
  const room = project.venue.fixtures.map((f) => lightAt(loop, f, beat)).find((l) => l.colour && l.level > 0)?.colour
  useEffect(() => { if (room) document.documentElement.style.setProperty('--room', room) }, [room])
  useEffect(() => () => { document.documentElement.style.removeProperty('--room') }, [])
  return (
    <div className="stage" aria-label="Preview at the playhead">
      <div className="clock"><b>{barBeat(Math.min(beat, loop.lengthBeats - 0.001)).split('.').slice(0, 2).join('.')}</b><small>bar.beat</small><span className="pips" aria-hidden>{[0, 1, 2, 3].map((n) => <i key={n} className={Math.floor(beat % 4) === n ? 'on' : ''} />)}</span></div>
      {project.venue.fixtures.map((f) => {
        const l = lightAt(loop, f, beat), smoke = smokeAt(project, loop, f.id, beat), lit = f.capabilities.dimmer
        const doing = [lit && `${Math.round(l.level)}%`, l.strobe && 'strobe', smoke && 'smoke', l.position && project.venue.positions.find((p) => p.id === l.position)?.name].filter(Boolean).join(' · ') || 'off'
        return <Lamp key={f.id} fixture={f} notes={project.notes} title={`DMX ${f.dmx.start}`} text={doing} glow={{ colour: lit ? l.colour : undefined, level: lit ? l.level : 0, smoke, pose: f.capabilities.position ? headPose(project, f.id, headAt(project, loop, f.id, beat)) : undefined }} />
      })}
    </div>
  )
}
