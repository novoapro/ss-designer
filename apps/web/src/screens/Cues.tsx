import { bodyOf } from '../../../../packages/model/src/body.ts'
import { placesIn } from '../../../../packages/model/src/playback.ts'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointer, type ReactNode } from 'react'
import type { Fixture, LookFixture, Project } from '../api'
import { directionText, headSetup, motorSigns } from '../../../../packages/model/src/direction.ts'
import { BulkBar, copyNames, useSelection } from '../bulk'
import { Dialog } from '../dialog'
import { AiContextField } from '../ai-context'
import { BEAM } from '../live/show'
import { InRoom, Lights } from '../lights'
import { EditableText, fill, fixtureLabel, Icon, mayLose, Num, Page, useUnsaved, type Openable, type Save, type ScreenProps } from '../ui'
import { eventCodes } from '../../../../packages/model/src/event-codes.ts'
import { autoTone, KindMark, tone as toneStyle, ToneField } from '../marks'
import { FixtureWidget, headPose, TopView } from '../widgets'

type Position = Project['venue']['positions'][number]
type Cue = Project['venue']['attributeCues'][number]
type Kind = 'positions' | 'attributeCues'

const usesOf = (p: Project, id: string) => [
  ...p.autoloops.filter((l) => placesIn(l).some((q) => q.position === id) || l.main.cues?.some((q) => q.cue === id)).map((l) => ({ ...l, tab: 'autoloops' })),
  ...p.staticLooks.filter((l) => l.fixtures.some((f) => f.position === id)).map((l) => ({ ...l, tab: 'looks' })),
]
/** The part of a position or cue that is about the lights of the venue on the screen. */
const here = <T extends { fixture: string }>(p: Project, list: T[]) => list.filter((x) => p.venue.fixtures.some((f) => f.id === x.fixture))
const summary = (p: Project, c: Cue) => [...new Set(here(p, c.settings).map((s) => `${s.attribute} ${s.value}`))].join(', ')
const fresh = (name: string, taken: string[]) => { let out = name; for (let n = 2; taken.includes(out); n++) out = `${name} ${n}`; return out }

/** Saves a new position or cue, or a copy of one, and gives its id. */
export async function create(project: Project, save: Save, tab: Kind, from?: Position | Cue) {
  const { positions, attributeCues } = project.venue
  const list = tab === 'positions' ? positions : attributeCues, name = fresh(from ? `${from.name.slice(0, 55)} copy` : tab === 'positions' ? 'New position' : 'New cue', list.map((x) => x.name))
  const aim = (from as Position | undefined)?.aim ?? project.venue.fixtures.filter((f) => f.capabilities.position).map((f) => positions[0]?.aim.find((a) => a.fixture === f.id) ?? { fixture: f.id, pan: 50, tilt: 50 })
  const old = from && project.context[tab][from.id], shade = from && project.context.eventColours?.[from.id], kept = { ...(old ? { context: old } : {}), ...(shade ? { colour: shade } : {}) }
  const next = await save(tab === 'positions' ? { positions: [{ name, aim, ...kept }] } : { attributeCues: [{ name, settings: (from as Cue | undefined)?.settings ?? [], ...kept }] })
  return next?.project.venue[tab].find((x) => x.name === name)?.id
}

/** The Positions and Attribute cues screens: the same list in a different form. A position opens beside the list, a cue in an editor like that of a static look. */
export function Cues({ project, whole, save, open, setOpen, tab }: ScreenProps & Openable & { tab: Kind }) {
  const { positions, attributeCues } = project.venue
  const cue = tab === 'attributeCues' ? attributeCues.find((c) => c.id === open) : undefined, position = tab === 'positions' ? positions.find((p) => p.id === open) : undefined
  const [find, setFind] = useState('')
  const [draft, setDraft] = useState<{ id: string; aim: Position['aim'] }>()
  const codes = eventCodes(project.venue), hit = (name: string, text = '', id = '') => `${name} ${text} ${codes.get(id) ?? ''}`.toLowerCase().includes(find.toLowerCase())
  const uses = useMemo(() => new Map([...positions, ...attributeCues].map((x) => [x.id, usesOf(whole, x.id).length])), [whole, positions, attributeCues])

  const add = async (from?: Position | Cue) => {
    if (!await mayLose()) return
    const made = await create(project, save, tab, from)
    if (made) setOpen(made)
  }

  const groups = new Map<string, Cue[]>()
  for (const c of attributeCues) if (hit(c.name, project.context.attributeCues[c.id], c.id)) { const g = / - /.test(c.name) ? c.name.split(' - ')[0]!.trim() : 'Other'; groups.set(g, [...(groups.get(g) ?? []), c]) }
  const count = (id: string) => { const n = uses.get(id) ?? 0; return <small className="uses">{n ? `Used ${n}×` : 'Unused'}</small> }
  const list: (Position | Cue)[] = tab === 'positions' ? positions : attributeCues, context = project.context[tab]
  const visible = tab === 'positions' ? positions.filter((p) => hit(p.name, context[p.id], p.id)).map((p) => p.id) : [...groups.values()].flat().map((c) => c.id)
  const sel = useSelection(tab === 'positions' ? positions.map((p) => p.id) : attributeCues.map((c) => c.id), visible)
  const usedBy = new Set(sel.ids.flatMap((id) => usesOf(whole, id).map((u) => u.id))).size
  const duplicateAll = () => {
    const from = list.filter((x) => sel.has(x.id)), names = copyNames(from.map((x) => x.name), list.map((x) => x.name))
    const copies = from.map(({ id, ...x }, i) => ({ ...x, name: names[i]!, ...(context[id] ? { context: context[id] } : {}), ...(project.context.eventColours?.[id] ? { colour: project.context.eventColours[id] } : {}) }))
    return save({ [tab]: copies }, { quiet: true })
  }
  const unused = visible.filter((id) => !uses.get(id))
  const search = <input type="search" placeholder="Find by name or AI Context" aria-label="Find by name or AI Context" value={find} onChange={(e) => setFind(e.target.value)} />
  if (cue) return <CueEditor key={cue.id} whole={whole} project={project} save={save} cue={cue} onBack={() => setOpen()} copy={() => void add(cue)} />
  return (
    <Page title={tab === 'positions' ? 'Positions' : 'Attribute cues'} note={tab === 'positions' ? `${positions.length} places for the moving heads to point` : `${attributeCues.length} saved settings, such as gobos, patterns and smoke`} bulk={sel.active && <BulkBar sel={sel} what={tab === 'positions' ? 'position' : 'cue'} items={list} save={save} search={search} duplicate={duplicateAll} uses={usedBy} />}
      actions={<>{search}{unused.length > 0 && <button onClick={() => sel.set(unused, true)}>Select {unused.length} unused</button>}<button className="primary" onClick={() => void add()}><Icon name="plus" />{tab === 'positions' ? 'New position' : 'New cue'}</button></>}
      side={tab === 'positions' && (position ? <PositionPanel key={position.id} onDraft={setDraft} whole={whole} project={project} save={save} position={position} close={() => setOpen()} copy={() => void add(position)} />
        : <p className="hint">Choose a position to change where the heads point, or to say what it is for. AI Context helps an agent pick the right one.</p>)}>
      {!list.length && <p className="muted">{tab === 'positions' ? 'There are no positions. Create one to aim the moving heads.' : 'There are no attribute cues. Create one to use gobos, patterns or smoke.'}</p>}
      {tab === 'positions' ? <div className="tiles">{positions.filter((p) => hit(p.name, project.context.positions[p.id], p.id)).map((p) => (
        <div key={p.id} data-flip={p.id} className={`pickable ${sel.has(p.id) ? 'picked' : ''}`}>{sel.box(p.id, p.name)}<button className="tile" aria-pressed={open === p.id} onClick={(e) => sel.press(e, p.id, () => setOpen(p.id))}>
          <span className="heads">{(draft?.id === p.id ? draft.aim : here(project, p.aim)).map((a) => <FixtureWidget key={a.fixture} type="moving-head" body={bodyOf(project.venue.fixtures.find((f) => f.id === a.fixture)!, project.context)} glow={{ level: 80, colour: BEAM, pose: headPose(project, a.fixture, a) }} />)}</span>
          <b><KindMark kind="positions" style={toneStyle(project, 'positions', p.id)} />{p.name}<code className="code" aria-hidden title="Its code on the timeline">{codes.get(p.id)}</code></b><span className="note">{project.context.positions[p.id] ?? 'No AI Context'}</span>{count(p.id)}
        </button></div>
      ))}</div> : [...groups].map(([name, list]) => (
        <section key={name} className="rows" aria-label={name}><h2>{sel.group(list.map((c) => c.id), name)}{name}</h2>{list.map((c) => (
          <div key={c.id} data-flip={c.id} className={`pickable ${sel.has(c.id) ? 'picked' : ''}`}>{sel.box(c.id, c.name)}<button className="line" onClick={(e) => sel.press(e, c.id, () => setOpen(c.id))}><b><KindMark kind="cues" style={toneStyle(project, 'cues', c.id)} /><span data-morph={c.id}>{c.name.includes(' - ') ? c.name.split(' - ').slice(1).join(' - ').trim() : c.name}</span><code className="code" aria-hidden title="Its code on the timeline">{codes.get(c.id)}</code></b><span className="note">{project.context.attributeCues[c.id] ?? ''}</span><code>{summary(project, c) || (c.settings.length ? 'Sets nothing in this venue' : 'Sets nothing')}</code>{count(c.id)}</button></div>
        ))}</section>
      ))}
    </Page>
  )
}

const inUse = (n: number) => `${n} loop${n > 1 ? 's' : ''} or look${n > 1 ? 's' : ''}`
/** Asks before deleting, and what should take its place where it is used. */
function RemoveDialog({ project, whole, save, kind, item, cancel, done }: { project: Project; whole: Project; save: Save; kind: Kind; item: Position | Cue; cancel: () => void; done: () => void }) {
  const uses = usesOf(whole, item.id), [to, setTo] = useState('')
  const remove = async () => { cancel(); if (await save({ ...(uses.length ? { replace: { [item.id]: to || null } } : {}), delete: [item.id] })) done() }
  return <Dialog title={`Delete ${item.name}?`} danger onCancel={cancel} onSubmit={() => void remove()} actions={<button className="danger">{uses.length && to ? 'Replace and delete' : 'Delete'}</button>}>
    {uses.length > 0 ? <><p>It is used in {inUse(uses.length)}.</p><label className="field"><span>Replace with</span><select value={to} onChange={(e) => setTo(e.target.value)}><option value="">Nothing, remove those events</option>{project.venue[kind].filter((x) => x.id !== item.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label></> : <p>Nothing uses this {kind === 'positions' ? 'position' : 'cue'}. You can undo it.</p>}
  </Dialog>
}
function UsedIn({ whole, id }: { whole: Project; id: string }) {
  const uses = usesOf(whole, id)
  return uses.length ? <details><summary>Used in {inUse(uses.length)}</summary><ul className="links">{uses.map((u) => <li key={u.id}><a href={`${location.hash.split('/')[0]}/${u.tab}/${u.id}`}>{u.name}</a></li>)}</ul></details> : null
}

/** Shared frame: name, context, uses, copy, delete with replacement, save. */
function Panel({ project, whole, save, kind, item, name, context, shade, setName, setContext, setShade, dirty, onSave, close, copy, onDirty, children }: {
  project: Project; whole: Project; save: Save; kind: Kind; item: Position | Cue; name: string; context: string; shade: string | undefined; setName: (v: string) => void; setContext: (v: string) => void; setShade: (v: string | undefined) => void
  dirty: boolean; onSave: () => void; close: () => void; copy: () => void; onDirty?: OnDirty | undefined; children: ReactNode
}) {
  const uses = usesOf(whole, item.id), what = kind === 'positions' ? 'position' : 'cue', [removing, setRemoving] = useState(false)
  useUnsaved(dirty)
  useEffect(() => { if (dirty && onDirty) { onDirty(item.id); return () => onDirty(undefined) } }, [dirty, onDirty, item.id])
  return (
    <section className="panel" aria-label={item.name}>
      <header><div className="row"><h2>{kind === 'positions' ? 'Position' : 'Attribute cue'}</h2><span className="code" title="Its code on the timeline" style={toneStyle(project, kind === 'positions' ? 'positions' : 'cues', item.id)}>{eventCodes(project.venue).get(item.id)}</span></div><div className="row"><button className="icon-button" aria-label={`Duplicate ${what}`} title={dirty ? 'Save first' : 'Duplicate'} disabled={dirty} onClick={copy}><Icon name="copy" /></button><button className="icon-button danger" aria-label={`Delete ${what}`} title="Delete" onClick={() => setRemoving(true)}><Icon name="trash" /></button><button className="icon-button" aria-label="Close" onClick={close}><Icon name="close" /></button></div></header>
      {removing && <RemoveDialog {...{ project, whole, save, kind, item }} cancel={() => setRemoving(false)} done={close} />}
      <label className="field"><span>Name</span><input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} /></label>
      <AiContextField about={item.id} value={context} placeholder={kind === 'positions' ? 'Both beams cross over the dance floor. Good for a chorus.' : 'Star shapes on the ceiling. Good for slow songs.'} onChange={setContext} />
      <ToneField value={shade} auto={autoTone(project, kind === 'positions' ? 'positions' : 'cues', item.id)} onChange={setShade} />
      {children}
      <UsedIn whole={whole} id={item.id} />
      <footer><button className="primary" disabled={!dirty || !name.trim()} onClick={onSave}>Save {what}</button>{dirty && uses.length > 0 && <small>Changes every loop and look that uses it.</small>}</footer>
    </section>
  )
}
/** Told the id while the panel has unsaved edits, and undefined once it has none. */
type OnDirty = (id: string | undefined) => void
interface PanelProps { project: Project; whole: Project; save: Save; close: () => void; copy: () => void; onDirty?: OnDirty | undefined }

/** The panel of a position or cue on another screen. It starts afresh when what is saved changes, such as after its own save. */
export function Details({ id, ...rest }: PanelProps & { id: string }) {
  const { venue, context } = rest.project, position = venue.positions.find((p) => p.id === id), cue = venue.attributeCues.find((c) => c.id === id)
  if (position) return <PositionPanel key={JSON.stringify([position, context.positions[id], context.eventColours?.[id]])} {...rest} position={position} />
  return cue ? <CuePanel key={JSON.stringify([cue, context.attributeCues[id], context.eventColours?.[id]])} {...rest} cue={cue} /> : null
}

function PositionPanel({ project, whole, save, position, close, copy, onDirty, onDraft }: PanelProps & { position: Position; onDraft?: (d?: { id: string; aim: Position['aim'] }) => void }) {
  const old = project.context.positions[position.id] ?? '', was = project.context.eventColours?.[position.id], [shade, setShade] = useState(was)
  const [name, setName] = useState(position.name), [context, setContext] = useState(old), [aim, setAim] = useState(() => here(project, position.aim)), [together, setTogether] = useState(false)
  const heads = project.venue.fixtures.filter((f) => f.capabilities.position)
  const moved = aim.filter((a) => !position.aim.some((b) => b.fixture === a.fixture && b.pan === a.pan && b.tilt === a.tilt))
  const pad = useRef<HTMLDivElement>(null)
  useEffect(() => { onDraft?.({ id: position.id, aim }); return () => onDraft?.() }, [aim, onDraft, position.id])
  // The pad is laid out as seen from the room: dragging right or up moves the beam right or up, however the head is mounted.
  const signs = new Map(project.venue.fixtures.map((f) => [f.id, motorSigns(headSetup(project.venue, project.context, f.id), project.venue, f.id)]))
  const flip = (v: number, sign: 1 | -1) => (sign === 1 ? v : 100 - v)
  const spot = (a: Position['aim'][number]) => ({ x: flip(a.pan, signs.get(a.fixture)!.pan), y: flip(a.tilt, signs.get(a.fixture)!.tilt) })
  // Venues use a small part of the full range, so the pad shows that part unless asked for everything.
  const [full, setFull] = useState(false)
  const span = (get: (a: Position['aim'][number]) => number): [number, number] => {
    if (full) return [0, 100]
    const used = [...project.venue.positions.flatMap((p) => here(project, p.aim)), ...aim].map(get), lo = Math.min(...used), hi = Math.max(...used), room = Math.max(6, (hi - lo) * 0.25)
    return [Math.max(0, Math.min(lo - room, ...aim.map(get))), Math.min(100, Math.max(hi + room, ...aim.map(get)))]
  }
  const [x0, x1] = span((a) => spot(a).x), [y0, y1] = span((a) => spot(a).y)
  const at = (a: Position['aim'][number]) => { const s = spot(a); return { left: `${((s.x - x0) / (x1 - x0)) * 100}%`, bottom: `${((s.y - y0) / (y1 - y0)) * 100}%` } }
  const round = (v: number) => Math.round(v * 100) / 100
  const shift = (from: Position['aim'], id: string, dx: number, dy: number, box = [0, 100, 0, 100]) => setAim(from.map((a) => {
    if (a.fixture !== id && !together) return a
    const s = spot(a), sign = signs.get(a.fixture)!, x = Math.min(box[1]!, Math.max(box[0]!, s.x + dx)), y = Math.min(box[3]!, Math.max(box[2]!, s.y + dy))
    return { ...a, pan: dx ? round(flip(x, sign.pan)) : a.pan, tilt: dy ? round(flip(y, sign.tilt)) : a.tilt }
  }))
  const drag = (e: RPointer<HTMLButtonElement>, id: string) => {
    const r = pad.current!.getBoundingClientRect(), x = e.clientX, y = e.clientY, from = aim, dot = e.currentTarget
    dot.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => shift(from, id, ((m.clientX - x) / r.width) * (x1 - x0), ((y - m.clientY) / r.height) * (y1 - y0), [x0, x1, y0, y1])
    const up = () => { dot.removeEventListener('pointermove', move); dot.removeEventListener('pointerup', up); dot.removeEventListener('pointercancel', up) }
    dot.addEventListener('pointermove', move); dot.addEventListener('pointerup', up); dot.addEventListener('pointercancel', up)
  }
  const nudge = (e: KeyboardEvent, id: string) => {
    const s = e.shiftKey ? 5 : 0.5, d = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] } as Record<string, [number, number]>)[e.key]
    if (d) { e.preventDefault(); shift(aim, id, ...d) }
  }
  /** Heads aimed at the same spot are drawn side by side, so each can still be grabbed. */
  const beside = (a: Position['aim'][number], i: number) => { const near = aim.filter((b) => Math.abs(spot(a).x - spot(b).x) < (x1 - x0) * 0.07 && Math.abs(spot(a).y - spot(b).y) < (y1 - y0) * 0.09); return near.length > 1 ? (near.indexOf(aim[i]!) - (near.length - 1) / 2) * 25 : 0 }
  const title = (id: string) => { const f = project.venue.fixtures.find((x) => x.id === id)!; return `${fixtureLabel(f, project.context)}, DMX ${f.dmx.start}` }
  return (
    <Panel {...{ project, whole, save, close, copy, onDirty, name, context, shade, setName, setContext, setShade }} kind="positions" item={position} dirty={moved.length > 0 || name !== position.name || context !== old || shade !== was}
      onSave={() => void save({ positions: [{ id: position.id, name: name.trim(), ...(moved.length ? { aim: moved } : {}), ...(context !== old ? { context } : {}), ...(shade !== was ? { colour: shade ?? null } : {}) }] })}>
      <div className="row between"><h3>Where the heads point</h3>{position.aim.length > 0 && <a className="button" title="In your room, as it was last saved" href={`${location.hash.split('/')[0]}/live/${position.id}`}><Icon name="live" />See in 3D</a>}</div>
      {!aim.length ? <><p className="muted">{heads.length ? 'This position is not set for the heads of this venue, so they stay where they are when it is used.' : 'This venue has no moving heads.'}</p>{heads.length > 0 && <button onClick={() => setAim(heads.map((f) => ({ fixture: f.id, pan: headSetup(project.venue, project.context, f.id).frontPan, tilt: 75 })))}>Set it for this venue</button>}</> : <>
      <div className="aims">{aim.map((a, i) => { const pose = headPose(project, a.fixture, a)!; return <figure key={a.fixture}><b>{i + 1}</b><div className="showcase"><FixtureWidget type="moving-head" body={bodyOf(project.venue.fixtures.find((f) => f.id === a.fixture)!, project.context)} glow={{ level: 90, colour: BEAM, pose }} /><TopView pose={pose} colour={BEAM} /></div><figcaption>{directionText(pose)}</figcaption></figure> })}</div>
      <p className="muted">Large: seen from the room. Small: seen from above, with the room at the bottom.</p>
      <div className="field">
        <div className="pad" ref={pad}>
          {project.venue.positions.filter((p) => p.id !== position.id).flatMap((p) => here(project, p.aim).map((a) => <i key={p.id + a.fixture} title={p.name} style={at(a)} />))}
          {aim.map((a, i) => <button key={a.fixture} style={{ ...at(a), translate: `${beside(a, i)}px` }} aria-label={`Head ${i + 1}, ${title(a.fixture)}: pan ${a.pan}%, tilt ${a.tilt}%`} title={title(a.fixture)} onPointerDown={(e) => drag(e, a.fixture)} onKeyDown={(e) => nudge(e, a.fixture)}>{i + 1}</button>)}
          {y0 < 50 && y1 > 50 && <hr style={{ bottom: `${((50 - y0) / (y1 - y0)) * 100}%` }} title="Past this line the beam swings over to the other side" />}
          <small className="x">Right</small><small className="y">Higher</small>
        </div>
        <small>Small dots are your other positions. Drag, or use the arrow keys.{y0 < 50 && y1 > 50 && ' Past the dashed line the beam swings over to the other side.'}</small>
      </div>
      <label className="check"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />Show the full range of movement</label>
      {aim.length > 1 && <label className="check"><input type="checkbox" checked={together} onChange={(e) => setTogether(e.target.checked)} />Move all heads together</label>}
      {aim.map((a, i) => <div className="head" key={a.fixture}><b>{i + 1}</b><span>{title(a.fixture)}</span><Num label={`Head ${i + 1} pan`} value={a.pan} min={0} max={100} step={0.5} onChange={(pan) => setAim(aim.map((x) => (x.fixture === a.fixture ? { ...x, pan } : x)))} /><Num label={`Head ${i + 1} tilt`} value={a.tilt} min={0} max={100} step={0.5} onChange={(tilt) => setAim(aim.map((x) => (x.fixture === a.fixture ? { ...x, tilt } : x)))} /></div>)}
      </>}
      <p className="muted">The picture is worked out from how each head is mounted. Set that on the <a href={`${location.hash.split('/')[0]}/venue`}>Venue page</a>, and check the result on the real lights.</p>
    </Panel>
  )
}

/** The edits to a cue that are not saved yet, and how to save them. */
function useCue(project: Project, cue: Cue) {
  const old = project.context.attributeCues[cue.id] ?? '', was = project.context.eventColours?.[cue.id], [shade, setShade] = useState(was)
  const [name, setName] = useState(cue.name), [context, setContext] = useState(old), [settings, setSettings] = useState(cue.settings)
  const order = (l: Cue['settings']) => l.map((s) => `${s.fixture} ${s.attribute} ${s.value}`).sort().join('|'), edited = order(settings) !== order(cue.settings)
  return {
    name, setName, context, setContext, shade, setShade, settings, setSettings, dirty: edited || name !== cue.name || context !== old || shade !== was,
    changes: { attributeCues: [{ id: cue.id, name: name.trim(), ...(edited ? { settings } : {}), ...(context !== old ? { context } : {}), ...(shade !== was ? { colour: shade ?? null } : {}) }] },
  }
}

/** The cue on a screen of its own, laid out as the editor of a static look. */
function CueEditor({ project, whole, save, cue, onBack, copy }: { project: Project; whole: Project; save: Save; cue: Cue; onBack: () => void; copy: () => void }) {
  const { name, setName, context, setContext, shade, setShade, settings, setSettings, dirty, changes } = useCue(project, cue), [removing, setRemoving] = useState(false), uses = usesOf(whole, cue.id).length
  useUnsaved(dirty)
  const on = (list: Cue['settings'], fixture: string): LookFixture => { const mine = list.filter((s) => s.fixture === fixture); return { fixture, ...(mine.length ? { attributes: Object.fromEntries(mine.map((s) => [s.attribute, s.value])) } : {}) } }
  // Values for the lights of other venues are not on the screen, and stay in `settings` as they are.
  const values = useMemo(() => project.venue.fixtures.map((f) => on(settings, f.id)).filter((v) => v.attributes), [project, settings])
  const change = (ids: string[], edit: (old: LookFixture) => LookFixture) => setSettings((list) => [...list.filter((s) => !ids.includes(s.fixture)), ...ids.flatMap((fixture) => Object.entries(edit(on(list, fixture)).attributes ?? {}).map(([attribute, value]) => ({ fixture, attribute, value })))])
  return (
    <main className="view">
      <header className="toolbar"><button className="icon-button" aria-label="Back to attribute cues" onClick={onBack}><Icon name="back" /></button><h1 data-morph={cue.id}><EditableText label="cue" value={name} onSave={setName} /></h1><span className="code" title="Its code on the timeline" style={toneStyle(project, 'cues', cue.id)}>{eventCodes(project.venue).get(cue.id)}</span>{dirty && <span className="tag">Not saved</span>}<span className="grow" />
        <button className="icon-button" aria-label="Duplicate cue" title={dirty ? 'Save first' : 'Duplicate'} disabled={dirty} onClick={copy}><Icon name="copy" /></button><button className="icon-button danger" aria-label="Delete cue" title="Delete" onClick={() => setRemoving(true)}><Icon name="trash" /></button>
        <button className="primary" disabled={!dirty} onClick={async () => { if (await save(changes)) onBack() }}>Save</button></header>
      {removing && <RemoveDialog {...{ project, whole, save }} kind="attributeCues" item={cue} cancel={() => setRemoving(false)} done={onBack} />}
      <div className="body"><p className="muted lead">Tick what this cue should set. Everything else keeps running.{uses > 0 && ` Saving changes it in ${inUse(uses)}.`}</p>
        <div className="cue-about"><AiContextField about={cue.id} value={context} placeholder="Star shapes on the ceiling. Good for slow songs." onChange={setContext} /><div><ToneField value={shade} auto={autoTone(project, 'cues', cue.id)} onChange={setShade} /><UsedIn whole={whole} id={cue.id} /></div></div>
        <InRoom project={project} kind="cue" values={values} />
        <Lights project={project} kind="cue" values={values} change={change} except={cue.id} />
        <p className="muted lead">Values are raw DMX, 0 to 255. The fixture's manual says what each number does.</p></div>
    </main>
  )
}

/** The cue in the narrow panel beside the timeline. */
function CuePanel({ project, whole, save, cue, close, copy, onDirty }: PanelProps & { cue: Cue }) {
  const { name, setName, context, setContext, shade, setShade, settings, setSettings, dirty, changes } = useCue(project, cue)
  const able = project.venue.fixtures.filter((f) => f.attributes.length)
  const same = (a: Fixture, b: Fixture) => { const of = (f: Fixture) => settings.filter((s) => s.fixture === f.id).map((s) => `${s.attribute}=${s.value}`).sort().join(); return of(a) === of(b) }
  // Matching fixtures that are set alike are edited as one; that is how cues are nearly always made.
  const [apart, setApart] = useState<string[]>(() => [...new Set(able.map((f) => f.profile))].filter((p) => { const g = able.filter((f) => f.profile === p); return g.some((f) => !same(f, g[0]!)) }))
  const units = [...new Set(able.map((f) => f.profile))].flatMap((p) => { const g = able.filter((f) => f.profile === p); return apart.includes(p) ? g.map((f) => [f]) : [g] })
  const put = (unit: Fixture[], attribute: string, value: number | undefined) => setSettings([...settings.filter((s) => !(s.attribute === attribute && unit.some((f) => f.id === s.fixture))), ...(value === undefined ? [] : unit.map((f) => ({ fixture: f.id, attribute, value })))])
  const key = (f: Fixture) => `${f.id}`, active = (u: Fixture[]) => settings.some((s) => s.fixture === u[0]!.id)
  const label = (u: Fixture[]) => fixtureLabel(u[0]!, project.context) + (u.length > 1 ? ` ×${u.length}` : ` (DMX ${u[0]!.dmx.start})`)
  const free = (u: Fixture[]) => u[0]!.attributes.filter((a) => !settings.some((s) => s.fixture === u[0]!.id && s.attribute === a.name))
  return (
    <Panel {...{ project, whole, save, close, copy, onDirty, name, context, shade, setName, setContext, setShade }} kind="attributeCues" item={cue} dirty={dirty} onSave={() => void save(changes)}>
      <h3>What it sets</h3>
      {units.filter(active).map((u) => (
        <fieldset key={key(u[0]!)}><legend>{label(u)}{able.filter((f) => f.profile === u[0]!.profile).length > 1 && <button className="plain link" onClick={() => setApart(apart.includes(u[0]!.profile) ? apart.filter((p) => p !== u[0]!.profile) : [...apart, u[0]!.profile])}>{apart.includes(u[0]!.profile) ? 'Edit as one' : 'Edit separately'}</button>}</legend>
          {settings.filter((s) => s.fixture === u[0]!.id).sort((a, b) => a.attribute.localeCompare(b.attribute)).map((s) => {
            const seen = project.venue.attributeCues.filter((c) => c.id !== cue.id).flatMap((c) => c.settings.filter((x) => x.fixture === s.fixture && x.attribute === s.attribute && x.value === s.value).map(() => c.name))
            return <div className="setting" key={s.attribute}><span title={s.attribute}>{s.attribute}</span><input type="range" aria-label={`${label(u)} ${s.attribute} slider`} min={0} max={255} value={s.value} style={fill(s.value, 255)} onChange={(e) => put(u, s.attribute, e.target.valueAsNumber)} /><Num label={`${label(u)} ${s.attribute}`} value={s.value} min={0} max={255} onChange={(v) => put(u, s.attribute, Math.round(v))} /><button className="icon-button" aria-label={`Remove ${s.attribute}`} onClick={() => put(u, s.attribute, undefined)}><Icon name="close" /></button>{seen.length > 0 && <small>Same value as {seen.slice(0, 2).join(', ')}{seen.length > 2 && ` and ${seen.length - 2} more`}</small>}</div>
          })}
          {free(u).length > 0 && <select aria-label={`Add to ${label(u)}`} value="" onChange={(e) => put(u, e.target.value, 0)}><option value="" disabled>Add an attribute</option>{free(u).map((a) => <option key={a.name}>{a.name}</option>)}</select>}
        </fieldset>
      ))}
      {units.some((u) => !active(u)) && <select aria-label="Add a fixture" value="" onChange={(e) => { const u = units.find((x) => key(x[0]!) === e.target.value)!; put(u, u[0]!.attributes[0]!.name, 0) }}><option value="" disabled>Add a fixture</option>{units.filter((u) => !active(u)).map((u) => <option key={key(u[0]!)} value={key(u[0]!)}>{label(u)}</option>)}</select>}
      <p className="muted">Values are raw DMX, 0 to 255. The fixture's manual says what each number does.</p>
    </Panel>
  )
}
