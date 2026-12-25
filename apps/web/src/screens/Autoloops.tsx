import { useState, type DragEvent } from 'react'
import { slug, type Autoloop, type Bank } from '../api'
import { ButtonColourDialog, PadColour, type Shown } from '../button-colour'
import { BulkBar, copyNames, useSelection } from '../bulk'
import { LENGTHS } from '../editor/model'
import { LoopEditor } from '../editor/LoopEditor'
import { AboutDialog } from '../about'
import { BankBar, Pads, PER_BANK, SwitchDialog, useBank } from '../pads'
import { EditableText, Icon, Menu, Page, Thumb, type Openable, type ScreenProps } from '../ui'

const blank = (id: string, name: string, bars: number): Omit<Autoloop, 'slot'> => ({ schema: 'autoloop/v1', id, name, lengthBeats: bars * 4, main: { intensity: [{ beat: 0, percent: 100 }, { beat: bars * 4, percent: 100 }], colour: [{ from: 0, to: bars * 4, start: '#FFFFFF', end: '#FFFFFF' }] }, tracks: [] })
const FULL = PER_BANK

export function Autoloops({ project, whole, buttons, save, open, setOpen }: ScreenProps & Openable & { buttons: Shown }) {
  const [about, setAbout] = useState<Autoloop>(), [painting, setPainting] = useState<string>(), [switching, setSwitching] = useState<{ loop: string; to: number }>()
  const [query, setQuery] = useState(''), [drag, setDrag] = useState<string>(), [spot, setSpot] = useState<number>(), [overBank, setOverBank] = useState<number>()
  const banks = project.banks.banks
  const [at, pick] = useBank('autoloops', banks.length)
  const order = banks.flatMap((b) => b.loops), nameOf = (id: string) => project.autoloops.find((l) => l.id === id)?.name ?? ''
  const shown = (id: string) => `${nameOf(id)} ${project.autoloops.find((l) => l.id === id)?.about?.context ?? ''}`.toLowerCase().includes(query.toLowerCase())
  const sel = useSelection(order, order.filter(shown))
  const editing = project.autoloops.find((l) => l.id === open)
  if (editing) return <LoopEditor key={editing.id} whole={whole} project={project} save={save} loop={editing} onBack={() => setOpen()} />
  const bank = banks[at]
  const ids = [...whole.autoloops, ...whole.staticLooks].map((x) => x.id)
  const create = async (b: Bank, bars: number) => { const id = slug('new loop', ids); if (await save({ autoloops: [{ ...blank(id, 'New loop', bars), bank: b.number }] })) setOpen(id) }
  const duplicate = (l: Autoloop, b: Bank) => { const name = `${l.name} copy`.slice(0, 64), { slot: _s, ...rest } = l; void save({ autoloops: [{ ...rest, id: slug(name, ids), name, bank: b.number }] }, { quiet: true }) }
  const picked = (b: Bank) => b.loops.filter(sel.has), incoming = (b: Bank) => sel.ids.filter((id) => !b.loops.includes(id))
  const crowded = banks.find((b) => b.loops.length + picked(b).length > FULL)
  const duplicateAll = () => {
    const names = copyNames(sel.ids.map(nameOf), project.autoloops.map((l) => l.name)), taken = [...ids]
    return save({ autoloops: sel.ids.map((old, i) => { const { slot: _s, ...rest } = project.autoloops.find((l) => l.id === old)!, id = slug(names[i]!, taken); taken.push(id); return { ...rest, id, name: names[i]!, bank: banks.find((b) => b.loops.includes(old))!.number } }) }, { quiet: true })
  }
  const search = <input type="search" placeholder="Find by name or AI Context" aria-label="Find a loop" value={query} onChange={(e) => setQuery(e.target.value)} />
  const stop = () => { setDrag(undefined); setSpot(undefined); setOverBank(undefined) }

  // Dropping on a pad gives the loop that place in the bank; dropping on another bank's tab sends it there. A full bank asks what to switch with.
  const send = (loop: string, b: Bank) => { if (b.loops.length >= FULL) setSwitching({ loop, to: b.number }); else void save({ move: [{ loop, bank: b.number }] }) }
  const switchWith = (loop: string, other: string) => {
    const place = (id: string) => { const b = banks.find((x) => x.loops.includes(id))!; return { bank: b.number, position: b.loops.indexOf(id) + 1 } }
    void save({ move: [{ loop, ...place(other) }, { loop: other, ...place(loop) }] })
  }
  const onPad = (e: DragEvent, i: number) => {
    e.preventDefault()
    if (drag && bank) {
      const from = bank.loops.indexOf(drag), to = Math.min(i, bank.loops.length - (from >= 0 ? 1 : 0))
      if (from !== to) void save({ move: [{ loop: drag, bank: bank.number, position: to + 1 }] })
    }
    stop()
  }
  const onTab = (e: DragEvent, b: Bank) => {
    e.preventDefault()
    if (drag && !b.loops.includes(drag)) send(drag, b)
    stop()
  }

  const tabs = banks.map((b) => ({
    name: b.name, used: b.loops.length, tick: sel.group(b.loops.filter(shown), b.name),
    rename: <EditableText label={`bank ${b.number}`} value={b.name} onSave={(name) => save({ banks: [{ number: b.number, name }] })} />,
    over: overBank === b.number,
    onDragOver: (e: DragEvent<HTMLElement>) => { if (drag) { e.preventDefault(); setOverBank(b.number) } },
    onDrop: (e: DragEvent<HTMLElement>) => onTab(e, b),
  }))
  const target = banks.find((b) => b.number === switching?.to), from = banks.find((b) => b.loops.includes(switching?.loop ?? ''))
  const full = !bank || bank.loops.length >= FULL
  const free = bank ? bank.loops.length : 0
  return (
    <Page title="Autoloops" note={`${project.autoloops.length} loops. Drag a loop onto another pad, or onto a bank to move it there`} actions={search}
      bulk={sel.active && <BulkBar sel={sel} what="loop" items={project.autoloops} buttons={{ project, shown: buttons }} save={save} search={search} duplicate={duplicateAll} noDuplicate={crowded ? `${crowded.name} has no room for the copies` : project.autoloops.length + sel.ids.length > FULL * banks.length && 'There are not enough free slots'}>
        <Menu label="Move the selected loops" text="Move to">{banks.map((b) => { const add = incoming(b), room = FULL - b.loops.length; return <button key={b.number} disabled={!add.length || add.length > room} onClick={() => save({ move: add.map((loop) => ({ loop, bank: b.number })) })}>{b.name}{!add.length ? ' (already there)' : add.length > room && ` (room for ${room})`}</button> })}</Menu>
      </BulkBar>}>
      <BankBar tabs={tabs} at={at} pick={pick} actions={bank &&
        <Menu label={`New loop in ${bank.name}`} icon="plus" text="New loop" title={full ? 'This bank is full' : 'New loop'} disabled={full}><small>New loop of</small>{LENGTHS.map((n) => <button key={n} onClick={() => create(bank, n)}>{n} bars</button>)}</Menu>} />
      {bank && <Pads>{Array.from({ length: PER_BANK }, (_, i) => {
        const id = bank.loops[i], l = id ? project.autoloops.find((x) => x.id === id) : undefined
        if (!l) return (
          <div key={i} className={`slot free ${spot === i ? 'over' : ''}`} onDragOver={(e) => { if (drag) { e.preventDefault(); setSpot(i) } }} onDrop={(e) => onPad(e, i)}>
            <small>{i + 1}</small>
            {i === free && <Menu label={`New loop in pad ${i + 1} of ${bank.name}`} icon="plus" title="New loop"><small>New loop of</small>{LENGTHS.map((n) => <button key={n} onClick={() => create(bank, n)}>{n} bars</button>)}</Menu>}
          </div>
        )
        return (
          <div key={id} data-loop={id} data-flip={id} draggable className={`slot ${drag === id ? 'dragging' : ''} ${sel.has(id) ? 'picked' : ''} ${spot === i ? 'over' : ''} ${shown(id) ? '' : 'faded'}`}
            onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.name); setDrag(id) }} onDragEnd={stop}
            onDragOver={(e) => { if (drag) { e.preventDefault(); setSpot(i) } }} onDrop={(e) => onPad(e, i)}>
            {sel.box(id, l.name)}<PadColour name={l.name} colour={buttons[id]} onClick={() => setPainting(id)} />
            <button className="plain loop" title={l.about?.context} aria-label={`${l.name} ${l.lengthBeats / 4} bars, pad ${i + 1}`} onClick={(e) => sel.press(e, id, () => setOpen(id))}><small>{i + 1}</small><b><span data-morph={id}>{l.name}</span></b><em>{l.lengthBeats / 4} bars</em><Thumb loop={l} /></button>
            <Menu label={`Actions for ${l.name}`}>
              <button onClick={() => setAbout(l)}>Name and AI Context</button>
              <button onClick={() => setPainting(id)}>Button colour</button>
              <button disabled={full} onClick={() => duplicate(l, bank)}>Duplicate</button>
              <button disabled={i === 0} onClick={() => save({ move: [{ loop: id, bank: bank.number, position: i }] })}>Move earlier</button>
              <button disabled={i === bank.loops.length - 1} onClick={() => save({ move: [{ loop: id, bank: bank.number, position: i + 2 }] })}>Move later</button>
              {banks.filter((x) => x !== bank).map((x) => <button key={x.number} onClick={() => send(id, x)}>{x.loops.length >= FULL ? `Switch with a loop in ${x.name}` : `Move to ${x.name}`}</button>)}
              <button className="danger" onClick={() => save({ delete: [id] })}>Delete</button>
            </Menu>
          </div>
        )
      })}</Pads>}
      {switching && target && from && <SwitchDialog name={nameOf(switching.loop)} bank={target.name} home={`pad ${from.loops.indexOf(switching.loop) + 1} of ${from.name}`} pads={target.loops.map((id, i) => ({ id, name: nameOf(id), pad: i + 1 }))} pick={(id) => switchWith(switching.loop, id)} close={() => setSwitching(undefined)} />}
      {about && <AboutDialog what="loop" id={about.id} name={about.name} context={about.about?.context ?? ''} close={() => setAbout(undefined)} onSave={(name, context) => void save({ ...(name !== about.name ? { rename: { [about.id]: name } } : {}), contextOn: { [about.id]: context } })} />}
      {painting && <ButtonColourDialog ids={[painting]} project={project} shown={buttons} save={save} close={() => setPainting(undefined)} />}
      {query && bank && !bank.loops.some(shown) && <p className="hint">No loop in {bank.name} matches "{query}". <Icon name="chevron" />Try another bank.</p>}
    </Page>
  )
}
