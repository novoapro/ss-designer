import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Autoloop, Issue } from '../api'
import { shownIn, treeOf } from '../../../../packages/model/src/rig.ts'
import { EditableText, Icon, Issues, useUnsaved, type ScreenProps } from '../ui'
import { ask, Dialog } from '../dialog'
import { addItem, changeLength, laneItems, LENGTHS, moveItems, newItem, startOf, TITLES, toItems, toLoop, type Ev, type Item, type Kind } from './model'
import { Inspector, Library } from './Panel'
import { Playhead, useBpm, usePlaying } from './playhead'
import { Stage } from './Stage'
import { Timeline } from './Timeline'

const SNAPS: [number, string][] = [[4, '1 bar'], [1, '1 beat'], [0.5, '1/2 beat'], [0.25, '1/4 beat'], [0, 'Off']]
const HINTS = [['Drag', 'move, or resize at an edge'], ['Double-click', 'add'], ['Shift', 'select several'], ['Alt', 'ignore snapping'], ['Space', 'play']] as const
/** Zoom, snap and place on the timeline, kept so that saving does not move the view. */
const views = new Map<string, { snap: number; zoom: number; beat: number; scroll: { left: number; top: number }; toggled: Record<string, boolean> }>()
interface State { base: Autoloop; items: Item[] }

export function LoopEditor({ project, save, loop, onBack }: Omit<ScreenProps, 'whole'> & { loop: Autoloop; onBack: () => void }) {
  const [first] = useState<State>(() => ({ base: loop, items: toItems(loop) }))
  const [history, setHistory] = useState({ past: [] as State[], now: first, future: [] as State[] })
  const [selected, setSelected] = useState(new Set<number>())
  const [view] = useState(() => { const key = `${location.hash.split('/')[0]}/${loop.id}`, v = views.get(key) ?? { snap: 1, zoom: 1, beat: 0, scroll: { left: 0, top: 0 }, toggled: {} }; views.set(key, v); return v })
  const [snap, setSnap] = useState(view.snap), [zoom, setZoom] = useState(view.zoom)
  const [json, setJson] = useState<string>(), [issues, setIssues] = useState<Issue[]>([]), [note, setNote] = useState('')
  const [grow, setGrow] = useState<number>()
  const [playhead] = useState(() => { const p = new Playhead(); p.length = loop.lengthBeats; p.beat = view.beat; return p })
  const playing = usePlaying(playhead), bpm = useBpm(playhead)
  const clipboard = useRef<Item[]>([])
  // Which lights have their tracks on the screen. It is about the view, for every loop of the project, and never part of a loop.
  const [hideKey] = useState(() => `ssd-hidden-${location.hash.slice(1).split('/')[0]}`)
  const [hidden, setHidden] = useState(() => { try { return new Set<string>(JSON.parse(localStorage.getItem(hideKey) ?? '[]')) } catch { return new Set<string>() } })
  const tree = useMemo(() => treeOf(project.venue), [project]), owners = useMemo(() => new Set(['main', ...shownIn(tree, hidden)]), [tree, hidden])
  const { base, items } = history.now, length = base.lengthBeats, dirty = history.now !== first
  const current = useMemo(() => toLoop(base, items), [base, items])
  const chosen = items.filter((i) => selected.has(i.id))

  useEffect(() => () => playhead.stop(), [playhead])
  useEffect(() => { playhead.length = length; if (playhead.beat > length) playhead.seek(0) }, [playhead, length])
  useEffect(() => { view.snap = snap; view.zoom = zoom }, [view, snap, zoom])
  useEffect(() => playhead.subscribe(() => { view.beat = playhead.beat }), [view, playhead])
  const jsonEdited = json !== undefined && json !== JSON.stringify(current, null, 2)
  useUnsaved(dirty || jsonEdited)
  useEffect(() => { if (note) { const t = setTimeout(() => setNote(''), 4000); return () => clearTimeout(t) } }, [note])

  /** Choosing lights in one venue leaves the choice made in another. What goes off the screen is no longer selected, so no key can change it unseen. */
  const hide = (next: Set<string>) => {
    const here = new Set(project.venue.fixtures.map((f) => f.id)), all = new Set([...[...hidden].filter((id) => !here.has(id)), ...next]), left = new Set(['main', ...shownIn(tree, all)])
    setHidden(all); localStorage.setItem(hideKey, JSON.stringify([...all]))
    setSelected((now) => new Set(items.filter((i) => now.has(i.id) && left.has(i.owner)).map((i) => i.id)))
  }

  /** Rapid edits to the same field, such as dragging a slider, become one undo step. */
  const lastEdit = useRef({ key: '', at: 0 })
  const commit = useCallback((next: Partial<State>, key = '') => {
    const merge = key !== '' && lastEdit.current.key === key && Date.now() - lastEdit.current.at < 1000
    lastEdit.current = { key, at: Date.now() }
    setHistory((h) => ({ past: merge && h.past.length ? h.past : [...h.past.slice(-99), h.now], now: { ...h.now, ...next }, future: [] }))
  }, [])
  const undo = () => { lastEdit.current.key = ''; setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h)) }
  const redo = () => { lastEdit.current.key = ''; setHistory((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1) } : h)) }

  const add = (owner: string, kind: Kind, beat: number, ev?: Ev) => {
    const given: Ev = ev ?? (kind === 'positions' ? { position: project.venue.positions[0]?.id ?? '' } : kind === 'cues' ? { cue: project.venue.attributeCues[0]?.id ?? '' } : {})
    const made = addItem(items, length, owner, kind, beat, given)
    if (!made) return setNote(`There is no room for that on the ${TITLES[kind].toLowerCase()} track here.`)
    commit({ items: made.items }); setSelected(new Set([made.item.id]))
  }
  const remove = () => { if (chosen.length) { commit({ items: items.filter((i) => !selected.has(i.id)) }); setSelected(new Set()) } }
  const paste = (all: Item[], at: number) => {
    const list = all.filter((i) => owners.has(i.owner))
    if (!list.length) return all.length ? setNote('That belongs to lights that are hidden now. Show them to paste it.') : undefined
    const start = Math.min(...list.map((i) => startOf(i.ev)))
    let next = items, skipped = 0
    const made = new Set<number>()
    for (const i of [...list].sort((a, b) => startOf(a.ev) - startOf(b.ev))) {
      const d = at - start, ev: Ev = i.ev.beat !== undefined ? { ...i.ev, beat: i.ev.beat + d } : { ...i.ev, from: i.ev.from! + d, to: i.ev.to! + d }
      const a = startOf(ev), b = ev.to ?? a, block = ev.to !== undefined
      if (b > length || (block && laneItems(next, i.owner, i.kind).some((o) => o.ev.from! < b && o.ev.to! > a))) { skipped++; continue }
      const item = newItem(i.owner, i.kind, ev)
      next = [...next, item]; made.add(item.id)
    }
    if (made.size) { commit({ items: next }); setSelected(made) }
    if (skipped) setNote(`${skipped} event${skipped > 1 ? 's' : ''} did not fit there.`)
  }
  const duplicate = () => { if (chosen.length) { const s = Math.min(...chosen.map((i) => startOf(i.ev))), e = Math.max(...chosen.map((i) => i.ev.to ?? i.ev.beat! + (snap || 1))); paste(chosen, e > s ? e : s + 1) } }
  const resize = (beats: number, repeat: boolean) => {
    setGrow(undefined); setSelected(new Set())
    commit({ base: { ...base, lengthBeats: beats }, items: changeLength(items, length, beats, repeat) })
    if (beats < length) setNote(`Cut to ${beats / 4} bars. Undo brings the rest back.`)
  }
  const submit = () => { setIssues([]); void save({ autoloops: [current] }) }

  const keys = useRef((_e: KeyboardEvent) => {})
  keys.current = (e) => {
    if ((e.target as HTMLElement).closest('input, textarea, select') || json !== undefined || document.querySelector('.screen[inert]')) return
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
    const run = (f: () => void) => { e.preventDefault(); f() }
    if (cmd && k === 's') return run(() => { if (dirty) submit() })
    if (cmd && k === 'z') return run(e.shiftKey ? redo : undo)
    if (cmd && k === 'd') return run(duplicate)
    if (cmd && k === 'a') return run(() => setSelected(new Set(items.filter((i) => owners.has(i.owner)).map((i) => i.id)))) // not what is hidden, or belongs to another venue
    if (cmd && k === 'c' && chosen.length) return run(() => { clipboard.current = chosen })
    if (cmd && k === 'v') return run(() => paste(clipboard.current, playhead.beat))
    if (cmd) return
    if (k === ' ' && !(e.target as HTMLElement).closest('button:not([data-item])')) return run(() => playhead.toggle())
    if (k === 'escape') return setSelected(new Set())
    if ((k === 'backspace' || k === 'delete') && chosen.length) return run(remove)
    if (k.startsWith('arrow') && chosen.length) {
      const by = snap || 0.05, x = k === 'arrowleft' ? -by : k === 'arrowright' ? by : 0, y = k === 'arrowup' ? 1 : k === 'arrowdown' ? -1 : 0
      run(() => commit({ items: moveItems(items, selected, length, x, y * (e.shiftKey ? 10 : 1)) }, 'nudge'))
    }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const toggleJson = async () => {
    if (json === undefined) return setJson(JSON.stringify(current, null, 2))
    if (!jsonEdited || await ask({ title: 'Leave the JSON without using it?', body: <p>Your edits in the text will be lost.</p>, ok: 'Leave it', danger: true })) { setJson(undefined); setIssues([]) }
  }
  const useJson = () => {
    try {
      const next = { ...JSON.parse(json!), id: loop.id, slot: loop.slot } as Autoloop
      if (!next.main || !Array.isArray(next.tracks)) throw new Error('A loop needs "main" and "tracks".')
      commit({ base: next, items: toItems(next) }); setSelected(new Set()); setIssues([]); setJson(undefined)
    } catch (e) { setIssues([{ level: 'error', file: 'JSON', path: '', message: (e as Error).message }]) }
  }

  return (
    <main className="loop-editor">
      <header className="toolbar">
        <button className="icon-button" aria-label="Back to autoloops" onClick={onBack}><Icon name="back" /></button>
        <div className="title"><h1 data-morph={loop.id}><EditableText label="loop" value={base.name} onSave={(name) => commit({ base: { ...base, name } })} /></h1>{base.about?.request && <p className="brief" title={base.about.request}>Made for: {base.about.request}</p>}</div>
        {dirty && <span className="tag">Not saved</span>}
        <span className="grow" />
        <span className="cluster"><button className={`icon-button play ${playing ? 'on' : ''}`} aria-label={playing ? 'Stop' : 'Play'} title="Play or stop (Space)" onClick={() => playhead.toggle()}><Icon name={playing ? 'stop' : 'play'} /></button>
        <label className="inline">BPM<input type="number" min={40} max={220} value={bpm} onChange={(e) => { const v = e.target.valueAsNumber; if (v >= 20 && v <= 300) playhead.setBpm(v) }} /></label></span>
        <span className="cluster"><button className="icon-button" aria-label="Undo" title="Undo (Cmd Z)" disabled={!history.past.length} onClick={undo}><Icon name="undo" /></button>
        <button className="icon-button" aria-label="Redo" title="Redo (Shift Cmd Z)" disabled={!history.future.length} onClick={redo}><Icon name="redo" /></button></span>
        <label className="inline">Length<select aria-label="Length" value={length / 4} onChange={(e) => { const b = Number(e.target.value) * 4; if (b > length && items.length) setGrow(b); else resize(b, false) }}>{[...new Set([...LENGTHS, length / 4])].sort((a, b) => a - b).map((b) => <option key={b} value={b}>{b} bars</option>)}</select></label>
        <label className="inline">Snap<select aria-label="Snap" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>{SNAPS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <span className="cluster"><button className="icon-button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom / 1.5))}><Icon name="minus" /></button>
        <button className="plain zoom" title="Fit the whole loop" onClick={() => setZoom(1)}>{zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
        <button className="icon-button" aria-label="Zoom in" disabled={zoom >= Math.max(16, length / 4)} onClick={() => setZoom(Math.min(Math.max(16, length / 4), zoom * 1.5))}><Icon name="plus" /></button></span>
        <button className="icon-button" aria-label="JSON" title="Edit as JSON" aria-pressed={json !== undefined} onClick={() => void toggleJson()}><Icon name="code" /></button>
        <button className="primary" disabled={!dirty || json !== undefined} onClick={submit}>Save</button>
      </header>
      <Issues issues={issues} />
      {grow && <Dialog title={`Make the loop ${grow / 4} bars long`} onCancel={() => setGrow(undefined)} actions={<><button onClick={() => resize(grow, false)}>Leave them empty</button><button className="primary" onClick={() => resize(grow, true)}>Repeat the first {length / 4} bars</button></>}><p>What should fill bars {length / 4 + 1} to {grow / 4}?</p></Dialog>}
      {json !== undefined ? <section className="json"><textarea aria-label="Loop JSON" spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} /><div className="row"><button className="primary" onClick={useJson}>Use this JSON</button><button onClick={() => { setJson(undefined); setIssues([]) }}>Cancel</button></div></section> : <>
        <Stage project={project} loop={current} playhead={playhead} tree={tree} hidden={hidden} onHide={hide} />
        <div className="workspace">
          <Timeline project={project} tree={tree} owners={owners} toggled={view.toggled} items={items} length={length} selected={selected} snap={snap} zoom={zoom} playhead={playhead} scroll={view.scroll} onSelect={setSelected} onCommit={(i) => commit({ items: i })} onAdd={add} onZoom={setZoom} />
          <aside>
            {chosen.length > 0 && <Inspector project={project} chosen={chosen} length={length} onDelete={remove} onDuplicate={duplicate} onChange={(id, ev) => commit({ items: items.map((i) => (i.id === id ? { ...i, ev } : i)) }, `edit-${id}`)} />}
            <Library project={project} recolour={chosen.length && chosen.every((i) => i.kind === 'colour') ? (ev) => commit({ items: items.map((i) => (selected.has(i.id) ? { ...i, ev: { ...i.ev, ...ev } } : i)) }, 'recolour') : undefined} onAdd={(kind, ev) => add('main', kind, playhead.beat, ev)} />
          </aside>
        </div>
        <footer className="hints">{note ? <b role="status">{note}</b> : <>{HINTS.map(([k, t]) => <span key={k}><kbd>{k}</kbd>{t}</span>)}<span className="grow" /><span>Preview is approximate</span></>}</footer>
      </>}
    </main>
  )
}
