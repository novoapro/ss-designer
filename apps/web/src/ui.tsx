import { PART_NAMES, PARTS, said, seen, tidyExtra, type Extra, type Part } from '../../../packages/model/src/extra.ts'
import { useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Autoloop, Changes, Fixture, Issue, Loaded, Notes, Project } from './api'
import { ask } from './dialog'
import { strip } from './editor/model'
import { Palette } from './palette'
import { groupsOf } from '../../../packages/model/src/rig.ts'

const ICONS = {
  live: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500',
  overview: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z', loops: 'M4 7h11M4 12h16M4 17h8M18 5v4M9 15v4', looks: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2.2-.6-1.5.4-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10zM7.500 11h.01M11 7.500h.01M15.500 9h.01',
  cues: 'M12 3l2.6 5.900 6.400.6-4.800 4.300 1.400 6.300L12 16.800 6.400 20.100l1.400-6.300L3 9.500l6.400-.6z',
  positions: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  changes: 'M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2', export: 'M12 15V3M7 8l5-5 5 5M4 15v5h16v-5', back: 'M15 5l-7 7 7 7', play: 'M7 4l13 8-13 8z', stop: 'M6 6h12v12H6z', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', more: 'M12 5h.01M12 12h.01M12 19h.01', close: 'M6 6l12 12M18 6L6 18', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', folder: 'M3 6h6l2 2h10v11H3z', chevron: 'M9 6l6 6-6 6', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16.500 16.500L21 21', check: 'M5 12.500l4.500 4.500L19 7.500', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', spark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
} as const
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden><path d={ICONS[name]} /></svg>

export const fixtureLabel = (f: Fixture, notes: Notes) => notes.fixtures[f.id]?.label || f.name.replace(/ MJ-OS-016 Moving Head Light| - 960 LEDs Stage Light And Strobe/, '')
/** Says on a light's card which group it is in, and with what else. Nothing for a light without a group. */
export function InGroup({ project: { venue, notes }, id }: { project: Project; id: string }) {
  const around = groupsOf(venue, id), g = around[0]
  if (!g) return null
  const others = g.members.filter((m) => m !== id).map((m) => { const f = venue.fixtures.find((x) => x.id === m); return f ? fixtureLabel(f, notes) : venue.groups!.find((x) => x.id === m)!.name })
  return <span className="in-group" title={`In ${around.map((x) => x.name).join(', in ')}${others.length ? `, with ${others.join(', ')}` : ', on its own'}`}>{g.name}</span>
}
export const dmxRange = (f: Fixture) => (f.dmx.channels > 1 ? `${f.dmx.start}-${f.dmx.start + f.dmx.channels - 1}` : `${f.dmx.start}`)

export function Issues({ issues }: { issues: Issue[] }) {
  if (!issues.length) return null
  return <ul className="issues">{issues.map((i, n) => (
    <li key={n} className={i.level}><b>{i.level === 'error' ? 'Error' : 'Warning'}</b> {i.message}<small>{i.file} {i.path}</small>{i.allowed && <small>Allowed: {i.allowed.join(', ')}</small>}</li>
  ))}</ul>
}

/** Text that turns into an input; Enter or leaving the field saves, Escape cancels. */
export function EditableText({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState<string>()
  const cancelled = useRef(false)
  if (draft === undefined) return <button className="plain editable" title={`Rename ${label}`} aria-label={`Rename ${label}: ${value}`} onClick={() => { cancelled.current = false; setDraft(value) }}>{value}</button>
  const finish = () => { const v = draft.trim(); setDraft(undefined); if (!cancelled.current && v && v !== value) onSave(v) }
  return <input autoFocus aria-label={`Name of ${label}`} value={draft} maxLength={64} onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onBlur={finish}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { cancelled.current = true; setDraft(undefined) } }} />
}

/** Number input that allows half-typed values and reports only valid numbers. */
export function Num({ label, value, onChange, min, max, step = 1, unit }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string }) {
  const show = (v: number) => String(Math.round(v * 1000) / 1000)
  const [text, setText] = useState(show(value))
  const last = useRef(value)
  useEffect(() => { if (value !== last.current) { last.current = value; setText(show(value)) } }, [value])
  return <label className="field"><span>{label}{unit && <em> {unit}</em>}</span><input type="number" aria-label={label} value={text} min={min} max={max} step={step} onChange={(e) => {
    setText(e.target.value)
    const v = e.target.valueAsNumber
    if (Number.isFinite(v)) { const c = Math.min(max ?? v, Math.max(min ?? v, v)); last.current = c; onChange(c) }
  }} onBlur={() => setText(show(last.current))} /></label>
}
/** What a loop, look, position or cue is for. The same field everywhere, as agents read all four in the same way. */
export const NoteField = ({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (v: string) => void }) => (
  <label className="field"><span>Notes</span><textarea rows={3} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /><small>What you are going for, what it looks like and when to use it. Agents start from this; it is never sent to SoundSwitch.</small></label>
)
/** The `about` of a loop or look with this note, to spread into it. */
export const withNote = <T extends { note?: string | undefined }>(about: T | undefined, note: string) => ({ about: { ...about, note } as T })
/** How far a slider is filled, for the style sheet. */
export const fill = (value: number, max: number) => ({ '--fill': `${(value / max) * 100}%` }) as CSSProperties
export const Slider = ({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) => (
  <div className="slider"><input type="range" aria-label={`${label} slider`} min={0} max={100} value={value} style={fill(value, 100)} onChange={(e) => onChange(e.target.valueAsNumber)} /><Num label={label} unit="%" value={value} min={0} max={100} onChange={onChange} /></div>
)

/** The lights that have white, amber or UV, by channel, with what the channel is called when that says something else. */
export type Parts = { part: Part; on: string }[]
export const partsOf = (project: Project, lights: Fixture[]): Parts => PARTS.flatMap((part) => {
  const on = new Set(lights.flatMap((f) => (f.colourExtras ?? []).filter((x) => x.part === part).map((x) => `${fixtureLabel(f, project.notes)}${x.name.toLowerCase() === part ? '' : ` (${x.name})`}`)))
  return on.size ? [{ part, on: [...on].join(', ') }] : []
})

/** Picks a colour, and white, amber and UV on lights that have them. `rgb` is false for a light that has only those. */
export function Colour({ label, value, extra, parts = [], rgb = true, fixture, onChange }: { label: string; value: string; extra?: Extra | undefined; parts?: Parts; rgb?: boolean; fixture?: Fixture | undefined; onChange: (v: string, extra: Extra | undefined) => void }) {
  const { colours, change } = useContext(Palette), now = said(value, extra), fits = colours.filter((c) => PARTS.every((p) => !c.extra?.[p] || parts.some((x) => x.part === p)))
  const shown = PARTS.filter((p) => extra?.[p] || parts.some((x) => x.part === p)), put = (p: Part, v: number) => onChange(value, tidyExtra({ ...extra, [p]: Math.round(v) }))
  return (
    <div className="field"><span>{label}</span>
      <span className="row">{rgb && <input type="color" aria-label={label} value={value.toLowerCase()} onChange={(e) => onChange(e.target.value.toUpperCase(), extra)} />}{extra && <i className="swatch" title="With white, amber and UV" style={{ background: seen(value, extra) }} />}<code>{now}</code>{!colours.some((c) => said(c.colour, c.extra) === now) && <button type="button" className="plain link" onClick={() => change((list) => [...list.filter((c) => said(c.colour, c.extra) !== now), { name: now.slice(0, 64), colour: value, ...(extra ? { extra } : {}) }])}>Keep in your colours</button>}</span>
      {shown.map((p) => { const on = parts.find((x) => x.part === p)?.on; return <div className="part" key={p}><span>{PART_NAMES[p]}</span><input type="range" className={p} aria-label={`${label}: ${PART_NAMES[p]} slider`} min={0} max={255} value={extra?.[p] ?? 0} style={fill(extra?.[p] ?? 0, 255)} onChange={(e) => put(p, e.target.valueAsNumber)} /><Num label={`${label}: ${PART_NAMES[p]}`} value={extra?.[p] ?? 0} min={0} max={255} onChange={(v) => put(p, v)} /><small>{on ? `On ${on}` : 'No light here has it'}</small></div> })}
      {!fixture?.wheelColours && fits.length > 0 && <span className="row wrap">{fits.map((c) => <button type="button" key={c.name + said(c.colour, c.extra)} className="swatch" style={{ background: seen(c.colour, c.extra) }} title={c.name} aria-label={`${label}: ${c.name}`} onClick={() => onChange(c.colour, c.extra)} />)}</span>}
      {fixture?.wheelColours && <span className="row wrap">{fixture.wheelColours.map((w) => <button type="button" key={w.name} className="swatch" style={{ background: w.colour }} title={`Wheel: ${w.name}`} aria-label={`${label}: ${w.name}`} onClick={() => onChange(w.colour, extra)} />)}</span>}
    </div>
  )
}

/** Small picture of a loop: colour over time, taller where it is brighter. */
export const Thumb = ({ loop }: { loop: Autoloop }) => <span className="thumb" aria-hidden>{strip(loop).map((s, i) => <i key={i} style={{ background: s.colour, height: `${20 + s.level * 0.8}%` }} />)}</span>

export function Menu({ label, text, icon = 'more', title, disabled, children }: { label: string; text?: string; icon?: keyof typeof ICONS; title?: string; disabled?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', away, true); addEventListener('keydown', key) // capture: the timeline keeps its own presses to itself
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', key) }
  }, [open])
  return <div className="menu" ref={box}><button className={text ? '' : 'icon-button'} aria-label={label} title={title} disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>{text ?? <Icon name={icon} />}</button>{open && <div className="menu-items" onClick={(e) => { if ((e.target as HTMLElement).closest('button')) setOpen(false) }}>{children}</div>}</div>
}

/** Every screen: a bar with title and actions, the content, and optionally a panel for the chosen item. */
export function Page({ title, note, actions, bulk, side, children }: { title: ReactNode; note?: ReactNode; actions?: ReactNode; bulk?: ReactNode; side?: ReactNode; children: ReactNode }) {
  return <main className="view">{bulk || <header className="toolbar"><h1>{title}</h1>{note && <p className="muted">{note}</p>}<span className="grow" />{actions}</header>}<div className={side ? 'with-side' : 'without-side'}><div className="body">{children}</div>{side && <aside>{side}</aside>}</div></main>
}
/** Resolves to the project as saved, or undefined when it was refused. `keep` leaves unsaved work on the screen alone; `quiet` skips warnings, for copies of what was already there. Give a function when the change builds on a list that an earlier save, still on its way, may be changing too. */
export type Save = (changes: Changes | ((latest: Project) => Changes), options?: { keep?: boolean; quiet?: boolean }) => Promise<Loaded | undefined>
/** `project` is what the chosen venue shows; `whole` also has the lights and looks of the others. */
export interface ScreenProps { project: Project; whole: Project; save: Save }
export interface Openable { open: string | undefined; setOpen: (id?: string) => void }
/** Set while a screen has unsaved edits; moving to another screen then asks first. */
export const unsaved = { now: false }
/** Asked before anything that replaces what is on the screen. */
export const mayLose = async () => !unsaved.now || ask({ title: 'Lose your unsaved edits?', body: <p>Your edits on this screen are not saved yet and will be lost.</p>, ok: 'Continue without saving', danger: true })
/** What has unsaved edits now. A loop and the details of a cue can be open together, and saving one leaves the other unsaved. */
const holding = new Set<object>()
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const mine = {}
    holding.add(mine); unsaved.now = true
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => { holding.delete(mine); unsaved.now = holding.size > 0; removeEventListener('beforeunload', warn) }
  }, [dirty])
}
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
