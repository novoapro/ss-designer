import { useContext, useMemo, useState } from 'react'
import type { Fixture, Project } from '../api'
import { said, seen } from '../../../../packages/model/src/extra.ts'
import { randomColours, randomLevels, randomStrobes, type Blend, type Curve } from '../../../../packages/model/src/random.ts'
import { takesColour, targetsOf } from '../../../../packages/model/src/rig.ts'
import { Dialog } from '../dialog'
import { fade, KindMark } from '../marks'
import { BASIC, LEDS, Palette, type Swatch } from '../palette'
import { fixtureLabel, Icon, Num, partsOf, Slider } from '../ui'
import { barBeat, endOf, startOf, TITLES, type Ev, type Item, type Kind, type Span } from './model'

const KINDS = ['colour', 'intensity', 'strobe'] as const
type Made = (typeof KINDS)[number]
const SIZES: [number, string, string][] = [[32, '8 bars', ''], [16, '4 bars', ''], [8, '2 bars', ''], [4, '1 bar', '4 beats'], [2, '1/2 bar', '2 beats'], [1, '1/4 bar', '1 beat'], [0.5, '1/8 bar', '1/2 beat'], [0.25, '1/16 bar', '1/4 beat']]
const BLENDS: [Blend, string, string][] = [['solid', 'Solid', 'Each step is one colour, and jumps to the next.'], ['joined', 'Joined fades', 'Each step fades to the next colour, where the following one goes on.'], ['separate', 'Separate fades', 'Each step is a fade of its own between two colours.'], ['mixed', 'Mixed', 'Some steps hold a colour, others fade to the next.']]
const CURVES: [Curve, string, string][] = [['steps', 'Steps', 'Jumps to a level and holds it.'], ['ramps', 'Ramps', 'Glides from level to level.'], ['pulses', 'Pulses', 'Starts high and falls to the lowest level, every step.']]
/** More than this many strobed beats without a break gets a warning when the loop is saved, too. */
const LONG = 8

interface Settings { kind: Made; sizes: Record<Made, number[]>; colours: Swatch[]; shuffle: boolean; blend: Blend; curve: Curve; levels: [number, number]; speeds: [number, number]; share: number; burst: number; ramp: boolean }
/** As they were the last time, until the page is loaded again. */
let last: Settings = { kind: 'colour', sizes: { colour: [4], intensity: [1], strobe: [4] }, colours: [], shuffle: true, blend: 'solid', curve: 'pulses', levels: [20, 100], speeds: [50, 90], share: 40, burst: 1, ramp: false }

const key = (c: Swatch) => said(c.colour, c.extra)
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string, string][]; onChange: (v: T) => void }) {
  return <div className="field" role="group" aria-label={label}><span>{label}</span><div className="segments fit">{options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}</div><small>{options.find(([v]) => v === value)![2]}</small></div>
}

export interface Rolled { kind: Made; owner: string; from: number; to: number; events: Ev[] }
/** Fills some bars of a track with random colours, levels or strobes, and shows them first. */
export function RandomDialog({ project, items, chosen, span, length, bpm, owners, away, onCancel, onUse }: { project: Project; items: Item[]; chosen: Item[]; /** Selected beats without anything in them. */ span: Span | undefined; length: number; bpm: number; /** The tracks on the screen. */ owners: ReadonlySet<string>; /** Kinds the filter hides. */ away: ReadonlySet<Kind>; onCancel: () => void; onUse: (r: Rolled) => void }) {
  const { colours: mine } = useContext(Palette), targets = useMemo(() => targetsOf(project.venue).filter((t) => owners.has(t.id)), [project, owners])
  // What is selected says where to start: its bars, its track and its kind.
  const about = chosen.filter((i) => i.kind !== 'active' && i.kind !== 'placed'), only = <T,>(of: (i: Item) => T) => (new Set(about.map(of)).size === 1 ? of(about[0]!) : undefined), bars = length / 4
  const inLoop = useMemo(() => [...new Map(items.flatMap((i) => (i.kind === 'colour' ? [{ name: '', colour: String(i.ev.start), extra: i.ev.startExtra }, { name: '', colour: String(i.ev.end), extra: i.ev.endExtra }] : [])).map((c) => [key(c), { ...c, name: key(c) }])).values()], [items])
  const [s, setS] = useState<Settings>(() => {
    const kind = KINDS.find((k) => k === only((i) => i.kind) || span?.kinds.includes(k)) ?? last.kind
    return { ...last, kind: away.has(kind) ? KINDS.find((k) => !away.has(k)) ?? kind : kind, colours: last.colours.length ? last.colours : inLoop.length > 1 ? inLoop.slice(0, 6) : BASIC.filter((c) => ['Red', 'Blue', 'Magenta'].includes(c.name)) }
  })
  const [track, setTrack] = useState(only((i) => i.owner) ?? span?.owner ?? 'main'), [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 31)), [other, setOther] = useState('#FFD700')
  const [first, setFirstBar] = useState(span ? Math.floor(span.from / 4 + 1e-6) + 1 : about.length ? Math.max(1, Math.floor(Math.min(...about.map((i) => startOf(i.ev))) / 4 + 1e-6) + 1) : 1), [end, setEndBar] = useState(span ? Math.ceil(span.to / 4 - 1e-6) : about.length ? Math.min(bars, Math.max(1, Math.ceil(Math.max(...about.map((i) => endOf(i.ev))) / 4 - 1e-6))) : bars)
  // Selected beats are used exactly, also within a bar, until other bars are chosen.
  const [exact, setExact] = useState(span && (span.from % 4 || span.to % 4) ? span : undefined)
  const setFirst: typeof setFirstBar = (v) => { setExact(undefined); setFirstBar(v) }, setEnd: typeof setEndBar = (v) => { setExact(undefined); setEndBar(v) }
  const lastBar = Math.max(first, end), from = exact?.from ?? (first - 1) * 4, to = exact?.to ?? lastBar * 4, whole = from === 0 && to === length, sizes = s.sizes[s.kind]
  const set = (part: Partial<Settings>) => setS((now) => ({ ...now, ...part }))

  const able = targets.filter((t) => (s.kind === 'colour' ? takesColour(t) : s.kind === 'intensity' ? t.capabilities.dimmer : t.capabilities.strobe))
  const target = able.find((t) => t.id === track), owner = target?.id ?? 'main', lights = target ? target.members ?? [target as Fixture] : project.venue.fixtures, parts = partsOf(project, lights)
  const usable = (c: Swatch) => !c.extra || parts.some((p) => c.extra![p.part]), picked = s.colours.filter(usable)
  const shown = ([...(target?.wheelColours ?? BASIC), ...parts.map((p) => LEDS[p.part]), ...mine, ...inLoop, ...picked] as Swatch[]).filter((c, i, all) => usable(c) && all.findIndex((x) => key(x) === key(c)) === i)

  const events = useMemo<Ev[]>(() => {
    const stretch = { from, to, sizes, close: whole }
    if (s.kind === 'colour') return picked.length > 1 ? randomColours({ ...stretch, colours: picked.map(({ colour, extra }) => ({ colour, extra })), shuffle: s.shuffle, blend: s.blend }, seed) : []
    if (s.kind === 'intensity') return randomLevels({ ...stretch, min: s.levels[0], max: s.levels[1], curve: s.curve }, seed)
    return randomStrobes({ ...stretch, min: s.speeds[0], max: s.speeds[1], share: s.share, burst: s.burst, ramp: s.ramp }, seed)
  }, [s, seed, from, to, whole, sizes, picked.map(key).join()])
  const there = items.filter((i) => i.owner === owner && i.kind === s.kind && (s.kind === 'intensity' ? startOf(i.ev) >= from && startOf(i.ev) <= to : startOf(i.ev) < to && endOf(i.ev) > from)).length

  const rate = bpm / 60 / Math.min(...sizes), jumps = s.kind === 'colour' ? s.blend !== 'joined' : s.kind === 'intensity' && s.curve !== 'ramps' && Math.abs(s.levels[1] - s.levels[0]) >= 20
  let run = 0, longest = 0
  if (s.kind === 'strobe') events.forEach((e, i) => { run = (i && events[i - 1]!.to === e.from ? run : 0) + e.to! - e.from!; longest = Math.max(longest, run) })
  const spared = s.kind === 'strobe' ? lights.filter((f) => project.notes.fixtures[f.id]?.noStrobe && f.capabilities.strobe).map((f) => fixtureLabel(f, project.notes)) : []
  const warnings = [
    jumps && rate > 3 && `At ${bpm} BPM the shortest step changes ${Math.round(rate * 10) / 10} times a second. Above 3, flashing can harm people with photosensitive epilepsy, so keep it to a few beats.`,
    longest > LONG && `This strobes for ${longest} beats without a break. Fewer steps or shorter bursts are easier on the eyes.`,
    spared.length > 0 && `Your notes say ${spared.join(', ')} should not strobe.${owner === 'main' ? ' On the main track it reaches every light; choose a track to strobe only some.' : ''}`,
  ].filter((x) => typeof x === 'string')

  const at = (beat: number) => `${((beat - from) / (to - from)) * 100}%`, count = to / 4 - from / 4, tick = Math.max(1, Math.ceil(count / 16)), bar1 = Math.ceil(from / 4 - 1e-6)
  const flip = (c: Swatch) => set({ colours: picked.some((x) => key(x) === key(c)) ? picked.filter((x) => key(x) !== key(c)) : [...picked, c] })
  const use = () => { if (!events.length) return; last = s; onUse({ kind: s.kind, owner, from, to, events }) }
  const slider = (label: string, value: number, change: (v: number) => void) => <div className="level"><span aria-hidden>{label}</span><Slider label={label} value={value} onChange={change} /></div>
  const pair = (label: string, value: [number, number], change: (v: [number, number]) => void) => <div className="pair">{slider(`Lowest ${label}`, value[0], (v) => change([v, Math.max(v, value[1])]))}{slider(`Highest ${label}`, value[1], (v) => change([Math.min(v, value[0]), v]))}</div>
  return (
    <Dialog title="Random" wide onCancel={onCancel} onSubmit={use} actions={<><button type="button" onClick={() => setSeed((n) => n + 1)}><Icon name="dice" />Shuffle</button><button className="primary" disabled={!events.length}>Put in the loop</button></>}>
      <div className="random">
        <div className="segments" role="group" aria-label="What to make">{KINDS.map((k) => <button type="button" key={k} aria-pressed={s.kind === k} disabled={away.has(k)} title={away.has(k) ? 'Hidden by the filter now. Show it to make some' : undefined} onClick={() => set({ kind: k })}><KindMark kind={k} />{TITLES[k]}</button>)}</div>
        <div className="where">
          <label className="field"><span>Track</span><select aria-label="Track" value={owner} onChange={(e) => setTrack(e.target.value)}><option value="main">Main track, all fixtures</option>{able.map((t) => <option key={t.id} value={t.id}>{t.members ? `${t.name}, group` : fixtureLabel(t as Fixture, project.notes)}</option>)}</select></label>
          <Num label="From bar" value={first} min={1} max={bars} onChange={(v) => { const n = Math.round(v); setFirst(n); setEnd((e) => Math.max(e, n)) }} />
          <Num label="To bar" value={lastBar} min={first} max={bars} onChange={(v) => setEnd(Math.round(v))} />
          <button type="button" disabled={whole} onClick={() => { setFirst(1); setEnd(bars) }}>Whole loop</button>
        </div>
        {exact && <p className="muted">Only the selected beats: bar {barBeat(exact.from)} to {barBeat(exact.to)}. Change a bar to use whole bars instead.</p>}
        <div className="field" role="group" aria-label="A change every"><span>A change every</span>
          <div className="row wrap">{SIZES.map(([n, text, beats]) => <button type="button" className="length" key={n} aria-label={text} aria-pressed={sizes.includes(n)} title={beats || undefined} onClick={() => { const next = sizes.includes(n) ? sizes.filter((x) => x !== n) : [...sizes, n]; if (next.length) set({ sizes: { ...s.sizes, [s.kind]: next } }) }}>{text}</button>)}</div>
          <small>{sizes.length > 1 ? 'Every step takes one of these lengths at random.' : 'Choose several to mix them.'}</small></div>

        {s.kind === 'colour' && <>
          <div className="field" role="group" aria-label="Colours to use"><span>Colours to use{picked.length > 0 && `: ${picked.length}`}</span>
            <div className="row wrap">{shown.map((c) => { const n = picked.findIndex((x) => key(x) === key(c)); return <button type="button" key={key(c)} className="swatch big" style={{ background: seen(c.colour, c.extra) }} title={c.name} aria-label={`Use ${c.name}`} aria-pressed={n >= 0} onClick={() => flip(c)}>{n >= 0 && <b>{n + 1}</b>}</button> })}
              <span className="row other"><input type="color" aria-label="Another colour" value={other.toLowerCase()} onChange={(e) => setOther(e.target.value.toUpperCase())} /><button type="button" disabled={picked.some((c) => key(c) === other)} onClick={() => flip({ name: other, colour: other })}><Icon name="plus" />Add</button></span></div>
            <small className={picked.length < 2 ? 'warn' : ''}>{picked.length < 2 ? 'Choose at least two colours.' : 'The numbers are the order in which you chose them.'}</small></div>
          <div className="pair"><Choice label="Order" value={s.shuffle ? 'random' : 'listed'} options={[['random', 'Random', 'Each colour has its turn before any comes back.'], ['listed', 'As numbered', 'One after the other, then from the first again.']]} onChange={(v) => set({ shuffle: v === 'random' })} />
            <Choice label="Transition" value={s.blend} options={BLENDS} onChange={(blend) => set({ blend })} /></div></>}
        {s.kind === 'intensity' && <>{pair('level', s.levels, (levels) => set({ levels }))}<Choice label="Shape" value={s.curve} options={CURVES} onChange={(curve) => set({ curve })} /></>}
        {s.kind === 'strobe' && <>{pair('speed', s.speeds, (speeds) => set({ speeds }))}
          <div className="pair">{slider('Steps with a strobe', s.share, (share) => set({ share }))}<label className="field"><span>Each lasts at most</span><select aria-label="Each lasts at most" value={s.burst} onChange={(e) => set({ burst: Number(e.target.value) })}>{SIZES.map(([n, text]) => <option key={n} value={n}>{text}</option>)}</select></label></div>
          <label className="check"><input type="checkbox" checked={s.ramp} onChange={(e) => set({ ramp: e.target.checked })} />Change speed during a strobe</label></>}

        <div className={`roll ${s.kind}`} role="img" aria-label={`Preview, ${events.length} ${s.kind === 'intensity' ? 'points' : 'blocks'}`}>
          <div className="bars">{Array.from({ length: Math.max(0, Math.ceil((to / 4 - bar1) / tick - 1e-6)) }, (_, i) => <i key={i} style={{ left: at((bar1 + i * tick) * 4) }}>{bar1 + i * tick + 1}</i>)}</div>
          {s.kind === 'intensity' ? <svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={events.map((e) => `${((e.beat! - from) / (to - from)) * 100},${98 - e.percent! * 0.96}`).join(' ')} /></svg>
            : events.map((e, i) => <b key={i} style={{ left: at(e.from!), width: `${((e.to! - e.from!) / (to - from)) * 100}%`, ...(s.kind === 'colour' ? { background: fade(e) } : { height: `${20 + (Number(e.start) + Number(e.end)) * 0.35}%` }) }} />)}
        </div>
        <p className="muted">{events.length} {s.kind === 'intensity' ? 'points' : events.length === 1 ? 'block' : 'blocks'}{there > 0 ? `, in place of what this track has in ${whole ? 'the loop' : exact ? 'these beats' : `bars ${first} to ${lastBar}`} now. Undo brings that back` : ''}.</p>
        {warnings.map((w) => <p className="warn" key={w}>{w}</p>)}
      </div>
    </Dialog>
  )
}
