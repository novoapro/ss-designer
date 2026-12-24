import { useState, type DragEvent } from 'react'
import { slug, type Autoloop, type Bank } from '../api'
import { ButtonColourDialog, PadColour, type Shown } from '../button-colour'
import { BulkBar, copyNames, useSelection } from '../bulk'
import { LENGTHS } from '../editor/model'
import { LoopEditor } from '../editor/LoopEditor'
import { askText } from '../dialog'
import { BankBar, Pads, PER_BANK, useBank } from '../pads'
import { EditableText, Icon, Menu, Page, Thumb, type Openable, type ScreenProps } from '../ui'

const blank = (id: string, name: string, bars: number): Omit<Autoloop, 'slot'> => ({ schema: 'autoloop/v1', id, name, lengthBeats: bars * 4, main: { intensity: [{ beat: 0, percent: 100 }, { beat: bars * 4, percent: 100 }], colour: [{ from: 0, to: bars * 4, start: '#FFFFFF', end: '#FFFFFF' }] }, tracks: [] })
const FULL = PER_BANK

export function Autoloops({ project, whole, buttons, save, open, setOpen }: ScreenProps & Openable & { buttons: Shown }) {
  const [painting, setPainting] = useState<string>()
  const [query, setQuery] = useState(''), [drag, setDrag] = useState<string>(), [spot, setSpot] = useState<number>(), [overBank, setOverBank] = useState<number>()
  const banks = project.banks.banks
  const [at, pick] = useBank('autoloops', banks.length)
  const order = banks.flatMap((b) => b.loops), nameOf = (id: string) => project.autoloops.find((l) => l.id === id)?.name ?? ''
  const shown = (id: string) => nameOf(id).toLowerCase().includes(query.toLowerCase())
  const sel = useSelection(order, order.filter(shown))
  const editing = project.autoloops.find((l) => l.id === open)
  if (editing) return <LoopEditor key={editing.id} project={project} save={save} loop={editing} onBack={() => setOpen()} />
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
  const search = <input type="search" placeholder="Find a loop" aria-label="Find a loop" value={query} onChange={(e) => setQuery(e.target.value)} />
  const stop = () => { setDrag(undefined); setSpot(undefined); setOverBank(undefined) }

  // Dropping on a pad gives the loop that place in the bank; dropping on another bank's tab sends it there.
  const takesDrag = (b: Bank) => drag !== undefined && (b.loops.includes(drag) || b.loops.length < FULL)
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
    if (drag && takesDrag(b) && !b.loops.includes(drag)) void save({ move: [{ loop: drag, bank: b.number }] })
    stop()
  }

  const tabs = banks.map((b) => ({
    name: b.name, used: b.loops.length, tick: sel.group(b.loops.filter(shown), b.name),
    rename: <EditableText label={`bank ${b.number}`} value={b.name} onSave={(name) => save({ banks: [{ number: b.number, name }] })} />,
    blocked: drag !== undefined && !takesDrag(b), over: overBank === b.number,
    onDragOver: (e: DragEvent<HTMLElement>) => { if (takesDrag(b)) { e.preventDefault(); setOverBank(b.number) } },
    onDrop: (e: DragEvent<HTMLElement>) => onTab(e, b),
  }))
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
          <div key={i} className={`slot free ${spot === i ? 'over' : ''}`} onDragOver={(e) => { if (takesDrag(bank)) { e.preventDefault(); setSpot(i) } }} onDrop={(e) => onPad(e, i)}>
            <small>{i + 1}</small>
            {i === free && <Menu label={`New loop in pad ${i + 1} of ${bank.name}`} icon="plus" title="New loop"><small>New loop of</small>{LENGTHS.map((n) => <button key={n} onClick={() => create(bank, n)}>{n} bars</button>)}</Menu>}
          </div>
        )
        return (
          <div key={id} data-loop={id} data-flip={id} draggable className={`slot ${drag === id ? 'dragging' : ''} ${sel.has(id) ? 'picked' : ''} ${spot === i ? 'over' : ''} ${shown(id) ? '' : 'faded'}`}
            onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.name); setDrag(id) }} onDragEnd={stop}
            onDragOver={(e) => { if (takesDrag(bank)) { e.preventDefault(); setSpot(i) } }} onDrop={(e) => onPad(e, i)}>
            {sel.box(id, l.name)}<PadColour name={l.name} colour={buttons[id]} onClick={() => setPainting(id)} />
            <button className="plain loop" aria-label={`${l.name} ${l.lengthBeats / 4} bars, pad ${i + 1}`} onClick={(e) => sel.press(e, id, () => setOpen(id))}><small>{i + 1}</small><b><span data-morph={id}>{l.name}</span></b><em>{l.lengthBeats / 4} bars</em><Thumb loop={l} /></button>
            <Menu label={`Actions for ${l.name}`}>
              <button onClick={async () => { const name = await askText({ title: 'Rename loop', label: 'New name', value: l.name, ok: 'Rename' }); if (name && name !== l.name) void save({ rename: { [id]: name } }) }}>Rename</button>
              <button onClick={() => setPainting(id)}>Button colour</button>
              <button disabled={full} onClick={() => duplicate(l, bank)}>Duplicate</button>
              <button disabled={i === 0} onClick={() => save({ move: [{ loop: id, bank: bank.number, position: i }] })}>Move earlier</button>
              <button disabled={i === bank.loops.length - 1} onClick={() => save({ move: [{ loop: id, bank: bank.number, position: i + 2 }] })}>Move later</button>
              {banks.filter((x) => x !== bank).map((x) => <button key={x.number} disabled={x.loops.length >= FULL} onClick={() => save({ move: [{ loop: id, bank: x.number }] })}>Move to {x.name}{x.loops.length >= FULL && ' (full)'}</button>)}
              <button className="danger" onClick={() => save({ delete: [id] })}>Delete</button>
            </Menu>
          </div>
        )
      })}</Pads>}
      {painting && <ButtonColourDialog ids={[painting]} project={project} shown={buttons} save={save} close={() => setPainting(undefined)} />}
      {query && bank && !bank.loops.some(shown) && <p className="hint">No loop in {bank.name} matches "{query}". <Icon name="chevron" />Try another bank.</p>}
    </Page>
  )
}
