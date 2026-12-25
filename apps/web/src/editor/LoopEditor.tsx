import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Autoloop, Issue } from '../api'
import { shownIn, targetsOf, treeOf } from '../../../../packages/model/src/rig.ts'
import { create, Details } from '../screens/Cues'
import { EditableText, Icon, Issues, useUnsaved, type Save, type ScreenProps } from '../ui'
import { withContext } from '../../../../packages/model/src/context.ts'
import { AiContextField } from '../ai-context'
import { AboutDialog } from '../about'
import { ask, Dialog } from '../dialog'
import { addItem, changed, changeLength, fillSpan, isMark, kindsOf, itemKey, laneItems, LENGTHS, moveItems, newItem, onlyFor, replaceIn, startOf, swapped, TITLES, toItems, toLoop, usedBy, type Ev, type Item, type Kind, type Mark, type Span } from './model'
import { Filter, filterOf, KINDS, type Hidden } from './Filter'
import { Inspector, Library, SpanPanel } from './Panel'
import { Playhead, useBpm, usePlaying } from './playhead'
import { RandomDialog } from './Random'
import { Stage } from './Stage'
import { Timeline } from './Timeline'

const SNAPS: [number, string][] = [[4, '1 bar'], [1, '1 beat'], [0.5, '1/2 beat'], [0.25, '1/4 beat'], [0, 'Off']]
const HINTS = [['Drag', 'move, or resize at an edge'], ['Double-click', 'add'], ['Shift', 'select several'], ['Alt', 'ignore snapping'], ['Space', 'play']] as const
/** Zoom, snap and place on the timeline, kept so that saving does not move the view. */
const views = new Map<string, { snap: number; zoom: number; beat: number; scroll: { left: number; top: number }; toggled: Record<string, boolean>; things: ReadonlySet<string> }>()
interface State { base: Autoloop; items: Item[] }

export function LoopEditor({ project, whole, save, loop, onBack }: ScreenProps & { loop: Autoloop; onBack: () => void }) {
  const [first, setFirst] = useState<State>(() => ({ base: loop, items: toItems(loop) }))
  const [history, setHistory] = useState({ past: [] as State[], now: first, future: [] as State[] })
  const [selected, setSelected] = useState(new Set<number>()), [marked, setSpan] = useState<Span>()
  const [view] = useState(() => { const key = `${location.hash.split('/')[0]}/${loop.id}`, v = views.get(key) ?? { snap: 1, zoom: 1, beat: 0, scroll: { left: 0, top: 0 }, toggled: {}, things: new Set<string>() }; views.set(key, v); return v })
  const [snap, setSnap] = useState(view.snap), [zoom, setZoom] = useState(view.zoom)
  const [json, setJson] = useState<string>(), [issues, setIssues] = useState<Issue[]>([]), [note, setNote] = useState('')
  const [grow, setGrow] = useState<number>(), [about, setAbout] = useState(false), [random, setRandom] = useState(false), [deep, setDeep] = useState(() => !!localStorage.getItem('ssd-deep'))
  const [playhead] = useState(() => { const p = new Playhead(); p.length = loop.lengthBeats; p.beat = view.beat; return p })
  const playing = usePlaying(playhead), bpm = useBpm(playhead)
  const clipboard = useRef<Item[]>([])
  // Which lights have their tracks on the screen. It is about the view, for every loop of the project, and never part of a loop.
  const [hideKey] = useState(() => `ssd-hidden-${location.hash.slice(1).split('/')[0]}`)
  const [hidden, setHidden] = useState(() => { try { return new Set<string>(JSON.parse(localStorage.getItem(hideKey) ?? '[]')) } catch { return new Set<string>() } })
  // The same for kinds of events.
  const awayKey = hideKey.replace('ssd-hidden-', 'ssd-hidden-kinds-')
  const [away, setAway] = useState(() => { try { return new Set<Kind>((JSON.parse(localStorage.getItem(awayKey) ?? '[]') as Kind[]).filter((k) => (KINDS as readonly Kind[]).includes(k))) } catch { return new Set<Kind>() } })
  // Single things belong to what is in this loop, so the choice is kept for this loop only, until the page is loaded again.
  const [things, setThings] = useState(view.things)
  const [lit, setLit] = useState<Mark>()
  // Blocks selected by their colour, and the colours they have been given since: the last one they all have is the one to change. Older ones count again after undo.
  const [byColour, setByColour] = useState<{ ids: Set<number>; colours: Ev[] }>()
  const tree = useMemo(() => treeOf(project.venue), [project]), owners = useMemo(() => new Set(['main', ...shownIn(tree, hidden)]), [tree, hidden])
  // Positions and cues that are only about hidden lights are hidden with them.
  const quiet = useMemo(() => onlyFor(project, hidden), [project, hidden])
  const onScreen = (i: Item) => owners.has(i.owner) && !away.has(filterOf(i.kind)) && !things.has(itemKey(i)) && !quiet.has(usedBy(i) ?? '')
  const { base, items } = history.now, length = base.lengthBeats, dirty = history.now !== first
  const current = useMemo(() => toLoop(base, items), [base, items])
  const chosen = items.filter((i) => selected.has(i.id))
  // Selected beats without anything in them. They go when an event is selected, or when their track or all their lanes are no longer there.
  const span = marked && !chosen.length && marked.to <= length && owners.has(marked.owner) && marked.kinds.some((k) => !away.has(filterOf(k))) ? marked : undefined, spanTarget = useMemo(() => targetsOf(project.venue).find((t) => t.id === span?.owner), [project, span])
  const oneColour = byColour?.ids === selected && chosen.length ? byColour.colours.findLast((ev) => chosen.every((i) => isMark(i, { kind: 'colour', ev }))) : undefined
  const tracks = useMemo(() => new Set(['main', ...shownIn(tree, new Set())]), [tree]) // all of this venue

  useEffect(() => () => playhead.stop(), [playhead])
  useEffect(() => { playhead.length = length; if (playhead.beat > length) playhead.seek(0) }, [playhead, length])
  useEffect(() => { view.snap = snap; view.zoom = zoom }, [view, snap, zoom])
  useEffect(() => playhead.subscribe(() => { view.beat = playhead.beat }), [view, playhead])
  const jsonEdited = json !== undefined && json !== JSON.stringify(current, null, 2)
  useUnsaved(dirty || jsonEdited)
  // The other way round: choosing something else in the timeline lets go of what the library pointed out.
  useEffect(() => { if (lit && items.some((i) => selected.has(i.id) && !isMark(i, lit))) setLit(undefined) }, [selected, items, lit])
  useEffect(() => { if (chosen.length) setSpan(undefined) }, [chosen.length])
  useEffect(() => { if (note) { const t = setTimeout(() => setNote(''), 4000); return () => clearTimeout(t) } }, [note])

  /** Choosing lights in one venue leaves the choice made in another. What goes off the screen is no longer selected, so no key can change it unseen. */
  const filter = ({ lights: next, kinds, things: single }: Hidden) => {
    const here = new Set(project.venue.fixtures.map((f) => f.id)), all = new Set([...[...hidden].filter((id) => !here.has(id)), ...next]), left = new Set(['main', ...shownIn(tree, all)]), gone = onlyFor(project, all)
    setHidden(all); setAway(new Set(kinds)); setThings(single); view.things = single; localStorage.setItem(hideKey, JSON.stringify([...all])); localStorage.setItem(awayKey, JSON.stringify([...kinds]))
    setSelected((now) => new Set(items.filter((i) => now.has(i.id) && left.has(i.owner) && !gone.has(usedBy(i) ?? '') && !kinds.has(filterOf(i.kind)) && !single.has(itemKey(i))).map((i) => i.id)))
  }
  /** Selects every place where something from the library is used, as clicking them all in the timeline would; the same again lets go. */
  const find = (mark: Mark | undefined) => {
    const found = mark ? items.filter((i) => isMark(i, mark)) : [], here = found.filter(onScreen), unseen = found.length - here.length, ids = new Set(here.map((i) => i.id)) // what is hidden is never changed unseen
    setLit(found.length ? mark : undefined)
    setSelected(ids); setByColour(mark?.kind === 'colour' ? { ids, colours: [mark.ev] } : undefined)
    if (here.length === 1) void openDetails(here[0]!)
    setNote(!mark ? '' : !found.length ? 'That is not in this loop yet. Drag it onto a track to add it.' : `Found in ${found.length} place${found.length > 1 ? 's' : ''}${unseen ? `, ${unseen === found.length ? '' : `${unseen} `}hidden by the filter` : ''}.${here.length ? mark.kind === 'colour' ? ' Click another colour to change it, Escape to let go.' : ' Drag, copy or delete them together, Escape to let go.' : ''}`)
  }

  /** Rapid edits to the same field, such as dragging a slider, become one undo step. */
  const lastEdit = useRef({ key: '', at: 0 })
  const commit = useCallback((next: Partial<State> | ((now: State) => Partial<State>), key = '') => {
    const merge = key !== '' && lastEdit.current.key === key && Date.now() - lastEdit.current.at < 1000
    lastEdit.current = { key, at: Date.now() }
    setHistory((h) => ({ past: merge && h.past.length ? h.past : [...h.past.slice(-99), h.now], now: { ...h.now, ...(typeof next === 'function' ? next(h.now) : next) }, future: [] }))
  }, [])
  const undo = () => { lastEdit.current.key = ''; setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h)) }
  const redo = () => { lastEdit.current.key = ''; setHistory((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1) } : h)) }

  const add = (owner: string, kind: Kind, beat: number, ev?: Ev) => {
    if (away.has(filterOf(kind))) return setNote(`${TITLES[kind]} is hidden by the filter now. Show it to add something there.`)
    const first = (list: { id: string }[]) => (list.find((x) => !quiet.has(x.id)) ?? list[0])?.id ?? ''
    const given: Ev = ev ?? (kind === 'positions' ? { position: first(project.venue.positions) } : kind === 'cues' ? { cue: first(project.venue.attributeCues) } : {})
    if (quiet.has(given.position ?? given.cue ?? '')) return setNote('That is only for lights that are hidden now. Show them to add it.')
    const made = addItem(items, length, owner, kind, beat, given)
    if (!made) return setNote(`There is no room for that on the ${TITLES[kind].toLowerCase()} track here.`)
    if (things.has(itemKey(made.item))) return setNote('That is hidden by the filter now. Show it to add it.')
    commit({ items: made.items }); setSelected(new Set([made.item.id]))
  }
  /** What is hidden by the filter as a single thing comes back when it is made anew. */
  const reveal = (made: Item[]) => { const mine = new Set(made.map(itemKey)); if ([...mine].some((k) => things.has(k))) { const left = new Set([...things].filter((k) => !mine.has(k))); setThings(left); view.things = left } }
  /** Puts something in the selected beats, on their track. */
  const fill = (kind: Kind, ev?: Ev) => {
    if (!span) return
    const what = TITLES[kind].toLowerCase()
    if (!kindsOf(spanTarget).includes(kind)) return setNote(`The selected track takes no ${what}.${kind === 'cues' ? ' Select beats on the main track for that.' : ''}`)
    if (away.has(filterOf(kind))) return setNote(`${TITLES[kind]} is hidden by the filter now. Show it to add something there.`)
    if (quiet.has(ev?.position ?? ev?.cue ?? '')) return setNote('That is only for lights that are hidden now. Show them to add it.')
    const next = fillSpan(items, length, span, kind, ev)
    if (!next) return setNote(`The ${what} track has something in these beats already.`)
    commit({ items: next.items }); setSelected(next.made); reveal(next.items.filter((i) => next.made.has(i.id)))
  }
  const remove = () => { if (chosen.length) { commit({ items: items.filter((i) => !selected.has(i.id)) }); setSelected(new Set()) } }
  const paste = (all: Item[], at: number) => {
    const list = all.filter(onScreen)
    if (!list.length) return all.length ? setNote('That is hidden by the filter now. Show it to paste it.') : undefined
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
  const submit = async () => { if (await mayDrop()) { setIssues([]); void save({ autoloops: [{ ...current, ...withContext(current.about, current.about?.context ?? '') }] }) } }

  // The position or cue of the chosen event opens in the panel of its own screen. With unsaved edits it stays there, whatever is chosen next, until they are saved or given up.
  const [held, setHeld] = useState<string>(), holds = useRef<string>(undefined), [saving, setSaving] = useState(false)
  const hold = useCallback((id: string | undefined) => { holds.current = id; setHeld(id) }, [])
  const only = chosen.length === 1 ? chosen[0] : undefined, details = held ?? (only && usedBy(only))
  const mayDrop = async () => !holds.current || ask({ title: 'Lose your unsaved edits?', body: <p>Your edits to the position or attribute cue are not saved yet and will be lost.</p>, ok: 'Continue without saving', danger: true })
  const openDetails = async (i: Item) => { const id = usedBy(i); if (id && holds.current && id !== holds.current && await mayDrop()) hold(undefined) }
  const closeDetails = async () => { if (await mayDrop()) { hold(undefined); setSelected(new Set()) } }
  /** The project with this loop as it is on the screen, so the panel counts it among the uses. */
  const wholeNow = useMemo(() => ({ ...whole, autoloops: whole.autoloops.map((l) => (l.id === loop.id ? current : l)) }), [whole, loop.id, current])
  /** Puts another position or cue in the place of a deleted one, or removes its events, also in what undo and paste bring back. */
  const swap = (id: string, to: string | null) => {
    const inItems = (list: Item[]) => list.flatMap((i) => (usedBy(i) !== id ? [i] : to ? [{ ...i, ev: { ...i.ev, ...(i.kind === 'positions' ? { position: to } : { cue: to }) } }] : []))
    const done = new Map<State, State>(), inState = (s: State) => { const made = done.get(s) ?? { ...s, items: inItems(s.items) }; done.set(s, made); return made }
    setFirst(inState); setHistory((h) => ({ past: h.past.map(inState), now: inState(h.now), future: h.future.map(inState) }))
    clipboard.current = inItems(clipboard.current)
  }
  /** Saves the position or cue at once and leaves unsaved work on the loop alone. */
  const saveDetails: Save = async (asked) => {
    setSaving(true)
    try {
      const next = await save(asked, { keep: true })
      if (next && typeof asked !== 'function') for (const id of asked.delete ?? []) { hold(undefined); swap(id, asked.replace?.[id] ?? null) }
      return next
    } finally { setSaving(false) }
  }
  /** The copy takes the place of the original in the chosen event, so it can be changed for this loop only. */
  const copyDetails = async () => {
    if (!only) return
    const kind = only.kind === 'positions' ? 'positions' : 'attributeCues', from = project.venue[kind].find((x) => x.id === usedBy(only)), id = from && await create(project, saveDetails, kind, from)
    if (id) commit((now) => ({ items: now.items.map((i) => (i.id === only.id ? { ...i, ev: { ...i.ev, ...(kind === 'positions' ? { position: id } : { cue: id }) } } : i)) }))
  }

  const keys = useRef((_e: KeyboardEvent) => {})
  keys.current = (e) => {
    if ((e.target as HTMLElement).closest('input, textarea, select, .details') || json !== undefined || document.querySelector('.screen[inert]')) return
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
    const run = (f: () => void) => { e.preventDefault(); f() }
    if (cmd && k === 's') return run(() => { if (dirty) void submit() })
    if (cmd && k === 'z') return run(e.shiftKey ? redo : undo)
    if (cmd && k === 'd') return run(duplicate)
    if (cmd && k === 'a') return run(() => setSelected(new Set(items.filter(onScreen).map((i) => i.id)))) // not what is hidden, or belongs to another venue
    if (cmd && k === 'c' && chosen.length) return run(() => { clipboard.current = chosen })
    if (cmd && k === 'v') return run(() => paste(clipboard.current, span?.from ?? playhead.beat))
    if (cmd) return
    if (k === ' ' && !(e.target as HTMLElement).closest('button:not([data-item])')) return run(() => playhead.toggle())
    if (k === 'escape') { setLit(undefined); setSpan(undefined); return setSelected(new Set()) }
    if ((k === 'backspace' || k === 'delete') && chosen.length) return run(remove)
    if (k.startsWith('arrow') && chosen.length) {
      const by = snap || 0.05, x = k === 'arrowleft' ? -by : k === 'arrowright' ? by : 0, y = k === 'arrowup' ? 1 : k === 'arrowdown' ? -1 : 0
      run(() => commit({ items: moveItems(items, selected, length, x, y * (e.shiftKey ? 10 : 1)) }, 'nudge'))
    }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const toggleJson = async () => {
    if (json === undefined) return await mayDrop() ? setJson(JSON.stringify(current, null, 2)) : undefined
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
        <button className="icon-button" aria-label="Edit name and AI Context" title={base.about?.context ? `Name and AI Context\n${base.about.context}` : 'Name and AI Context'} disabled={json !== undefined} onClick={() => setAbout(true)}><Icon name="edit" /></button>
        {about && <AboutDialog what="loop" id={base.id} ok="Use it" name={base.name} context={base.about?.context ?? ''} close={() => setAbout(false)} onSave={(name, context) => commit((now) => ({ base: { ...now.base, name, ...withContext(now.base.about, context) } }))} />}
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
        <button className="primary" disabled={!dirty || json !== undefined} onClick={() => void submit()}>Save</button>
      </header>
      <Issues issues={issues} />
      {random && <RandomDialog project={project} items={items} chosen={chosen} span={span} length={length} bpm={bpm} owners={owners} away={away} onCancel={() => setRandom(false)} onUse={({ kind, owner, from, to, events }) => {
        const next = replaceIn(items, length, owner, kind, from, to, events)
        setRandom(false); commit({ items: next.items }); setSelected(next.made)
        // The filter can hide single colours and strobes. New ones are always shown.
        reveal(next.items.filter((i) => next.made.has(i.id)))
      }} />}
      {grow && <Dialog title={`Make the loop ${grow / 4} bars long`} onCancel={() => setGrow(undefined)} actions={<><button onClick={() => resize(grow, false)}>Leave them empty</button><button className="primary" onClick={() => resize(grow, true)}>Repeat the first {length / 4} bars</button></>}><p>What should fill bars {length / 4 + 1} to {grow / 4}?</p></Dialog>}
      {json !== undefined ? <section className="json"><textarea aria-label="Loop JSON" spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} /><div className="row"><button className="primary" onClick={useJson}>Use this JSON</button><button onClick={() => { setJson(undefined); setIssues([]) }}>Cancel</button></div></section> : <>
        <Stage project={project} loop={current} playhead={playhead} tree={tree} deep={deep} />
        <div className="above">
          <Filter project={project} tree={tree} items={items.filter((i) => tracks.has(i.owner))} chosen={chosen} hidden={{ lights: hidden, kinds: away, things }} onChange={filter} />
          <button aria-pressed={deep} title="Show the loop in your room, in 3D" onClick={() => { setDeep(!deep); localStorage.setItem('ssd-deep', deep ? '' : '1') }}><Icon name="live" />3D</button>
          <button title="Fill bars with random colours, intensity or strobes" onClick={() => { playhead.stop(); setRandom(true) }}><Icon name="dice" />Random</button>
        </div>
        <div className="workspace">
          <Timeline project={project} lit={lit} away={away} tree={tree} owners={owners} isShown={(i) => onScreen(i) || (selected.has(i.id) && owners.has(i.owner)) /* changing the chosen event does not make it vanish */} toggled={view.toggled} items={items} length={length} selected={selected} span={span} snap={snap} zoom={zoom} playhead={playhead} scroll={view.scroll} onSelect={(ids, beats) => { setSelected(ids); setSpan(beats); if (!ids.size) setLit(undefined) }} onOpen={(i) => void openDetails(i)} onCommit={(i) => commit({ items: i })} onAdd={add} onZoom={setZoom} />
          <aside>
            {chosen.length > 0 && <Inspector project={project} onTone={(shape, c) => void save({ movementColours: { [shape]: c ?? null } }, { keep: true })} chosen={chosen} length={length} onDelete={remove} onDuplicate={duplicate} onChange={(id, ev) => commit({ items: items.map((i) => (i.id === id ? { ...i, ev } : i)) }, `edit-${id}`)} />}
            {span && <SpanPanel project={project} span={span} target={spanTarget} onFill={fill} onRandom={() => { playhead.stop(); setRandom(true) }} onClear={() => setSpan(undefined)} />}
            {!chosen.length && !span && !details && <section aria-label="About this loop"><header><h2>About this loop</h2></header><AiContextField about={base.id} value={base.about?.context ?? ''} placeholder="Slow and warm for the first dance. The heads lead, the washes only breathe." onChange={(context) => commit((now) => ({ base: { ...now.base, ...withContext(now.base.about, context) } }), 'context')} /></section>}
            {details && <div className="details" data-tab={project.venue.positions.some((p) => p.id === details) ? 'positions' : 'cues'} inert={saving}><Details id={details} project={project} whole={wholeNow} save={saveDetails} close={() => void closeDetails()} copy={() => void copyDetails()} onDirty={hold} /></div>}
            <Library project={project} items={items} lit={lit} span={span} onFind={find} swap={oneColour} recolour={chosen.length && chosen.every((i) => i.kind === 'colour') ? (ev, from) => {
              commit({ items: items.map((i) => (selected.has(i.id) ? { ...i, ev: from ? swapped(i.ev, from, ev) : changed(i.ev, ev) } : i)) }, 'recolour')
              if (byColour?.ids === selected) setByColour({ ids: selected, colours: [...byColour.colours, { start: ev.start ?? ev.end!, end: ev.start ?? ev.end!, startExtra: ev.startExtra ?? ev.endExtra, endExtra: ev.startExtra ?? ev.endExtra }] })
            } : undefined} onAdd={(kind, ev) => span ? fill(kind, ev) : add('main', kind, playhead.beat, ev)} />
          </aside>
        </div>
        <footer className="hints">{note ? <b role="status">{note}</b> : <>{HINTS.map(([k, t]) => <span key={k}><kbd>{k}</kbd>{t}</span>)}<span className="grow" /><span>Preview is approximate</span></>}</footer>
      </>}
    </main>
  )
}
