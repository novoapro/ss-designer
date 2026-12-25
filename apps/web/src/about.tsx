import { useState } from 'react'
import { Dialog } from './dialog'
import { AiContextField } from './ai-context'

/** Name and AI Context of a loop or look together, from its pad or its editor. */
export function AboutDialog({ what, id, name: was, context: old, ok = 'Save', onSave, close }: { what: 'loop' | 'look'; id: string; name: string; context: string; ok?: string; onSave: (name: string, context: string) => void; close: () => void }) {
  const [name, setName] = useState(was), [context, setContext] = useState(old), next = name.trim(), changed = next !== was || context.trim() !== old.trim()
  return (
    <Dialog title={`Name and AI Context of this ${what}`} onCancel={close} onSubmit={() => { if (next && changed) { close(); onSave(next, context.trim()) } }} actions={<button className="primary" disabled={!next || !changed}>{ok}</button>}>
      <label className="field"><span>Name</span><input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} /></label>
      <AiContextField about={id} value={context} placeholder={what === 'loop' ? 'Slow and warm for the first dance. The heads lead, the washes only breathe.' : 'Warm light for speeches. Faces stay visible, nothing moves.'} onChange={setContext} />
    </Dialog>
  )
}
