import { useState } from 'react'
import type { Project } from './api'
import { Dialog } from './dialog'
import { Colour, type Save } from './ui'

/** What each pad shows: the colour chosen here, else the one SoundSwitch has. By loop or look id. */
export type Shown = Record<string, string>
const START = '#FFFFFF'
/** Clear shades that a controller's pads can tell apart. */
const PADS = [['Red', '#FF0000'], ['Orange', '#FF6000'], ['Amber', '#FFC000'], ['Green', '#00FF00'], ['Cyan', '#00FFFF'], ['Blue', '#0000FF'], ['Purple', '#8000FF'], ['Magenta', '#FF00FF'], ['White', '#FFFFFF']] as const

/** The coloured edge of a pad, as on the controller. Pressing it changes the colour. */
export const PadColour = ({ name, colour, onClick }: { name: string; colour: string | undefined; onClick: () => void }) => (
  <button type="button" className={`pad-colour ${colour ? '' : 'none'}`} style={colour ? { background: colour } : undefined} aria-label={`Button colour of ${name}: ${colour ?? 'none'}`} title={`Button colour${colour ? ` ${colour}` : ': none yet'}. Click to change it`} onClick={onClick} />
)

/** Chooses the button colour of one or more loops or looks, saved as one change. */
export function ButtonColourDialog({ ids, project, shown, save, close }: { ids: string[]; project: Project; shown: Shown; save: Save; close: () => void }) {
  const items = [...project.autoloops, ...project.staticLooks].filter((x) => ids.includes(x.id)), chosen = items.filter((x) => x.about?.buttonColour)
  const [colour, setColour] = useState(items.map((x) => shown[x.id]).find((c) => !!c) ?? START), black = colour === '#000000'
  const put = (value: string | null, of = items) => { close(); void save({ buttonColours: Object.fromEntries(of.map((x) => [x.id, value])) }) }
  return (
    <Dialog title={items.length === 1 ? `Button colour of ${items[0]!.name}` : `Button colour of ${items.length} items`} onCancel={close} onSubmit={() => { if (!black) put(colour) }} actions={<>
      {chosen.length > 0 && <button type="button" title="Exporting then leaves the button as it is in SoundSwitch" onClick={() => put(null, chosen)}>Stop setting it here</button>}
      <button className="primary" disabled={black}>Use this colour</button></>}>
      <p>The colour of the button in SoundSwitch and on your controller. The lights do not change. It reaches SoundSwitch when you export.</p>
      <Colour label="Button colour" value={colour} onChange={setColour} />
      <span className="row wrap">{PADS.map(([name, c]) => <button type="button" key={c} className="swatch big" style={{ background: c }} title={name} aria-label={name} aria-pressed={c === colour} onClick={() => setColour(c)} />)}</span>
      {black && <p role="alert">SoundSwitch takes black as "no colour". Choose another one.</p>}
    </Dialog>
  )
}
