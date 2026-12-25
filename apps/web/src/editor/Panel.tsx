import { useContext, useEffect, useState } from 'react'
import type { Fixture, Project } from '../api'
import { said, seen } from '../../../../packages/model/src/extra.ts'
import { membersOf, type Target } from '../../../../packages/model/src/rig.ts'
import { Colour, fixtureLabel, Icon, Num, partsOf, Slider } from '../ui'
import { barBeat, ends, isBlock, isMark, kindsOf, label, usedBy, SHAPES, shapeName, TITLES, type Ev, type Item, type Kind, type Mark, type Span } from './model'
import { BASIC, LEDS, NewColour, Palette, type Swatch } from '../palette'
import { autoTone, codeOf, KindMark, tone, toneKey, ToneField } from '../marks'
import { DRAG_TYPE } from './Timeline'

export function Inspector({ project, onTone, chosen, length, onChange, onDelete, onDuplicate }: { project: Project; /** Movements: the colour of a shape, for every loop. */ onTone: (shape: string, colour: string | undefined) => void; chosen: Item[]; length: number; onChange: (id: number, ev: Ev) => void; onDelete: () => void; onDuplicate: () => void }) {
  const i = chosen[0]!, e = i.ev, one = chosen.length === 1
  const fixture = project.venue.fixtures.find((f) => f.id === i.owner)
  const group = project.venue.groups?.find((g) => g.id === i.owner), parts = partsOf(project, fixture ? [fixture] : group ? membersOf(project.venue, group) : project.venue.fixtures), rgb = !fixture || fixture.capabilities.colour !== 'none'
  const set = (part: Ev) => onChange(i.id, { ...e, ...part })
  const pair = (key: 'speed' | 'size', name: string) => <div className="pair"><Num label={`${name} start`} unit="%" value={e[key]!.start} min={0} max={100} onChange={(v) => set({ [key]: { ...e[key]!, start: v } })} /><Num label={`${name} end`} unit="%" value={e[key]!.end} min={0} max={100} onChange={(v) => set({ [key]: { ...e[key]!, end: v } })} /></div>
  return (
    <section className="inspector" aria-label="Selected event">
      <header><h2>{one && usedBy(i) && <span className="code" style={tone(project, i.kind, toneKey(i))}>{codeOf(project, i)}</span>}{one ? TITLES[i.kind] : `${chosen.length} events`}</h2><div className="row"><button className="icon-button" aria-label="Duplicate" title="Duplicate (Cmd D)" onClick={onDuplicate}><Icon name="copy" /></button><button className="icon-button danger" aria-label="Delete" title="Delete (Backspace)" onClick={onDelete}><Icon name="trash" /></button></div></header>
      {!one ? <p className="muted">Drag any of them to move all together, or use the arrow keys.</p> : <div key={i.id}>
        <p className="muted">{usedBy(i) ? <b>{label(project, i)}</b> : label(project, i)} · bar {barBeat(e.beat ?? e.from!)}{isBlock(i.kind) && ` to ${barBeat(e.to!)}`}</p>
        {e.beat !== undefined ? <Num label="Beat" value={e.beat} min={0} max={length} step={0.25} onChange={(beat) => set({ beat })} />
          : <div className="pair"><Num label="From beat" value={e.from!} max={e.to! - 0.01} step={0.25} onChange={(from) => set({ from })} /><Num label="To beat" value={e.to!} min={e.from! + 0.01} step={0.25} onChange={(to) => set({ to })} /></div>}
        {i.kind === 'intensity' && <Slider label="Level" value={e.percent!} onChange={(percent) => set({ percent })} />}
        {i.kind === 'active' && <p className="muted">In this range the fixture ignores the main intensity and follows its own points below.</p>}
        {i.kind === 'placed' && <p className="muted">In this range the head ignores the main positions and follows its own below.</p>}
        {i.kind === 'colour' && <><Colour label="Start colour" value={String(e.start)} extra={e.startExtra} parts={parts} rgb={rgb} fixture={fixture} onChange={(start, startExtra) => set({ start, startExtra })} /><Colour label="End colour" value={String(e.end)} extra={e.endExtra} parts={parts} rgb={rgb} fixture={fixture} onChange={(end, endExtra) => set({ end, endExtra })} />{ends(e)[0] !== ends(e)[1] && <button onClick={() => set({ end: e.start!, endExtra: e.startExtra })}>Make it one solid colour</button>}</>}
        {i.kind === 'strobe' && <><Slider label="Speed at start" value={Number(e.start)} onChange={(start) => set({ start })} /><Slider label="Speed at end" value={Number(e.end)} onChange={(end) => set({ end })} /></>}
        {i.kind === 'positions' && <label className="field"><span>Position</span><select aria-label="Position" value={e.position} onChange={(x) => set({ position: x.target.value })}>{project.venue.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {i.kind === 'cues' && <label className="field"><span>Attribute cue</span><select aria-label="Attribute cue" value={e.cue} onChange={(x) => set({ cue: x.target.value })}>{project.venue.attributeCues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {i.kind === 'movements' && <><label className="field"><span>Shape</span><select aria-label="Shape" value={e.shape} onChange={(x) => set({ shape: x.target.value as Ev['shape'] & string })}>{SHAPES.map((s) => <option key={s} value={s}>{shapeName(s)}</option>)}</select></label>{pair('speed', 'Speed')}{pair('size', 'Size')}
          <label className="check"><input type="checkbox" checked={!!e.reverse} onChange={(x) => { const { reverse: _r, ...rest } = e; onChange(i.id, x.target.checked ? { ...rest, reverse: true } : rest) }} />Reverse direction</label>
          <ToneField value={project.context.eventColours?.[e.shape!]} auto={autoTone(project, 'movements', e.shape!)} onChange={(c) => onTone(e.shape!, c)} /></>}
      </div>}
    </section>
  )
}

/** Selected beats with nothing in them: where they are, and what can go there. */
export function SpanPanel({ project, span, target, onFill, onRandom, onClear }: { project: Project; span: Span; /** Without one it is the main track. */ target: Target | undefined; onFill: (kind: Kind) => void; onRandom: () => void; onClear: () => void }) {
  const can = kindsOf(target), beats = Math.round((span.to - span.from) * 100) / 100
  return (
    <section className="inspector beats" aria-label="Selected beats">
      <header><h2>Empty selection</h2><button className="icon-button" aria-label="Let go of the selection" title="Let go (Escape)" onClick={onClear}><Icon name="close" /></button></header>
      <p className="muted"><b>{target ? target.members ? target.name : fixtureLabel(target as Fixture, project.context) : 'Main track'}</b> · bar {barBeat(span.from)} to {barBeat(span.to)} · {beats} beat{beats === 1 ? '' : 's'}</p>
      <div className="row wrap">
        {(['intensity', 'colour', 'strobe'] as const).some((k) => can.includes(k)) && <button onClick={onRandom}><Icon name="dice" />Random here</button>}
        {(['intensity', 'strobe', 'movements'] as const).filter((k) => can.includes(k)).map((k) => <button key={k} aria-label={`Fill with ${TITLES[k].toLowerCase()}`} onClick={() => onFill(k)}><KindMark kind={k} />{TITLES[k]}</button>)}
      </div>
      <p className="muted">{can.includes('colour') ? 'Click a colour below to fill these beats, or' : 'Below,'} press + on anything else to put it here.</p>
    </section>
  )
}

type Tab = 'positions' | 'cues' | 'movements' | 'colour'

/** Things to drag onto the timeline, each with how often the loop uses it. Clicking one selects it wherever it is used, or recolours the selected colour blocks. */
export function Library({ project, items, lit, span, onFind, onAdd, recolour, swap }: { /** The colour that the selected blocks were chosen by: it can be changed by itself, which leaves the other end of a fade alone. */ swap: Ev | undefined; /** Selected beats without anything in them: what is added goes there. */ span: Span | undefined; project: Project; items: Item[]; lit: Mark | undefined; onFind: (mark: Mark | undefined) => void; onAdd: (kind: Kind, ev: Ev) => void; recolour?: ((ev: Ev, from?: Ev) => void) | undefined }) {
  const [tab, setTab] = useState<Tab>('positions'), [find, setFind] = useState(''), swaps = swap !== undefined, [picked, setPicked] = useState<{ part: 'swap' | 'both' | 'start' | 'end'; swaps: boolean }>()
  const part = picked?.swaps === swaps ? picked.part : swaps ? 'swap' : 'both'
  const { colours: mine, change } = useContext(Palette), colouring = recolour !== undefined
  useEffect(() => { if (colouring) setTab('colour') }, [colouring])
  useEffect(() => setPicked(undefined), [swaps])
  useEffect(() => { const k = (['colour', 'positions', 'movements', 'cues'] as const).find((x) => span?.kinds.includes(x)); if (k) { setTab(k); setFind('') } }, [span])
  const where = span ? 'to the selected beats' : 'at the playhead'
  const uses = (ev: Ev) => items.filter((i) => isMark(i, { kind: tab, ev })).length, isLit = (ev: Ev) => !!lit && lit.kind === tab && JSON.stringify(lit.ev) === JSON.stringify(ev)
  const used = (n: number) => (n ? { 'aria-description': `${n} in this loop` } : {}), badge = (n: number) => n > 0 && <i className="uses-here" title={`${n} in this loop`}>{n}</i>
  const swatch = ({ name, colour: c, extra }: Swatch) => {
    const a = { start: c, ...(extra ? { startExtra: extra } : {}) }, b = { end: c, ...(extra ? { endExtra: extra } : {}) }, ev = { ...a, ...b }, n = uses(ev), on = extra && parts.filter((x) => extra[x.part]).map((x) => x.on).join(', ')
    return <span className="swatch-box" key={name + said(c, extra)}><button className="swatch big" style={{ background: seen(c, extra) }} aria-label={`Colour ${name}`} {...used(n)} {...grip(ev, `${name}${on ? `, on ${on}` : ''}`)} {...(recolour && !isLit(ev) ? { title: `Use ${name}`, onClick: () => (swap && part === 'swap' ? recolour(ev, swap) : recolour(part === 'start' ? a : part === 'end' ? b : ev)) } : span ? { title: `Fill the selected beats with ${name}`, onClick: () => onAdd(tab, ev) } : { onDoubleClick: () => onAdd(tab, ev) })} />{badge(n)}</span>
  }
  const { positions, attributeCues } = project.venue, parts = partsOf(project, project.venue.fixtures), leds = parts.map((x) => LEDS[x.part]), known = new Set([...BASIC, ...leds, ...mine].map((c) => said(c.colour, (c as Swatch).extra)))
  const others = [...new Map(items.flatMap((i): [string, Swatch][] => { if (i.kind !== 'colour') return []; const [a, b] = ends(i.ev) as [string, string]; return [[a, { name: a, colour: String(i.ev.start), extra: i.ev.startExtra }], [b, { name: b, colour: String(i.ev.end), extra: i.ev.endExtra }]] })).entries()].filter(([c]) => !known.has(c)).map(([, x]) => x)
  const entries: { name: string; ev: Ev; hint?: string }[] = tab === 'positions' ? positions.map((p) => ({ name: p.name, ev: { position: p.id }, ...(project.context.positions[p.id] ? { hint: project.context.positions[p.id]! } : {}) }))
    : tab === 'cues' ? attributeCues.map((c) => ({ name: c.name, ev: { cue: c.id }, hint: project.context.attributeCues[c.id] ?? [...new Set(c.settings.map((s) => `${s.attribute} ${s.value}`))].join(', ') }))
      : tab === 'movements' ? SHAPES.map((shape) => ({ name: shapeName(shape), ev: { shape } })) : []
  const grip = (ev: Ev, name: string) => ({
    draggable: true, title: `${name}\nClick to select it in the timeline, drag to add it`, 'aria-pressed': isLit(ev), onClick: () => onFind(isLit(ev) ? undefined : { kind: tab, ev }),
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: tab, ev })); e.dataTransfer.setData(`${DRAG_TYPE}-${tab}`, '1') },
  })
  return (
    <section className="library" aria-label="Library">
      <header><h2>Library</h2><small>{recolour ? 'Click to recolour' : span && tab === 'colour' ? 'Click to fill the selected beats' : 'Click to select, drag to add'}</small></header>
      <div className="tabs">{([['positions', 'Positions'], ['cues', 'Cues'], ['movements', 'Movement'], ['colour', 'Colour']] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => { setTab(k); setFind('') }}>{t}</button>)}</div>
      {tab === 'colour' ? <>
        {recolour && <div className={`segments ${swap ? 'four' : ''}`} role="group" aria-label="Which end to colour">{([...(swap ? ['swap'] as const : []), 'both', 'start', 'end'] as const).map((p) => <button key={p} aria-pressed={part === p} title={p === 'swap' ? 'Changes only the colour you chose. The other end of a fade stays' : undefined} onClick={() => setPicked({ part: p, swaps })}>{p === 'swap' ? 'Swap' : p === 'both' ? 'Solid' : p === 'start' ? 'Fade from' : 'Fade to'}</button>)}</div>}
        <div className="palette">{BASIC.map(swatch)}</div>
        {leds.length > 0 && <><h3>White, amber and UV LEDs</h3><div className="palette">{leds.map(swatch)}</div></>}
        {others.length > 0 && <><h3>Also in this loop</h3><div className="palette">{others.map(swatch)}</div></>}
        <h3>Your colours</h3>
        {mine.length ? <div className="palette">{mine.map((c) => <span className="mine" key={c.name + said(c.colour, c.extra)}>{swatch(c)}<button className="remove" aria-label={`Remove ${c.name}`} onClick={() => change((now) => now.filter((x) => x.name !== c.name || said(x.colour, x.extra) !== said(c.colour, c.extra)))}><Icon name="close" /></button></span>)}</div> : <p className="muted">Colours you add here are kept with the project, and agents can use them too.</p>}
        <NewColour /></>
        : <>{tab === 'cues' && <input type="search" placeholder="Find a cue" aria-label="Find a cue" value={find} onChange={(e) => setFind(e.target.value)} />}
          <div className="chips">{entries.filter((x) => `${x.name} ${codeOf(project, { kind: tab, ev: x.ev }) ?? ''}`.toLowerCase().includes(find.toLowerCase())).map((x) => { const n = uses(x.ev); return <div className="chip-row" key={x.name + JSON.stringify(x.ev)}><button className={`chip ${tab}`} style={tone(project, tab, toneKey({ kind: tab, ev: x.ev }))} {...used(n)} {...grip(x.ev, x.name)}><KindMark kind={tab} />{tab !== 'movements' && <code aria-hidden>{codeOf(project, { kind: tab, ev: x.ev })}</code>}<span>{x.name}{x.hint && <small>{x.hint}</small>}</span></button>{badge(n)}<button className="icon-button add" aria-label={`Add ${x.name} ${where}`} title={`Add ${where}`} onClick={() => onAdd(tab, x.ev)}><Icon name="plus" /></button></div> })}</div>{!entries.length && <p className="muted">This project has none.</p>}{tab !== 'movements' && <a className="manage" href={`${location.hash.split('/')[0]}/${tab}`}>Create or edit {tab === 'positions' ? 'positions' : 'cues'}<Icon name="chevron" /></a>}</>}
    </section>
  )
}
