import { useEffect, useState } from 'react'
import { api, type Choice, type Difference, type Incoming, type MergeConflict } from '../api'
import { Dialog } from '../dialog'

const line = (c: Difference) => `${c.kind[0]!.toUpperCase()}${c.kind.slice(1)} ${c.type} "${c.name}"${c.details.length ? `: ${c.details.join('; ')}` : ''}`
const SHOWN = 6
const label = (c: MergeConflict, choice: Choice) => choice === 'both' ? 'Keep both, mine as a copy'
  : choice === 'mine' ? (c.mine === 'deleted' ? 'Delete it, as here' : 'Keep mine') : c.soundSwitch === 'deleted' ? 'Delete it, as in SoundSwitch' : 'Use the one from SoundSwitch'

/** Shows what was changed in SoundSwitch and brings it in. What was done here stays; only things changed on both sides need a choice. */
export function Import({ id, close, start }: { id: string; close: (seen?: string) => void; start: (choices: Record<string, Choice>) => void }) {
  const [found, setFound] = useState<Incoming | null>(), [error, setError] = useState(''), [choices, setChoices] = useState<Record<string, Choice>>({})
  useEffect(() => { api.incoming(id).then((x) => { setFound(x); setChoices(Object.fromEntries((x?.conflicts ?? []).flatMap((c) => (c.suggested ? [[c.key, c.suggested] as const] : [])))) }, (e: Error) => setError(e.message)) }, [id])
  const open = found?.conflicts.some((c) => !choices[c.key])
  const lines = found ? [...found.fixtures, ...found.changes.map(line)] : []
  if (!found) return <Dialog title="Import from SoundSwitch" cancel="Close" onCancel={() => close()}>{error ? <p className="banner error" role="alert">{error}</p> : <p role="status">{found === null ? 'SoundSwitch has nothing new. If you just changed something there, save it in SoundSwitch first.' : 'Reading the SoundSwitch project...'}</p>}</Dialog>
  return (
    <Dialog title="This project was changed in SoundSwitch" cancel="Later" wide={found.conflicts.length > 0} onCancel={() => close(found.mark)} actions={<button className="primary" disabled={open} onClick={() => start(choices)}>Import the changes</button>}>
      <p>Import the changes to work with the latest version. What you did here stays, and you can undo it.</p>
      <ul className="incoming">{lines.slice(0, SHOWN).map((t) => <li key={t}>{t}</li>)}</ul>
      {lines.length > SHOWN && <details><summary>{lines.length - SHOWN} more</summary><ul className="incoming">{lines.slice(SHOWN).map((t) => <li key={t}>{t}</li>)}</ul></details>}
      {found.conflicts.length > 0 && <><h3>Changed on both sides</h3>{found.conflicts.some((c) => !c.suggested) && <p className="warn">Every slot is used, so there is no room to keep both versions. Choose which one stays, or press Later and delete something you do not need first.</p>}{found.conflicts.map((c) => (
        <label key={c.key} className="clash"><span><b>{c.name}</b><small>{c.type[0]!.toUpperCase() + c.type.slice(1)}. Here: {c.mine}. In SoundSwitch: {c.soundSwitch}.</small></span>
          <select aria-label={`What to keep of ${c.name}`} value={choices[c.key] ?? ''} onChange={(e) => setChoices({ ...choices, [c.key]: e.target.value as Choice })}>{!choices[c.key] && <option value="" disabled>Choose...</option>}{c.choices.map((x) => <option key={x} value={x}>{label(c, x)}</option>)}</select></label>))}</>}
      {found.notes.length > 0 && <ul className="incoming muted">{found.notes.map((t) => <li key={t}>{t}</li>)}</ul>}
      {found.running && <p className="warn">SoundSwitch is running. Anything you have not saved there yet is not included.</p>}
    </Dialog>
  )
}
