import { PART_NAMES } from '../../../../packages/model/src/extra.ts'
import { takesColour } from '../../../../packages/model/src/rig.ts'
import { useState, type CSSProperties, type DragEvent } from 'react'
import { inOrder, type Loaded, type AiContext } from '../api'
import { groupsOf } from '../../../../packages/model/src/rig.ts'
import { bodyOf } from '../../../../packages/model/src/body.ts'
import { modelKey } from '../../../../packages/model/src/fixture-type.ts'
import { directionText, headSetup } from '../../../../packages/model/src/direction.ts'
import { dmxRange, fixtureLabel, Icon, InGroup, Issues, Num, Page, useUnsaved, type ScreenProps } from '../ui'
import { mark, settle } from '../motion'
import { hashFor } from '../shell'
import { Groups } from './Groups'
import { Manual } from './Manual'
import { Describe } from './Describe'
import { GENERAL, modelContext, SHOW } from '../../../../packages/model/src/context.ts'
import { AiContextField } from '../ai-context'
import { FIXTURE_TYPES, FixtureWidget, headPose, Lamp, TopView, TYPE_NAMES, typeOf, useLampSize, type FixtureType } from '../widgets'

export function Overview({ id: projectId, project, whole, save, loaded }: ScreenProps & { id: string; loaded: Loaded }) {
  const { venue } = project
  const [context, setContext] = useState<AiContext>(project.context), [chosen, setChosen] = useState(venue.fixtures[0]?.id)
  const [map, setMap] = useState({ name: '', start: 1, text: '' }), [error, setError] = useState('')
  const [drag, setDrag] = useState<string>(), [spot, setSpot] = useState<number>()
  const dirty = JSON.stringify(context) !== JSON.stringify(project.context)
  useUnsaved(dirty)
  const fixtures = inOrder(venue.fixtures, (x) => x.id, context.fixtureOrder)
  /** The order is saved at once, on its own; text being typed stays on the screen, unsaved. */
  const place = (id: string, to: number) => {
    const ids = fixtures.map((x) => x.id), from = ids.indexOf(id), at = from < to ? to - 1 : to
    if (from < 0 || at === from || at < 0 || at >= ids.length) return
    ids.splice(from, 1); ids.splice(at, 0, id)
    mark()
    // The lights of other venues keep the order they have.
    const all = (old: string[]) => [...ids, ...old.filter((x) => !ids.includes(x))]
    setContext({ ...context, fixtureOrder: all(context.fixtureOrder) })
    requestAnimationFrame(settle)
    void save((latest) => ({ context: { ...latest.context, fixtureOrder: all(latest.context.fixtureOrder) } }), { keep: true })
  }
  const strip = useLampSize<HTMLElement>(fixtures.length)
  const hover = (e: DragEvent<HTMLElement>) => {
    if (!drag) return
    e.preventDefault()
    // A big rig takes several rows. The edge of the strip counts as the row next to it.
    const boxes = [...e.currentTarget.querySelectorAll('.lamp')].map((c) => c.getBoundingClientRect()), y = Math.min(Math.max(e.clientY, boxes[0]!.top), boxes.at(-1)!.bottom)
    const i = boxes.findIndex((r) => y < r.top || (y <= r.bottom && e.clientX < r.left + r.width / 2))
    setSpot(i < 0 ? fixtures.length : i)
  }
  const last = Math.max(32, ...venue.fixtures.map((f) => f.dmx.start + f.dmx.channels - 1))
  const setFixture = (id: string, part: { [K in keyof AiContext['fixtures'][string]]?: AiContext['fixtures'][string][K] | undefined }) => {
    const next = Object.fromEntries(Object.entries({ ...context.fixtures[id], ...part }).filter(([, v]) => v !== '' && v !== false && v !== undefined))
    const { [id]: _old, ...rest } = context.fixtures
    setContext({ ...context, fixtures: Object.keys(next).length ? { ...rest, [id]: next } : rest })
  }
  const setModel = (key: string, part: (old: AiContext['models'][string]) => AiContext['models'][string]) => setContext((now) => {
    const { [key]: old = {}, ...rest } = now.models, next = Object.fromEntries(Object.entries({ ...old, ...part(old) }).filter(([, v]) => (typeof v === 'string' || Array.isArray(v) ? v.length : v && Object.keys(v).length)))
    return { ...now, models: Object.keys(next).length ? { ...rest, [key]: next } : rest }
  })
  const [adding, setAdding] = useState(false), [describing, setDescribing] = useState(false)
  const addMap = () => {
    const channels = map.text.split('\n').filter((l) => l.trim()).map((l) => { const m = /^\s*(\d+)\s*[=:\-.\s]\s*(.+?)\s*$/.exec(l); return m ? { channel: Number(m[1]), function: m[2]! } : undefined })
    if (!map.name.trim() || !channels.length || channels.includes(undefined)) return setError('Enter a name and one channel per line, for example "1 = Dimmer".')
    setError(''); setMap({ name: '', start: 1, text: '' })
    setContext({ ...context, manualFixtures: [...context.manualFixtures, { name: map.name.trim(), dmxStart: map.start, channels: channels as { channel: number; function: string }[] }] })
  }
  const f = venue.fixtures.find((x) => x.id === chosen), n = f && (context.fixtures[f.id] ?? {})
  const key = f && modelKey(f), m = key === undefined ? undefined : context.models[key] ?? {}, alike = venue.fixtures.filter((x) => modelKey(x) === key)
  const [aimed, setAimed] = useState('')
  const setup = f?.capabilities.position ? headSetup(venue, context, f.id) : undefined
  const pose = f && headPose({ venue, context }, f.id, venue.positions.find((p) => p.id === aimed)?.aim.find((a) => a.fixture === f.id))
  const sample = (x: (typeof venue.fixtures)[number]) => ({ pose: headPose({ venue, context }, x.id), level: 85, colour: !takesColour(x) ? undefined : '#F2D59B' })
  /** Parts of one light share its channels, so they are one block on the map. */
  const blocks = venue.fixtures.filter((x, i, l) => l.findIndex((o) => o.dmx.start === x.dmx.start && o.profile === x.profile) === i).sort((a, b) => a.dmx.start - b.dmx.start)
  const partsOf = (x: (typeof venue.fixtures)[number]) => venue.fixtures.filter((o) => o.dmx.start === x.dmx.start && o.profile === x.profile)
  const able = ({ capabilities: c, colourExtras }: (typeof venue.fixtures)[number]) => [c.colour === 'rgb' && 'any colour', c.colour === 'wheel' && 'colour wheel', ...(colourExtras ?? []).map((x) => PART_NAMES[x.part]), c.dimmer && 'intensity', c.strobe && 'strobe', c.position && 'moves'].filter(Boolean).join(', ') || 'on and off'
  return (
    <Page title="Venue" note={`${venue.name}, ${venue.fixtures.length} fixtures. Drag them into the order you want to see everywhere`} actions={<><a className="button" href={hashFor(projectId, 'live')}><Icon name="live" />See the room in 3D</a><button className="primary" disabled={!dirty || adding} onClick={() => save({ context })}>Save</button></>}
      side={f && n && m && key !== undefined && <section className="panel" aria-label={fixtureLabel(f, context)} key={f.id}>
        <header><h2>{fixtureLabel(f, context)}</h2><small>DMX {dmxRange(f)}</small></header>
        {(groupsOf(venue, f.id).length > 0 || f.controlGroup) && <p className="muted">{[groupsOf(venue, f.id).length > 0 && `In ${groupsOf(venue, f.id).map((g) => g.name).join(', in ')}`, f.controlGroup && `Control group ${f.controlGroup}`].filter(Boolean).join('. ')}</p>}
        <div className={`showcase ${pose ? 'views' : ''}`}><FixtureWidget type={typeOf(f, context)} body={bodyOf(f, context)} glow={{ ...sample(f), pose }} />{pose && <><TopView pose={pose} colour="#F2D59B" /><small>From the room</small><small>From above</small></>}</div>
        <div className="row between"><small>{able(f)}</small><span className="row"><button className="icon-button flip" aria-label="Move left" title="Move left" disabled={fixtures[0] === f} onClick={() => place(f.id, fixtures.indexOf(f) - 1)}><Icon name="chevron" /></button><button className="icon-button" aria-label="Move right" title="Move right" disabled={fixtures.at(-1) === f} onClick={() => place(f.id, fixtures.indexOf(f) + 2)}><Icon name="chevron" /></button></span></div>
        <label className="field"><span>Kind of light</span><select value={typeOf(f, context)} onChange={(e) => setFixture(f.id, { type: e.target.value as FixtureType })}>{FIXTURE_TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></label>
        <fieldset className="about"><legend>Brand and model</legend>
          <div className="pair"><label className="field"><span>Brand</span><input value={m.brand ?? ''} placeholder={f.manufacturer} onChange={(e) => setModel(key, () => ({ brand: e.target.value }))} /></label><label className="field"><span>Model</span><input value={m.model ?? ''} placeholder={f.profile} title={m.model || f.profile} onChange={(e) => setModel(key, () => ({ model: e.target.value }))} /></label></div>
          <AiContextField about={modelContext(key)} label="AI Context of this model" value={m.context ?? ''} placeholder="Gobo: 0 open, 86 star" onChange={(context) => setModel(key, () => ({ context }))} hint={alike.length > 1 ? `Shared by all ${alike.length}: ${alike.map((x) => `${fixtureLabel(x, context)} (DMX ${dmxRange(x)})`).join(', ')}` : 'Shared by every light of this model. You have one.'} />
          <button className="describe-open" onClick={() => setDescribing(true)}><Icon name="live" />Shape, beam and channels</button>
          {describing && <Describe project={project} context={context} fixture={f} alike={alike.length} close={() => setDescribing(false)} use={(d) => setContext((now) => {
            const { body: _b, channels: _c, ...rest } = now.models[key] ?? {}, next = { ...rest, ...(d.body ? { body: d.body } : {}), ...(d.channels ? { channels: d.channels } : {}) }, { [key]: _m, ...others } = now.models
            return { ...now, models: Object.keys(next).length ? { ...others, [key]: next } : others, ...(d.type === typeOf(f, now) ? {} : { fixtures: { ...now.fixtures, ...Object.fromEntries(alike.map((x) => [x.id, { ...now.fixtures[x.id], type: d.type }])) } }) }
          })} />}
          <Manual id={projectId} model={m} busy={adding} setBusy={setAdding} change={(part) => setModel(key, () => part)} addFile={(file) => setModel(key, (old) => ({ dmxMapFiles: [...new Set([...(old.dmxMapFiles ?? []), file])] }))} /></fieldset>
        <fieldset className="about"><legend>Only this light</legend>
        {setup && pose && <>
          <div className="field"><span>How it is mounted</span><div className="segments two" role="group" aria-label="How it is mounted">{([['hanging', 'Upside down'], ['standing', 'Right side up']] as const).map(([v, t]) => <button key={v} aria-pressed={setup.mount === v} onClick={() => setFixture(f.id, { mount: v })}>{t}</button>)}</div><small>{setup.mount === 'hanging' ? 'Hanging from a truss or ceiling' : 'Standing on its base'}{!n.mount && ' (assumed)'}</small></div>
          <details><summary>The picture points the wrong way?</summary>
            <label className="field"><span>Compare with a position you know</span><select value={aimed} onChange={(e) => setAimed(e.target.value)}><option value="">Facing the room</option>{venue.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><small>{directionText(pose)}</small></label>
            <div className="row wrap"><button onClick={() => setFixture(f.id, { frontPan: Math.round(((((setup.frontPan / 100) * setup.panRange + 90) % 360) / setup.panRange) * 10000) / 100 })}>Turn a quarter</button><button aria-pressed={setup.panReversed} onClick={() => setFixture(f.id, { panReversed: !setup.panReversed })}>Swap left and right</button></div>
            <div className="pair"><Num label="Pan range (degrees)" value={setup.panRange} min={90} max={720} onChange={(panRange) => setFixture(f.id, { panRange })} /><Num label="Tilt range (degrees)" value={setup.tiltRange} min={90} max={360} onChange={(tiltRange) => setFixture(f.id, { tiltRange })} /></div>
            <p className="muted">The ranges are in the fixture's manual. All of this only changes the pictures and what agents are told, never what is sent to the light.</p>
          </details></>}
        <label className="field"><span>Your name for it</span><input value={n.label ?? ''} placeholder={f.name} onChange={(e) => setFixture(f.id, { label: e.target.value })} /></label>
        <label className="field"><span>Where it stands</span><input value={n.location ?? ''} placeholder="Left of the booth, facing the floor" onChange={(e) => setFixture(f.id, { location: e.target.value })} /></label>
        <AiContextField about={f.id} label="AI Context of this light" value={n.context ?? ''} placeholder="Anything different from the others" onChange={(context) => setFixture(f.id, { context })} hint="True for this one only. Where it differs, it wins over what the model says." />
        {f.capabilities.strobe && <label className="check"><input type="checkbox" checked={!!n.noStrobe} onChange={(e) => setFixture(f.id, { noStrobe: e.target.checked })} />Never strobe</label>}</fieldset>
        {f.wheelColours && <div className="field"><span>Colour wheel</span><span className="row wrap">{f.wheelColours.map((w) => <i key={w.name} className="swatch" style={{ background: w.colour }} title={w.name} />)}</span></div>}
        <details><summary>{f.attributes.length} other channel{f.attributes.length === 1 ? '' : 's'}</summary><ul className="links">{f.attributes.map((a) => <li key={a.name}><code>{f.dmx.start + a.channel - 1}</code> {a.name}</li>)}</ul></details>
      </section>}>
      <Issues issues={loaded.issues} about={{ project: loaded.project, save }} />
      <section ref={strip.ref} style={{ '--card': `${strip.card}px` } as CSSProperties} className={`stage venue-strip ${strip.size}`} aria-label="Fixtures" onDragOver={hover} onDrop={(e) => { e.preventDefault(); if (drag && spot !== undefined) place(drag, spot); setDrag(undefined); setSpot(undefined) }}>{fixtures.map((x, i) => (
        <Lamp key={x.id} data-flip={x.id} fixture={x} context={context} glow={sample(x)} group={<InGroup project={project} id={x.id} />} text={strip.size === 'tiny' ? dmxRange(x) : `DMX ${dmxRange(x)}`} title={context.fixtures[x.id]?.location ?? 'Drag to reorder'} role="button" tabIndex={0} aria-pressed={x.id === chosen} aria-label={`${fixtureLabel(x, context)}, DMX ${dmxRange(x)}`} draggable
          className={`${drag === x.id ? 'dragging' : ''} ${spot === i ? 'before' : ''} ${spot === fixtures.length && i === fixtures.length - 1 ? 'after' : ''}`}
          onClick={() => setChosen(x.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosen(x.id) } }}
          onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.name); setDrag(x.id); setChosen(x.id) }} onDragEnd={() => { setDrag(undefined); setSpot(undefined) }} />
      ))}</section>
      <section className="dmx" aria-label="DMX map"><div className="dmx-bar">{blocks.map((x) => { const name = partsOf(x).length > 1 ? x.profile : fixtureLabel(x, context); return <button key={x.id} aria-pressed={partsOf(x).some((o) => o.id === chosen)} onClick={() => setChosen(x.id)} style={{ left: `${((x.dmx.start - 1) / last) * 100}%`, width: `${(x.dmx.channels / last) * 100}%` }} title={`${name}: DMX ${dmxRange(x)}`} aria-label={`${name}: DMX ${dmxRange(x)}`}><span>{name}</span></button> })}</div><div className="row between"><small>DMX 1</small><small>{last}</small></div></section>
      <Groups project={project} whole={whole} save={save} pick={setChosen} />
      <div className="columns">
        <section><h2>The show</h2><AiContextField about={SHOW} label="AI Context of the show" rows={5} value={context.show ?? ''} placeholder="A winter wedding for 90. Elegant until the first dance, then a party that peaks at midnight and ends warm." onChange={(show) => setContext(({ show: _s, ...now }) => (show ? { ...now, show } : now))} hint="What it is for, how it should feel and how it goes from start to end. Every loop, look, position and cue an agent makes has to serve this." />
          <h2>About this venue</h2><AiContextField about={GENERAL} label="AI Context of the venue" rows={6} value={context.general} placeholder="Weddings of 80 to 120 people. The bar is on the right. No strobe before ten." onChange={(general) => setContext({ ...context, general })} hint="Anything agents should know about the venue, the crowd or your style. It is never sent to SoundSwitch." />
          {!!loaded.warnings.length && <details><summary>{loaded.warnings.length} things to know about this project</summary><ul className="links">{loaded.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}</section>
        <section><h2>Fixtures SoundSwitch does not know</h2><p className="muted">For information only. To control one, add it in SoundSwitch and save there, then import the changes when this app offers them.</p>
          {context.manualFixtures.map((m, i) => <p key={i} className="row between"><span>{m.name}, DMX {m.dmxStart}: {m.channels.map((c) => `${c.channel} ${c.function}`).join(', ')}</span><button className="icon-button" aria-label={`Remove ${m.name}`} onClick={() => setContext({ ...context, manualFixtures: context.manualFixtures.toSpliced(i, 1) })}><Icon name="close" /></button></p>)}
          <details><summary>Describe one</summary>
            <div className="pair"><label className="field"><span>Fixture name</span><input value={map.name} onChange={(e) => setMap({ ...map, name: e.target.value })} /></label><Num label="First DMX address" value={map.start} min={1} max={512} onChange={(start) => setMap({ ...map, start })} /></div>
            <label className="field"><span>Channels, one per line</span><textarea rows={4} placeholder={'1 = Dimmer\n2 = Red'} value={map.text} onChange={(e) => setMap({ ...map, text: e.target.value })} /></label>
            {error && <p className="banner error" role="alert">{error}</p>}<button onClick={addMap}>Add it</button></details></section>
      </div>
    </Page>
  )
}
