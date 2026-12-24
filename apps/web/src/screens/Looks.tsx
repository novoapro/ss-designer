import { useState } from 'react'
import { slug, type LookFixture, type StaticLook } from '../api'
import { Colour, dmxRange, EditableText, fixtureLabel, Icon, InGroup, Menu, Page, Slider, Num, useUnsaved, type Openable, type ScreenProps } from '../ui'
import { ButtonColourDialog, PadColour, type Shown } from '../button-colour'
import { BulkBar, copyNames, useSelection } from '../bulk'
import { BANKS, BankBar, Pads, PER_BANK, useBank } from '../pads'
import { FixtureWidget, headPose, typeOf } from '../widgets'

const MODES = [['toggle', 'Toggle', 'Press for on, press again for off'], ['press', 'Press', 'On only while held']] as const

/** What the look does, as one coloured cell per fixture. */
const Cells = ({ project, look }: { project: ScreenProps['project']; look: StaticLook }) => <span className="cells" aria-hidden>{project.venue.fixtures.map((f) => { const v = look.fixtures.find((x) => x.fixture === f.id); return <i key={f.id} className={v ? 'on' : ''} style={v?.colour ? { background: v.colour, opacity: 0.25 + ((v.intensity ?? 100) / 100) * 0.75 } : {}} /> })}</span>

export function Looks({ project, whole, buttons, modes, save, open, setOpen }: ScreenProps & Openable & { buttons: Shown; modes: Record<string, 'toggle' | 'press'> }) {
  const setMode = (ids: string[], mode: 'toggle' | 'press') => save({ buttonModes: Object.fromEntries(ids.map((id) => [id, mode])) })
  const [painting, setPainting] = useState<string>()
  const editing = project.staticLooks.find((l) => l.id === open), slots = project.venue.lookSlots, all = project.staticLooks.map((l) => l.id), sel = useSelection(all, all)
  const [at, pick] = useBank('looks', BANKS)
  if (editing) return <LookEditor key={editing.id} project={project} save={save} look={editing} onBack={() => setOpen()} />
  const create = async (slot?: number) => { const id = slug('new look', [...whole.autoloops, ...whole.staticLooks].map((x) => x.id)); if (await save({ staticLooks: [{ schema: 'static-look/v1', id, name: 'New look', fixtures: [], ...(project.venue.venues ? { venue: project.venue.id } : {}), ...(slot ? { slot } : {}) }] })) setOpen(id) }
  const empty = project.staticLooks.filter((l) => !l.fixtures.length).map((l) => l.id)
  const duplicateAll = () => {
    const from = project.staticLooks.filter((l) => sel.has(l.id)), names = copyNames(from.map((l) => l.name), project.staticLooks.map((l) => l.name)), taken = [...whole.autoloops, ...whole.staticLooks].map((x) => x.id)
    return save({ staticLooks: from.map(({ slot: _s, ...l }, i) => { const id = slug(names[i]!, taken); taken.push(id); return { ...l, id, name: names[i]! } }) }, { quiet: true })
  }
  // The slots of one bank, in the order the controller lays them out. Slots the project's file has no room for stay dark.
  const inBank = (b: number) => Array.from({ length: PER_BANK }, (_, i) => b * PER_BANK + i + 1)
  const lookAt = (slot: number) => project.staticLooks.find((x) => x.slot === slot)
  const tabs = Array.from({ length: BANKS }, (_, b) => {
    const mine = inBank(b).map(lookAt).filter((l) => !!l)
    return { name: `Bank ${b + 1}`, used: mine.length, tick: sel.group(mine.map((l) => l.id), `Bank ${b + 1}`) }
  })
  const beyond = inBank(at).filter((s) => s > slots).length
  return (
    <Page title="Static looks" bulk={sel.active && <BulkBar sel={sel} what="look" items={project.staticLooks} buttons={{ project, shown: buttons }} save={save} search={null} duplicate={duplicateAll} noDuplicate={all.length + sel.ids.length > slots && `Only ${slots - all.length} slots are free`}>
      <Menu label="Button mode of the selected looks" text="Button mode">{MODES.map(([mode, name, hint]) => <button key={mode} onClick={() => setMode(sel.ids, mode)}>{name}<small>{hint}</small></button>)}</Menu></BulkBar>} note={`${project.staticLooks.length} of ${slots} slots used, in the same order as SoundSwitch.`} actions={<>{empty.length > 0 && <button onClick={() => sel.set(empty, true)}>Select {empty.length} empty</button>}<button className="primary" disabled={project.staticLooks.length >= slots} onClick={() => create()}><Icon name="plus" />New look</button></>}>
      <BankBar tabs={tabs} at={at} pick={pick} />
      <Pads>{inBank(at).map((slot) => {
        const l = lookAt(slot)
        if (slot > slots) return <div key={slot} className="slot beyond" title={`This project's SoundSwitch file has room for ${slots} static looks, so pad ${slot} cannot hold one.`}><small>{slot}</small></div>
        if (!l) return <button key={slot} className="slot free" aria-label={`New look in slot ${slot}`} onClick={() => create(slot)}><small>{slot}</small><Icon name="plus" /></button>
        return (
          <div key={slot} data-flip={l.id} className={`slot ${sel.has(l.id) ? 'picked' : ''}`}>{sel.box(l.id, l.name)}<PadColour name={l.name} colour={buttons[l.id]} onClick={() => setPainting(l.id)} /><button className="plain" onClick={(e) => sel.press(e, l.id, () => setOpen(l.id))}><small>{slot}</small><b><span data-morph={l.id}>{l.name}</span></b><em title={`${MODES.find((m) => m[0] === modes[l.id])?.[2]}`}>{modes[l.id] === 'toggle' ? 'Toggle' : 'Press'}</em>{l.fixtures.length ? <Cells project={project} look={l} /> : <small>Empty: its fixtures were removed</small>}</button>
            <Menu label={`Actions for ${l.name}`}><button onClick={() => setPainting(l.id)}>Button colour</button><button onClick={() => setMode([l.id], modes[l.id] === 'toggle' ? 'press' : 'toggle')}>{modes[l.id] === 'toggle' ? 'Change to press: on only while held' : 'Change to toggle: stays on until pressed again'}</button><button className="danger" onClick={() => save({ delete: [l.id] })}>Delete</button></Menu></div>
        )
      })}</Pads>
      {painting && <ButtonColourDialog ids={[painting]} project={project} shown={buttons} save={save} close={() => setPainting(undefined)} />}
      {beyond > 0 && <p className="hint">This project's SoundSwitch file has room for {slots} static looks. SoundSwitch 2.11 and later have 128: save the project there and import the changes to use the rest.</p>}
    </Page>
  )
}

function LookEditor({ project, save, look, onBack }: Omit<ScreenProps, 'whole'> & { look: StaticLook; onBack: () => void }) {
  const [draft, setDraft] = useState(look)
  const { venue, notes } = project, dirty = draft !== look
  const aimOf = (fixture: string, id?: string) => { const a = venue.positions.find((p) => p.id === id)?.aim.find((q) => q.fixture === fixture); return headPose(project, fixture, a) }
  useUnsaved(dirty)
  const set = (id: string, part: { [K in keyof LookFixture]?: LookFixture[K] | undefined }) => {
    const old = draft.fixtures.find((f) => f.fixture === id) ?? { fixture: id }
    const next = Object.fromEntries(Object.entries({ ...old, ...part }).filter(([, v]) => v !== undefined)) as LookFixture
    setDraft({ ...draft, fixtures: [...draft.fixtures.filter((f) => f.fixture !== id), ...(Object.keys(next).length > 1 ? [next] : [])] })
  }
  return (
    <main className="view">
      <header className="toolbar"><button className="icon-button" aria-label="Back to static looks" onClick={onBack}><Icon name="back" /></button><h1 data-morph={look.id}><EditableText label="look" value={draft.name} onSave={(name) => setDraft({ ...draft, name })} /></h1>{dirty && <span className="tag">Not saved</span>}<span className="grow" />
        <button className="primary" disabled={!dirty} onClick={async () => { if (await save({ staticLooks: [draft] })) onBack() }}>Save</button></header>
      <div className="body"><p className="muted lead">Tick what this look should control. Everything else keeps running.</p>
      <div className="cards">{venue.fixtures.map((f) => {
        const v = draft.fixtures.find((x) => x.fixture === f.id), c = f.capabilities, name = fixtureLabel(f, notes)
        const toggle = <K extends keyof LookFixture>(key: K, text: string, initial: NonNullable<LookFixture[K]>) => <label className="check"><input type="checkbox" aria-label={`${name} ${text}`} checked={v?.[key] !== undefined} onChange={(e) => set(f.id, { [key]: e.target.checked ? initial : undefined })} />{text}</label>
        return (
          <article className={`card ${v ? 'used' : ''}`} key={f.id}>
            <header className="row between"><h2>{name}</h2><small>DMX {dmxRange(f)}</small></header>
            <InGroup project={project} id={f.id} />
            <div className="showcase"><FixtureWidget type={typeOf(f, notes)} glow={{ colour: v?.colour, level: v ? v.intensity ?? (v.colour ? 100 : 0) : 0, pose: aimOf(f.id, v?.position), smoke: Object.entries(v?.attributes ?? {}).some(([k, x]) => /smoke|shoot|fog|haze/i.test(k) && x > 0) }} /></div>
            {c.dimmer && <>{toggle('intensity', 'Intensity', 100)}{v?.intensity !== undefined && <Slider label="Level" value={v.intensity} onChange={(intensity) => set(f.id, { intensity })} />}</>}
            {c.colour !== 'none' && <>{toggle('colour', 'Colour', '#FFFFFF')}{v?.colour && <Colour label={`${name} colour`} value={v.colour} fixture={f} onChange={(colour) => set(f.id, { colour })} />}</>}
            {c.strobe && <>{toggle('strobe', 'Strobe', 50)}{v?.strobe !== undefined && <Slider label="Speed" value={v.strobe} onChange={(strobe) => set(f.id, { strobe })} />}</>}
            {c.position && venue.positions.length > 0 && <>{toggle('position', 'Position', venue.positions[0]!.id)}{v?.position && <select aria-label={`${name} aim`} value={v.position} onChange={(e) => set(f.id, { position: e.target.value })}>{venue.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</>}
            {f.attributes.length > 0 && <details open={!!v?.attributes}><summary>Other attributes (0 to 255)</summary>{f.attributes.map((a) => {
              const value = v?.attributes?.[a.name]
              const put = (x: number | undefined) => { const { [a.name]: _o, ...rest } = v?.attributes ?? {}; const next = x === undefined ? rest : { ...rest, [a.name]: Math.round(x) }; set(f.id, { attributes: Object.keys(next).length ? next : undefined }) }
              return <div key={a.name}><label className="check"><input type="checkbox" checked={value !== undefined} onChange={(e) => put(e.target.checked ? 0 : undefined)} />{a.name}</label>{value !== undefined && <Num label={`${a.name} value`} value={value} min={0} max={255} onChange={put} />}</div>
            })}</details>}
          </article>
        )
      })}</div></div>
    </main>
  )
}
