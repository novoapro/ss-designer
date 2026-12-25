import { useState } from 'react'
import { Dialog } from './dialog'
import { NoteField } from './ui'

/** Name and notes of a loop or look together, from its pad or its editor. */
export function AboutDialog({ what, name: was, note: old, ok = 'Save', onSave, close }: { what: 'loop' | 'look'; name: string; note: string; ok?: string; onSave: (name: string, note: string) => void; close: () => void }) {
  const [name, setName] = useState(was), [note, setNote] = useState(old), next = name.trim(), changed = next !== was || note.trim() !== old.trim()
  return (
    <Dialog title={`Name and notes of this ${what}`} onCancel={close} onSubmit={() => { if (next && changed) { close(); onSave(next, note.trim()) } }} actions={<button className="primary" disabled={!next || !changed}>{ok}</button>}>
      <label className="field"><span>Name</span><input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} /></label>
      <NoteField value={note} placeholder={what === 'loop' ? 'Slow and warm for the first dance. The heads lead, the washes only breathe.' : 'Warm light for speeches. Faces stay visible, nothing moves.'} onChange={setNote} />
    </Dialog>
  )
}
