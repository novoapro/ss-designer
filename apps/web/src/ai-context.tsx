import { createContext, useContext, useId, useState } from 'react'
import { contextOf, memoryOf } from '../../../packages/model/src/context.ts'
import type { Project } from './api'
import type { Save } from './ui'

/** The saved project, for the memories in it, and how to take one away. */
export const Memories = createContext<{ project: Project; save: Save } | undefined>(undefined)

/**
 * What the user writes for agents, about anything. The same field everywhere. With an `about`, the id `context.ts` gives what it is about, it also
 * shows the memory an agent made of it, which agents read instead, and can take that away. `edited` tells when the saved text differs from the
 * one here in another way than `value` shows.
 */
export function AiContextField({ about, label = 'AI Context', value, onChange, placeholder, hint = 'What you are going for, what it looks like and when to use it. Agents start from this; it is never sent to SoundSwitch.', rows = 3, edited }: {
  about?: string | undefined; label?: string; value: string; onChange: (v: string) => void; placeholder: string; hint?: string; rows?: number; edited?: boolean
}) {
  const kept = useContext(Memories), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), id = useId()
  const memory = kept && about ? memoryOf(kept.project, about) : undefined, changed = edited ?? (!!memory && value.trim() !== contextOf(kept!.project, about!))
  const reset = async () => { setBusy(true); await kept!.save({ memory: { [about!]: null } }, { keep: true }); setBusy(false); setOpen(false) }
  return (
    <div className="field ai-context"><label htmlFor={`${id}-text`}>{label}</label><textarea id={`${id}-text`} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <small>{hint}</small>
      {memory && <div className="memory" role="group" aria-label={`Memory of ${label}`}>
        <div className="row between"><span title="An agent worked with this text and kept the essence of it. Agents read that instead.">Agents use a memory of this</span><span className="row"><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'View'}</button><button type="button" disabled={busy} title="Agents go back to your text, until one makes a new memory" onClick={() => void reset()}>Reset</button></span></div>
        {open && <p id={id} className="memory-text">{memory}</p>}
        {changed && <small role="status">You changed the text, so saving it resets the memory.</small>}
      </div>}
    </div>
  )
}
