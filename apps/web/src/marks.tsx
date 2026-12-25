import type { CSSProperties } from 'react'
import type { Project } from './api'
import { automatic, eventColour, MEANINGS, meaningOf } from '../../../packages/model/src/event-colours.ts'
import { eventCodes } from '../../../packages/model/src/event-codes.ts'
import { seen } from '../../../packages/model/src/extra.ts'
import { SHAPES, usedBy, type Ev, type Item, type Kind } from './editor/model'

/** What the colour of an event goes by: its position, its cue, or the shape of its movement. */
export const toneKey = (i: Pick<Item, 'kind' | 'ev'>) => (i.kind === 'movements' ? i.ev.shape : usedBy(i as Item))
const listOf = (project: Project, kind: Kind): readonly string[] => (kind === 'positions' ? project.venue.positions.map((x) => x.id) : kind === 'cues' ? project.venue.attributeCues.map((x) => x.id) : SHAPES)
/** The colour on the timeline, chosen or automatic, and one that can be read on it. */
export function tone(project: Project, kind: Kind, id: string | undefined): CSSProperties {
  const c = eventColour(project.context, id ?? '', listOf(project, kind)), [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number]
  return { '--tone': c, '--ink': r * 0.299 + g * 0.587 + b * 0.114 > 125 ? '#101216' : '#fff' } as CSSProperties
}
export const autoTone = (project: Project, kind: Kind, id: string) => automatic(listOf(project, kind).indexOf(id))

/** How a colour block looks: its fade, with white, amber and UV in it. */
export const fade = (e: Ev) => `linear-gradient(90deg, ${seen(String(e.start), e.startExtra)}, ${seen(String(e.end), e.endExtra)})`

/** The three characters a position or cue is known by, in every loop. */
export const codeOf = (project: Project, i: Pick<Item, 'kind' | 'ev'>) => eventCodes(project.venue).get(usedBy(i as Item) ?? '')

/** The shape each kind of event has on the timeline, small: a pin for a position, a hexagon for a cue, a capsule for a movement, stripes for a strobe. */
export const KindMark = ({ kind, style }: { kind: Kind; style?: CSSProperties }) => <i className={`mark ${kind}`} style={style} aria-hidden />

/** Chooses the timeline colour by what it means. */
export function ToneField({ value, auto, onChange }: { value: string | undefined; auto: string; onChange: (colour: string | undefined) => void }) {
  const now = meaningOf(value)
  return (
    <div className="field tones" role="group" aria-label="Colour on the timeline"><span>Colour on the timeline</span>
      <span className="row wrap">
        <button type="button" className="swatch auto" style={{ background: auto }} aria-label="Automatic colour" title="Automatic: only to tell it from the others" aria-pressed={!value} onClick={() => onChange(undefined)}>A</button>
        {MEANINGS.map((m) => <button type="button" key={m.name} className="swatch" style={{ background: m.colour }} aria-label={`${m.name}: ${m.word}`} title={`${m.word}: ${m.means}`} aria-pressed={now === m} onClick={() => onChange(m.colour)} />)}
      </span>
      <small>{now ? <><b>{now.word}</b>: {now.means}.</> : value ? `${value}, a colour of its own.` : 'Automatic. Choose one to say what it is for; agents read and set it too.'}</small>
    </div>
  )
}
