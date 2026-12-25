import { useMemo, useRef, useState } from 'react'
import { bodyOf, GOBOS, HOUSINGS, PROGRAMS, readChannel, typeFor, usualBody, USUAL_RANGES, channelUses, type Body, type ChannelRange, type ChannelUse, type FullBody, type Gobo, type Program, type Use } from '../../../../packages/model/src/body.ts'
import { aimAt, headSetup } from '../../../../packages/model/src/direction.ts'
import { FIXTURE_TYPES, modelKey, type FixtureType } from '../../../../packages/model/src/fixture-type.ts'
import { takesColour } from '../../../../packages/model/src/rig.ts'
import type { Room } from '../../../../packages/model/src/room.ts'
import type { Signal } from '../../../../packages/model/src/simulate.ts'
import type { Fixture, AiContext, Project } from '../api'
import { Dialog } from '../dialog'
import { GOBO_NAMES, GOBO_PATHS } from '../live/gobos'
import RoomView, { type Source } from '../live/RoomView'
import { fill, Icon, Num } from '../ui'
import { TYPE_NAMES } from '../widgets'

const USE_NAMES: Record<Use, string> = { none: 'Nothing you can see', gobo: 'Gobo wheel', 'gobo-turn': 'Turns the gobo', prism: 'Prism', zoom: 'Zoom', white: 'Separate white LEDs: how bright', 'white-strobe': 'Separate white LEDs: strobe', flash: 'Separate strobe LEDs', smoke: 'Smoke', motor: 'Motor that turns the beams', laser: 'Laser on and its colour', 'laser-turn': 'Turns the laser', 'laser-strobe': 'Laser strobe', program: 'Built-in program', 'program-speed': 'Speed of the program' }
const PROGRAM_NAMES: Record<Program, string> = { solid: 'One steady colour', fade: 'Fades through colours', jump: 'Jumps between colours', pulse: 'Pulses', chase: 'Chase', rainbow: 'Rainbow' }
const TURNS: Use[] = ['gobo-turn', 'prism', 'motor', 'laser-turn'], LEVELS: Use[] = ['white', 'white-strobe', 'flash', 'smoke', 'zoom', 'laser-strobe', 'program-speed']
const ROOM: Room = { width: 5, depth: 5, height: 3, objects: [] }, HELD = { x: -0.9, y: 1.5, z: 1.9, turn: 35, tilt: -18 }
const GoboPicture = ({ of }: { of: Gobo }) => <svg className="gobo" viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="50" fill="#0a0b0f" /><path d={GOBO_PATHS[of]} fillRule="evenodd" fill="#fff" /></svg>

export interface Described { type: FixtureType; body: Body | undefined; channels: Record<string, ChannelUse> | undefined }

/** What a model is built like and what its channel values do, with the light itself beside it to try them on. */
export function Describe({ project, context, fixture: f, alike, use, close }: { project: Project; context: AiContext; fixture: Fixture; alike: number; use: (d: Described) => void; close: () => void }) {
  const key = modelKey(f), m = context.models[key] ?? {}, [type, setType] = useState(typeFor(f, context)), [own, setOwn] = useState<Body>(m.body ?? {}), [channels, setChannels] = useState(m.channels ?? {}), [tab, setTab] = useState<'build' | 'channels'>('build')
  const [tried, setTried] = useState<Record<string, number>>({}), [level, setLevel] = useState(100), [colour, setColour] = useState(f.wheelColours?.[1]?.colour ?? '#FF7A1A'), [edited, setEdited] = useState<string>()
  // The light alone in a small room, as it is described now.
  const shown = useMemo(() => {
    const { place: _p, ...rest } = context.fixtures[f.id] ?? {}
    return { venue: { ...project.venue, fixtures: [f] }, context: { ...context, fixtures: { [f.id]: { ...rest, type, place: HELD } }, models: { [key]: { ...m, body: own, channels } } } }
  }, [project, context, f, type, own, channels])
  const body = bodyOf(f, shown.context), usual = usualBody(f, type), uses = channelUses(f, shown.context)
  const signal: Signal = { colour: takesColour(f) ? colour : undefined, level: f.capabilities.dimmer ? level : 0, strobe: 0, position: undefined, values: tried, aim: f.capabilities.position ? aimAt(headSetup(project.venue, shown.context, f.id), 40, -22) : undefined }
  const now = useRef(signal); now.current = signal
  const [source] = useState<Source>(() => ({ running: () => true, at: () => performance.now() / 1000, beat: () => performance.now() / 500, signal: () => now.current, subscribe: () => () => {} }))
  const set = <K extends keyof Body>(k: K, v: Body[K]) => setOwn((o) => { const { [k]: _old, ...rest } = o; return v === usual[k] ? rest : { ...rest, [k]: v } })
  const size = (k: 'width' | 'height' | 'depth', t: string) => <Num label={t} unit="cm" value={body[k]} min={2} max={600} onChange={(v) => set(k, v)} />
  const pick = <K extends 'shape' | 'edge' | 'housing'>(k: K, t: string, options: [FullBody[K], string][]) => <label className="field"><span>{t}</span><select value={body[k]} onChange={(e) => set(k, e.target.value as Body[K])}>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
  const setUse = (name: string, u: ChannelUse | undefined) => setChannels((c) => { const { [name]: _old, ...rest } = c; return u ? { ...rest, [name]: u } : rest })
  const is = (x: Use) => uses.some((u) => u.use.does === x), wrong = uses.find((u) => u.use.ranges?.some((r) => r.from > r.to))
  return <Dialog title={`Describe ${m.model || f.profile}`} wide onCancel={close} actions={<button className="primary" disabled={!!wrong} onClick={() => { use({ type, body: Object.keys(own).length ? own : undefined, channels: Object.keys(channels).length ? channels : undefined }); close() }}>Use this</button>}>
    <p className="muted">{alike > 1 ? `Counts for all ${alike} lights of this model. ` : ''}It makes the pictures and the 3D view look like your light, and tells agents what values do. Nothing here is sent to the light.</p>
    <div className="describe">
      <div className="bench"><RoomView project={shown} room={ROOM} source={source} options={{ crowd: false, daylight: 0.16, haze: 0.4 }} view="side" label="The light as described" />
        <h3>Try it</h3>
        {f.capabilities.dimmer && <Try name="Intensity" max={100} value={level} set={setLevel} says={`${level}%`} />}
        {takesColour(f) && <label className="try"><span>Colour</span>{f.wheelColours ? <span className="row wrap">{f.wheelColours.map((w) => <button type="button" key={w.name} className="swatch" style={{ background: w.colour }} aria-label={`Try ${w.name}`} title={w.name} onClick={() => setColour(w.colour)} />)}</span> : <input type="color" aria-label="Try a colour" value={colour.toLowerCase()} onChange={(e) => setColour(e.target.value.toUpperCase())} />}</label>}
        {uses.filter((u) => u.use.does !== 'none').map((u) => <Try key={u.name} name={u.name} max={255} value={tried[u.name] ?? 0} set={(v) => setTried((t) => ({ ...t, [u.name]: v }))} says={inWords(u.use, tried[u.name] ?? 0)} />)}
      </div>
      <div>
        <div className="segments two" role="group" aria-label="What to describe">{([['build', 'How it is built'], ['channels', 'What its channels do']] as const).map(([v, t]) => <button type="button" key={v} aria-pressed={tab === v} onClick={() => setTab(v)}>{t}</button>)}</div>
        {tab === 'build' ? <>
          <label className="field"><span>Kind of light</span><select aria-label="Kind of this model" value={type} onChange={(e) => setType(e.target.value as FixtureType)}>{FIXTURE_TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></label>
          <div className="pair">{!f.capabilities.position && pick('shape', 'Shape', [['box', 'Box'], ['round', 'Round, like a par can']])}{pick('housing', 'Housing', HOUSINGS.map((h) => [h, h[0]!.toUpperCase() + h.slice(1)]))}</div>
          <div className="three">{size('width', 'Width')}{size('height', 'Height')}{size('depth', 'Depth')}</div>
          <h3>Light</h3>
          <div className="pair"><Num label="Power" unit="watts" value={body.watts} min={1} max={3000} onChange={(v) => set('watts', v)} /><Num label="Beam angle" unit="degrees" value={body.beamAngle} min={0.1} max={170} step={0.5} onChange={(v) => set('beamAngle', v)} /></div>
          <div className="pair">{pick('edge', 'Edge of the beam', [['sharp', 'Sharp, like a spot'], ['soft', 'Soft, like a wash']])}{is('zoom') ? <Num label="Widest zoom" unit="degrees" value={body.wideAngle} min={0.1} max={170} onChange={(v) => set('wideAngle', v)} /> : is('prism') ? <Num label="Beams through the prism" value={body.facets} min={2} max={18} onChange={(v) => set('facets', Math.round(v))} /> : <span />}</div>
          {(type === 'derby' || type === 'laser' || body.beams > 1) && <div className="pair"><Num label="Number of beams" value={body.beams} min={1} max={24} onChange={(v) => set('beams', Math.round(v))} /><Num label="Spread over" unit="degrees" value={body.fan} min={0} max={180} onChange={(v) => set('fan', v)} /></div>}
          <h3>LEDs on the front</h3>
          <div className="three"><Num label="Side by side" value={body.columns} min={1} max={32} onChange={(v) => set('columns', Math.round(v))} /><Num label="Rows" value={body.rows} min={1} max={16} onChange={(v) => set('rows', Math.round(v))} />{is('white') ? <Num label="White rows" value={body.whiteRows} min={0} max={8} onChange={(v) => set('whiteRows', Math.round(v))} /> : <span />}</div>
          <small>1 by 1 is a single lens. For many small LEDs, count the zones you can see, not every LED.</small>
          {Object.keys(own).length > 0 && <button type="button" className="plain link" onClick={() => setOwn({})}>Back to a usual {TYPE_NAMES[type].toLowerCase()}</button>}
        </> : <>
          <small>Take the values from the DMX map in the manual. Colour, intensity, strobe, pan and tilt are known from SoundSwitch.</small>
          {uses.map((u) => <section className="channel" key={u.name}>
            <div className="row between"><b>{u.name}</b><small>channel {u.channel}{u.guessed ? ', by its name' : ''}</small></div>
            <div className="row"><select aria-label={`What ${u.name} does`} value={u.use.does} onChange={(e) => setUse(u.name, { does: e.target.value as Use })}>{Object.entries(USE_NAMES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
              {u.use.does !== 'none' && <button type="button" aria-expanded={edited === u.name} aria-label={`Values of ${u.name}`} onClick={() => setEdited(edited === u.name ? undefined : u.name)}>{u.use.ranges?.length ? `${u.use.ranges.length} ranges` : 'Usual values'}</button>}</div>
            {edited === u.name && u.use.does !== 'none' && <Ranges name={u.name} does={u.use.does} ranges={u.use.ranges?.length ? u.use.ranges : USUAL_RANGES[u.use.does]} set={(ranges) => setUse(u.name, { does: u.use.does, ...(ranges ? { ranges } : {}) })} own={!!u.use.ranges?.length} test={(v) => setTried((t) => ({ ...t, [u.name]: v }))} />}
          </section>)}
          {!uses.length && <p className="hint">This light has no other channels.</p>}{wrong && <p className="banner error" role="alert">In {wrong.name}, a range ends before it starts.</p>}
        </>}
      </div>
    </div>
  </Dialog>
}

const Try = ({ name, max, value, set, says }: { name: string; max: number; value: number; set: (v: number) => void; says: string }) => <label className="try"><span>{name}</span><input type="range" aria-label={`Try ${name}`} min={0} max={max} value={value} style={fill(value, max)} onChange={(e) => set(e.target.valueAsNumber)} /><small>{max === 255 && <code>{value}</code>} {says}</small></label>
/** What a value does, in a few words. */
export function inWords(use: ChannelUse, value: number): string {
  const r = readChannel(use, value), x = r.range
  if (r.off || !x) return x?.name ?? 'off'
  return x.name ?? (x.picture ? GOBO_NAMES[x.picture] : x.program ? PROGRAM_NAMES[x.program] : r.spin ? `turning ${Math.abs(Math.round(r.spin * 100))}%${r.spin < 0 ? ', backwards' : ''}` : x.level ? `${Math.round(r.level * 100)}%` : 'on')
}

function Ranges({ name, does, ranges, set, own, test }: { name: string; does: Use; ranges: ChannelRange[]; set: (r: ChannelRange[] | undefined) => void; own: boolean; test: (v: number) => void }) {
  const change = (i: number, r: ChannelRange) => { set(ranges.map((x, k) => (k === i ? r : x))); test(Math.round((r.from + r.to) / 2)) }
  const kind = (r: ChannelRange) => (r.off ? 'off' : does === 'gobo' ? r.picture ?? 'cycle' : does === 'program' ? r.program ?? 'chase' : r.spin ? 'spin' : 'on')
  const kinds: [string, string][] = [['off', 'Off'], ...(does === 'gobo' ? [...GOBOS.map((g): [string, string] => [g, GOBO_NAMES[g]]), ['cycle', 'Changes by itself'] as [string, string]] : does === 'program' ? PROGRAMS.map((p): [string, string] => [p, PROGRAM_NAMES[p]]) : TURNS.includes(does) ? [['on', does === 'prism' ? 'In, still' : 'Stands at an angle'], ['spin', 'Turning']] as [string, string][] : [['on', 'On']] as [string, string][])]
  const made = ({ from, to, name: n, colours }: ChannelRange, k: string): ChannelRange => {
    const base = { from, to, ...(n ? { name: n } : {}) }, spin = { start: 5, end: 100 }
    if (k === 'off') return { ...base, off: true }
    if (does === 'gobo') return k === 'cycle' ? { ...base, spin } : { ...base, picture: k as Gobo }
    if (does === 'program') return { ...base, program: k as Program, ...(colours ? { colours } : {}) }
    if (k === 'spin') return { ...base, spin }
    return { ...base, ...(does === 'laser' ? { colours: colours ?? ['#FF0000'] } : does === 'prism' ? {} : { level: { start: 0, end: 100 } }) }
  }
  const add = () => { const from = Math.min(255, Math.max(-1, ...ranges.map((r) => r.to)) + 1); set([...ranges, made({ from, to: 255 }, kinds[1]![0])]) }
  return <div className="ranges">{ranges.map((r, i) => {
    const ramp = r.off ? undefined : r.spin ? 'spin' as const : r.level && (LEVELS.includes(does) || TURNS.includes(does)) ? 'level' as const : undefined, colours = r.colours ?? []
    return <div className="range" key={i}>
      <Num label={`${name} range ${i + 1} from`} value={r.from} min={0} max={255} onChange={(v) => change(i, { ...r, from: Math.round(v) })} /><Num label={`${name} range ${i + 1} to`} value={r.to} min={0} max={255} onChange={(v) => change(i, { ...r, to: Math.round(v) })} />
      <select aria-label={`${name} range ${i + 1} does`} value={kind(r)} onChange={(e) => change(i, made(r, e.target.value))}>{kinds.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>{r.picture ? <GoboPicture of={r.picture} /> : <span />}
      <button type="button" className="icon-button" aria-label={`Remove ${name} range ${i + 1}`} onClick={() => set(ranges.toSpliced(i, 1))}><Icon name="close" /></button>
      <div className="more"><input aria-label={`${name} range ${i + 1} name`} placeholder="Name in the manual" maxLength={80} value={r.name ?? ''} onChange={(e) => { const { name: _n, ...rest } = r; change(i, e.target.value ? { ...rest, name: e.target.value } : rest) }} />
        {ramp && <span className="ramp">{(['start', 'end'] as const).map((k) => <Num key={k} label={`${name} range ${i + 1} ${ramp === 'spin' ? 'speed' : 'level'} at ${k}`} value={r[ramp]![k]} min={ramp === 'spin' ? -100 : 0} max={100} onChange={(v) => change(i, { ...r, [ramp]: { ...r[ramp]!, [k]: v } })} />)}<small>% {ramp === 'spin' ? 'speed, first to last value; below 0 turns the other way' : 'first to last value'}</small></span>}
        {!r.off && (does === 'program' || does === 'laser') && r.program !== 'rainbow' && <span className="row wrap">{colours.map((c, k) => <input key={k} type="color" aria-label={`${name} range ${i + 1} colour ${k + 1}`} value={c.toLowerCase()} onChange={(e) => change(i, { ...r, colours: colours.toSpliced(k, 1, e.target.value.toUpperCase()) })} />)}{colours.length < 7 && <button type="button" className="icon-button" aria-label={`Add a colour to ${name} range ${i + 1}`} onClick={() => change(i, { ...r, colours: [...colours, '#FFFFFF'] })}><Icon name="plus" /></button>}{colours.length > 1 && <button type="button" className="icon-button" aria-label={`Remove the last colour of ${name} range ${i + 1}`} onClick={() => change(i, { ...r, colours: colours.slice(0, -1) })}><Icon name="minus" /></button>}</span>}</div>
    </div>
  })}<div className="row"><button type="button" onClick={add}><Icon name="plus" />Add a range</button>{own && <button type="button" className="plain link" onClick={() => set(undefined)}>Back to usual values</button>}</div></div>
}
