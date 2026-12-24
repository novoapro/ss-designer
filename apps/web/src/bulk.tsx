import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { Project } from './api'
import { Dialog } from './dialog'
import { ButtonColourDialog, type Shown } from './button-colour'
import { Icon, mayLose, type Save } from './ui'

/** Ticked items of one list. `visible` is what the search leaves, in the order shown, for ranges and "select all". */
export function useSelection(all: string[], visible: string[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), last = useRef<string>(undefined)
  const ids = all.filter((id) => picked.has(id)), active = ids.length > 0
  useEffect(() => {
    if (!active) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, .menu')) setPicked(new Set()) }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [active])
  const set = (some: string[], on: boolean) => setPicked((old) => { const next = new Set(old); for (const id of some) if (on) next.add(id); else next.delete(id); return next })
  const toggle = (id: string, range: boolean) => {
    const a = visible.indexOf(last.current ?? ''), b = visible.indexOf(id)
    set(range && a >= 0 && b >= 0 ? visible.slice(Math.min(a, b), Math.max(a, b) + 1) : [id], !picked.has(id))
    last.current = id
  }
  return {
    ids, active, visible, set, clear: () => setPicked(new Set()), has: (id: string) => picked.has(id),
    /** While something is ticked, a click ticks more instead of opening. Shift takes a range, Cmd or Ctrl starts ticking. */
    press: (e: MouseEvent, id: string, open: () => void) => { if (active || e.metaKey || e.ctrlKey || e.shiftKey) toggle(id, e.shiftKey); else open() },
    box: (id: string, name: string) => <input type="checkbox" className="pick" aria-label={`Select ${name}`} checked={picked.has(id)} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(id, (e.nativeEvent as unknown as MouseEvent).shiftKey)} />,
    group: (some: string[], name: string) => { const n = some.filter((id) => picked.has(id)).length; return <input type="checkbox" className="pick" aria-label={`Select all in ${name}`} disabled={!some.length} checked={n > 0 && n === some.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < some.length }} onChange={() => set(some, n < some.length)} /> },
  }
}
export type Selection = ReturnType<typeof useSelection>

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** "Name copy", "Name copy 2"... never a name already taken, also among the new ones. */
export const copyNames = (names: string[], taken: string[]) => {
  const used = new Set(taken)
  return names.map((n) => { const base = `${n.slice(0, 55)} copy`; let out = base; for (let i = 2; used.has(out); i++) out = `${base} ${i}`; used.add(out); return out })
}

/** Replaces a screen's bar while items are ticked. Every action is saved as one change, so one Undo reverts all of it. */
export function BulkBar({ sel, what, items, save, search, duplicate, noDuplicate, uses, buttons, children }: {
  sel: Selection; what: string; items: { id: string; name: string }[]; save: Save; search: ReactNode
  duplicate: () => Promise<unknown>; noDuplicate?: string | false | undefined
  /** Only for positions and cues: how many loops and looks use the ticked ones. */
  uses?: number
  /** Only for loops and looks, which have a button in SoundSwitch. */
  buttons?: { project: Project; shown: Shown }; children?: ReactNode
}) {
  const [step, setStep] = useState<'delete' | 'rename' | 'colour'>(), [to, setTo] = useState(''), [from, setFrom] = useState(''), [by, setBy] = useState('')
  const mine = items.filter((i) => sel.has(i.id)), n = mine.length, hidden = sel.ids.filter((id) => !sel.visible.includes(id)).length
  const names = mine.map((i) => ({ ...i, next: (from ? i.name.split(from).join(by) : by + i.name).trim() })).filter((i) => i.next !== i.name), bad = names.find((i) => !i.next || i.next.length > 64)
  /** The dialog closes first, so a message about the result is not hidden behind it. */
  const run = async (work: () => Promise<unknown>) => {
    setStep(undefined)
    if (await mayLose()) await work()
  }
  const target = sel.has(to) ? '' : to
  const remove = () => run(() => save({ ...(uses ? { replace: Object.fromEntries(sel.ids.map((id) => [id, target || null])) } : {}), delete: sel.ids }))
  return <>
    <header className="toolbar bulk" role="toolbar" aria-label="Selected items">
      <button className="icon-button" aria-label="Clear selection" title="Clear selection (Esc)" onClick={sel.clear}><Icon name="close" /></button>
      <h1>{n} selected</h1>{hidden > 0 && <p className="muted">{hidden} hidden by the search</p>}
      {sel.visible.some((id) => !sel.has(id)) && <button className="plain link" onClick={() => sel.set(sel.visible, true)}>Select all {sel.visible.length}</button>}
      <span className="grow" />{search}{children}
      {buttons && <button onClick={() => setStep('colour')}>Button colour</button>}
      <button onClick={() => setStep('rename')}>Rename</button>
      <button disabled={!!noDuplicate} title={noDuplicate || undefined} onClick={() => void run(duplicate)}><Icon name="copy" />Duplicate</button>
      <button className="danger" onClick={() => setStep('delete')}><Icon name="trash" />Delete</button>
    </header>
    {step === 'colour' && buttons && <ButtonColourDialog ids={sel.ids} {...buttons} save={save} close={() => setStep(undefined)} />}
    {step === 'delete' && <Dialog title={`Delete ${plural(n, what)}?`} danger onCancel={() => setStep(undefined)} onSubmit={() => void remove()} actions={<button className="danger">{uses && target ? 'Replace and delete' : `Delete ${n}`}</button>}>
      <p>{mine.slice(0, 4).map((i) => i.name).join(', ')}{n > 4 && ` and ${n - 4} more`}. You can undo it.</p>
      {!!uses && <p>Used in {plural(uses, 'loop')} or look{uses === 1 ? '' : 's'}.{n === items.length && ' Those events are removed too.'}</p>}
      {!!uses && n < items.length && <label className="field"><span>Use instead</span><select value={target} onChange={(e) => setTo(e.target.value)}><option value="">Nothing, remove those events</option>{items.filter((i) => !sel.has(i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>}
    </Dialog>}
    {step === 'rename' && <Dialog title={`Rename ${plural(n, what)}`} onCancel={() => setStep(undefined)} onSubmit={() => { if (names.length && !bad) void run(() => save({ rename: Object.fromEntries(names.map((i) => [i.id, i.next])) })) }} actions={<button className="primary" disabled={!names.length || !!bad}>Rename {names.length || ''}</button>}>
      <label className="field"><span>Text to replace</span><input value={from} placeholder="Empty adds to the front" onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="field"><span>New text</span><input value={by} onChange={(e) => setBy(e.target.value)} /></label>
      <p className="muted">{bad ? `"${bad.name}" would get ${bad.next ? 'a name over 64 characters' : 'an empty name'}.` : names.length ? `${names[0]!.name} becomes ${names[0]!.next}` : 'No selected name changes yet.'}</p>
    </Dialog>}
  </>
}
