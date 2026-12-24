import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * The one kind of popup in this app: centred, everything behind it dimmed and out of reach until it is answered.
 * Escape, Cancel and a click outside all mean the same: do nothing. The buttons that act stand right of Cancel, the main one last.
 */
export function Dialog({ title, children, actions, cancel = 'Cancel', onCancel, onSubmit, danger = false, wide = false, busy = false }: {
  title: string; children?: ReactNode; actions?: ReactNode; cancel?: string; onCancel: () => void
  /** Makes it a form, so Enter in a field presses the main button. */
  onSubmit?: () => void
  /** Starts on Cancel instead of the main button, so Enter cannot delete by accident. */
  danger?: boolean; wide?: boolean; busy?: boolean
}) {
  const box = useRef<HTMLDialogElement>(null), id = useId(), before = useRef(document.activeElement)
  useEffect(() => {
    const el = box.current!, from = before.current
    if (!el.open) el.showModal()
    const buttons = el.querySelectorAll<HTMLElement>('footer button:not(:disabled)')
    const first = el.querySelector<HTMLElement>('.dialog-body :is(input, select, textarea)') ?? (danger ? buttons[0] : buttons[buttons.length - 1])
    first?.focus()
    if (first instanceof HTMLInputElement) first.select()
    return () => { if (from instanceof HTMLElement && from.isConnected) from.focus() }
  }, [danger])
  const leave = () => { if (!busy) onCancel() }
  const inside = <>
    <h2 id={id}>{title}</h2>
    <div className="dialog-body">{children}</div>
    <footer><button type="button" disabled={busy} onClick={leave}>{cancel}</button>{actions}</footer>
  </>
  return createPortal(
    // Keys stay inside: the screen behind has shortcuts of its own, such as Delete and Space.
    <dialog ref={box} className={wide ? 'wide' : ''} aria-labelledby={id} tabIndex={-1} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); leave() } }} onCancel={(e) => { e.preventDefault(); leave() }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) leave() }}>
      {onSubmit ? <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (!busy) onSubmit() }}>{inside}</form> : <div>{inside}</div>}
    </dialog>, document.body)
}

interface Question { title: string; body?: ReactNode; ok: string; danger?: boolean; text?: { label: string; value: string }; answer: (v: string | undefined) => void }
let show: ((q: Question) => void) | undefined
const put = (q: Omit<Question, 'answer'>) => new Promise<string | undefined>((answer) => { if (show) show({ ...q, answer }); else answer(undefined) })
/** A yes or no question from anywhere in the code. */
export const ask = async (q: { title: string; body?: ReactNode; ok: string; danger?: boolean }) => (await put(q)) !== undefined
/** Asks for a short text; undefined when cancelled or left empty. */
export const askText = async (q: { title: string; label: string; value: string; ok: string }) => (await put({ title: q.title, ok: q.ok, text: { label: q.label, value: q.value } }))?.trim() || undefined

/** Shows what `ask` and `askText` ask. Stands once at the top of the app. */
export function Questions() {
  const [q, setQ] = useState<Question>(), [text, setText] = useState('')
  useEffect(() => { show = (next) => setQ((old) => { old?.answer(undefined); setText(next.text?.value ?? ''); return next }); return () => { show = undefined } }, [])
  if (!q) return null
  const end = (v: string | undefined) => { setQ(undefined); q.answer(v) }
  return <Dialog key={q.title} title={q.title} danger={!!q.danger} onCancel={() => end(undefined)} onSubmit={() => end(text)} actions={<button className={q.danger ? 'danger' : 'primary'} disabled={!!q.text && !text.trim()}>{q.ok}</button>}>
    {q.body}{q.text && <label className="field"><span>{q.text.label}</span><input value={text} maxLength={64} onChange={(e) => setText(e.target.value)} /></label>}
  </Dialog>
}
