import { useContext, useEffect, useState } from 'react'
import type { Project } from '../api'
import { Colour, Icon, Num, Slider } from '../ui'
import { barBeat, isBlock, label, SHAPES, shapeName, TITLES, type Ev, type Item, type Kind } from './model'
import { BASIC, NewColour, Palette } from '../palette'
import { DRAG_TYPE } from './Timeline'

export function Inspector({ project, chosen, length, onChange, onDelete, onDuplicate }: { project: Project; chosen: Item[]; length: number; onChange: (id: number, ev: Ev) => void; onDelete: () => void; onDuplicate: () => void }) {
  const i = chosen[0]!, e = i.ev, one = chosen.length === 1
  const fixture = project.venue.fixtures.find((f) => f.id === i.owner)
  const set = (part: Ev) => onChange(i.id, { ...e, ...part })
  const pair = (key: 'speed' | 'size', name: string) => <div className="pair"><Num label={`${name} start`} unit="%" value={e[key]!.start} min={0} max={100} onChange={(v) => set({ [key]: { ...e[key]!, start: v } })} /><Num label={`${name} end`} unit="%" value={e[key]!.end} min={0} max={100} onChange={(v) => set({ [key]: { ...e[key]!, end: v } })} /></div>
  return (
    <section className="inspector" aria-label="Selected event">
      <header><h2>{one ? TITLES[i.kind] : `${chosen.length} events`}</h2><div className="row"><button className="icon-button" aria-label="Duplicate" title="Duplicate (Cmd D)" onClick={onDuplicate}><Icon name="copy" /></button><button className="icon-button danger" aria-label="Delete" title="Delete (Backspace)" onClick={onDelete}><Icon name="trash" /></button></div></header>
      {!one ? <p className="muted">Drag any of them to move all together, or use the arrow keys.</p> : <div key={i.id}>
        <p className="muted">{label(project, i)} · bar {barBeat(e.beat ?? e.from!)}{isBlock(i.kind) && ` to ${barBeat(e.to!)}`}</p>
        {e.beat !== undefined ? <Num label="Beat" value={e.beat} min={0} max={length} step={0.25} onChange={(beat) => set({ beat })} />
          : <div className="pair"><Num label="From beat" value={e.from!} max={e.to! - 0.01} step={0.25} onChange={(from) => set({ from })} /><Num label="To beat" value={e.to!} min={e.from! + 0.01} step={0.25} onChange={(to) => set({ to })} /></div>}
        {i.kind === 'intensity' && <Slider label="Level" value={e.percent!} onChange={(percent) => set({ percent })} />}
        {i.kind === 'active' && <p className="muted">In this range the fixture ignores the main intensity and follows its own points below.</p>}
        {i.kind === 'colour' && <><Colour label="Start colour" value={String(e.start)} fixture={fixture} onChange={(start) => set({ start })} /><Colour label="End colour" value={String(e.end)} fixture={fixture} onChange={(end) => set({ end })} />{e.start !== e.end && <button onClick={() => set({ end: e.start! })}>Make it one solid colour</button>}</>}
        {i.kind === 'strobe' && <><Slider label="Speed at start" value={Number(e.start)} onChange={(start) => set({ start })} /><Slider label="Speed at end" value={Number(e.end)} onChange={(end) => set({ end })} /></>}
        {i.kind === 'positions' && <label className="field"><span>Position</span><select aria-label="Position" value={e.position} onChange={(x) => set({ position: x.target.value })}>{project.venue.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {i.kind === 'cues' && <label className="field"><span>Attribute cue</span><select aria-label="Attribute cue" value={e.cue} onChange={(x) => set({ cue: x.target.value })}>{project.venue.attributeCues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {i.kind === 'movements' && <><label className="field"><span>Shape</span><select aria-label="Shape" value={e.shape} onChange={(x) => set({ shape: x.target.value as Ev['shape'] & string })}>{SHAPES.map((s) => <option key={s} value={s}>{shapeName(s)}</option>)}</select></label>{pair('speed', 'Speed')}{pair('size', 'Size')}
          <label className="check"><input type="checkbox" checked={!!e.reverse} onChange={(x) => { const { reverse: _r, ...rest } = e; onChange(i.id, x.target.checked ? { ...rest, reverse: true } : rest) }} />Reverse direction</label></>}
      </div>}
    </section>
  )
}

type Tab = 'positions' | 'cues' | 'movements' | 'colour'

/** Things to drag onto the timeline. Clicking adds them at the playhead, or recolours the selected colour blocks. */
export function Library({ project, onAdd, recolour }: { project: Project; onAdd: (kind: Kind, ev: Ev) => void; recolour?: ((ev: Ev) => void) | undefined }) {
  const [tab, setTab] = useState<Tab>('positions'), [find, setFind] = useState(''), [part, setPart] = useState<'both' | 'start' | 'end'>('both')
  const { colours: mine, change } = useContext(Palette), colouring = recolour !== undefined
  useEffect(() => { if (colouring) setTab('colour') }, [colouring])
  const swatch = (name: string, c: string) => <button key={name + c} className="swatch big" style={{ background: c }} aria-label={`Colour ${name}`} {...grip({ start: c, end: c }, name)} {...(recolour ? { title: `Use ${name}`, onClick: () => recolour(part === 'both' ? { start: c, end: c } : { [part]: c }) } : {})} />
  const { positions, attributeCues } = project.venue
  const entries: { name: string; ev: Ev; hint?: string }[] = tab === 'positions' ? positions.map((p) => ({ name: p.name, ev: { position: p.id }, ...(project.notes.positions[p.id] ? { hint: project.notes.positions[p.id]! } : {}) }))
    : tab === 'cues' ? attributeCues.map((c) => ({ name: c.name, ev: { cue: c.id }, hint: project.notes.attributeCues[c.id] ?? [...new Set(c.settings.map((s) => `${s.attribute} ${s.value}`))].join(', ') }))
      : tab === 'movements' ? SHAPES.map((shape) => ({ name: shapeName(shape), ev: { shape } })) : []
  const grip = (ev: Ev, name: string) => ({
    draggable: true, title: `Drag ${name} onto the timeline, or click to add it at the playhead`, onClick: () => onAdd(tab, ev),
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: tab, ev })); e.dataTransfer.setData(`${DRAG_TYPE}-${tab}`, '1') },
  })
  return (
    <section className="library" aria-label="Library">
      <header><h2>Library</h2><small>{recolour ? 'Click to recolour' : 'Drag onto a track'}</small></header>
      <div className="tabs">{([['positions', 'Positions'], ['cues', 'Cues'], ['movements', 'Movement'], ['colour', 'Colour']] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => { setTab(k); setFind('') }}>{t}</button>)}</div>
      {tab === 'colour' ? <>
        {recolour && <div className="segments" role="group" aria-label="Which end to colour">{(['both', 'start', 'end'] as const).map((p) => <button key={p} aria-pressed={part === p} onClick={() => setPart(p)}>{p === 'both' ? 'Solid' : p === 'start' ? 'Fade from' : 'Fade to'}</button>)}</div>}
        <div className="palette">{BASIC.map((c) => swatch(c.name, c.colour))}</div>
        <h3>Your colours</h3>
        {mine.length ? <div className="palette">{mine.map((c) => <span className="mine" key={c.name + c.colour}>{swatch(c.name, c.colour)}<button className="remove" aria-label={`Remove ${c.name}`} onClick={() => change((now) => now.filter((x) => x.name !== c.name || x.colour !== c.colour))}><Icon name="close" /></button></span>)}</div> : <p className="muted">Colours you add here are kept with the project, and agents can use them too.</p>}
        <NewColour /></>
        : <>{tab === 'cues' && <input type="search" placeholder="Find a cue" aria-label="Find a cue" value={find} onChange={(e) => setFind(e.target.value)} />}
          <div className="chips">{entries.filter((x) => x.name.toLowerCase().includes(find.toLowerCase())).map((x) => <button key={x.name + JSON.stringify(x.ev)} className={`chip ${tab}`} {...grip(x.ev, x.name)}><span>{x.name}{x.hint && <small>{x.hint}</small>}</span></button>)}</div>{!entries.length && <p className="muted">This project has none.</p>}{tab !== 'movements' && <a className="manage" href={`${location.hash.split('/')[0]}/${tab}`}>Create or edit {tab === 'positions' ? 'positions' : 'cues'}<Icon name="chevron" /></a>}</>}
    </section>
  )
}
