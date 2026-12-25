import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import { bodyOf, GOBOS, typeFor, type FullBody } from '../../../packages/model/src/body.ts'
import type { FixtureType } from '../../../packages/model/src/fixture-type.ts'
import { mix } from '../../../packages/model/src/playback.ts'
import { effectsOf, lampColour, programColour, type Effects, type Signal } from '../../../packages/model/src/simulate.ts'
import { headSetup, poseOf, restAim, type MotorAim, type Pose } from '../../../packages/model/src/direction.ts'
import type { Fixture, AiContext, Project } from './api'
import { disc, GOBO_PATHS } from './live/gobos'
import { fixtureLabel } from './ui'

const PLAIN: FullBody = { shape: 'box', width: 25, height: 25, depth: 20, housing: 'grey', columns: 1, rows: 1, whiteRows: 0, beamAngle: 25, wideAngle: 60, edge: 'soft', beams: 9, fan: 120, facets: 8, watts: 100 }
export { FIXTURE_TYPES, type FixtureType } from '../../../packages/model/src/fixture-type.ts'
export const TYPE_NAMES: Record<FixtureType, string> = { 'moving-head': 'Moving head', wash: 'Wash light or par', spot: 'Spot', 'led-bar': 'LED bar', panel: 'LED panel', strobe: 'Strobe', blinder: 'Blinder', derby: 'Derby or multi-beam effect', laser: 'Laser', smoke: 'Smoke machine', other: 'Other' }
export const typeOf: (f: Fixture, context: AiContext) => FixtureType = typeFor

/** `pose` is set for every fixture that can move, whatever kind of light it is. `at` counts seconds, for what turns or runs by itself. */
export interface Glow { colour?: string | undefined; level: number; pose?: Pose | undefined; strobe?: number; fx?: Effects | undefined; at?: number }
/** The pose of a head for motor values, or facing the room when there are none. Undefined for fixtures that cannot move. */
export const headPose = ({ venue, context }: Pick<Project, 'venue' | 'context'>, fixture: string, aim?: MotorAim): Pose | undefined => {
  if (!venue.fixtures.find((f) => f.id === fixture)?.capabilities.position) return undefined
  const setup = headSetup(venue, context, fixture)
  return poseOf(setup, aim ?? restAim(setup))
}
/** What a fixture shows for the signal it gets. */
export function glowOf(project: Pick<Project, 'venue' | 'context'>, f: Fixture, s: Signal, at = 0): Glow {
  return { colour: s.colour ?? (s.level > 0 ? lampColour(f) : undefined), level: s.level, strobe: s.strobe, pose: headPose(project, f.id, s.aim), fx: effectsOf(f, project.context, s.values), at }
}
/** Whether any of it moves while the signal stays the same. */
export const isAlive = (e: Effects) => !!(e.goboCycle || e.goboSpin || e.prism?.spin || e.motor?.spin || e.laser?.spin || (e.program && e.program.kind !== 'solid'))
/** The effects in a few words. */
export function effectWords(e: Effects): string[] {
  return [e.smoke > 0 && 'smoke', e.white > 0 && `white ${Math.round(e.white * 100)}%`, e.flash > 0 && 'flash LEDs', e.laser && 'laser', e.goboCycle ? 'gobos changing' : e.gobo !== 'open' && `gobo ${e.gobo}`, e.prism && (e.prism.spin ? 'prism turning' : 'prism'), e.program && (e.program.name ?? `program ${e.program.kind}`), e.motor?.spin && 'motor'].filter((x): x is string => !!x)
}

/** Towards white in the middle of a bright lens, as the eye sees it. */
const hot = (colour: string, by: number) => mix(colour, '#FFFFFF', by)
/** A drawing of a fixture and what it is doing: its shape, LEDs, beams, gobo, prism, programs and smoke. A strobe is marked, never flashed. */
export function FixtureWidget({ type, glow, body: given, label }: { type: FixtureType; glow: Glow; body?: FullBody | undefined; label?: string }) {
  const id = useId(), body = given ?? PLAIN, fx = glow.fx, at = glow.at ?? 0, level = glow.level / 100, dark = !glow.colour, lit = glow.colour ?? '#8B96A3', on = level * (dark ? 0.35 : 1)
  const shell = `url(#${id}s)`, HOUSING = { black: ['#4a525d', '#20252c'], grey: ['#7b8591', '#454c56'], silver: ['#c3cad2', '#767f8a'], white: ['#f2f4f6', '#a9b0b8'] }[body.housing]
  const lens = (r: { cx: number; cy: number; rx: number; ry: number }) => <><ellipse {...r} fill="#07090c" /><ellipse {...r} fill={lit} fillOpacity={0.12 + on * 0.88} /><ellipse {...r} rx={r.rx * 0.5} ry={r.ry * 0.5} fill={hot(lit, 0.75)} fillOpacity={on * 0.9} /></>
  const gobo = fx?.goboCycle ? GOBOS[1 + (Math.floor(at * (0.4 + Math.abs(fx.goboCycle) * 3)) % 7)]! : fx?.gobo ?? 'open', goboTurn = fx ? (at * fx.goboSpin * 360 + fx.goboTurn * 360) % 360 : 0, prismTurn = fx?.prism ? at * fx.prism.spin * 360 : 0
  /** Where the light lands, with the gobo in it. */
  const image = (x: number, y: number, rx: number, ry: number, strength: number) => <g transform={`translate(${x} ${y}) scale(${Math.max(0.4, rx) / 50} ${Math.max(0.4, ry) / 50}) rotate(${goboTurn}) translate(-50 -50)`}><path d={GOBO_PATHS[gobo]} fillRule="evenodd" fill={hot(lit, 0.25)} fillOpacity={strength} /></g>

  /** A cone in space seen from the room, in perspective: a beam coming towards the viewer spreads out, one going away shrinks. */
  const head = ({ x, y, z, yaw, mount }: Pose) => {
    const cx = 48, cy = 28, flat = Math.hypot(x, z), ux = flat > 0.001 ? x / flat : 0, uy = flat > 0.001 ? -z / flat : 1, turn = (Math.atan2(uy, ux) * 180) / Math.PI, zoomed = fx?.zoom === undefined ? body.beamAngle : body.beamAngle + (body.wideAngle - body.beamAngle) * fx.zoom
    const base = mount === 'hanging' ? 6 : 50, arm = 10.5 * Math.cos(yaw), near = 1 / (1 - 0.62 * y), far = 27 * flat * near, wide = Math.min(20, (3.5 + Math.min(60, zoomed) * 0.24) * near), split = fx?.prism ? 3 : 1
    const cone = <g transform={`translate(${cx} ${cy}) rotate(${turn})`}>{Array.from({ length: split }, (_, i) => {
      const a = split > 1 ? ((prismTurn + i * 120) * Math.PI) / 180 : 0, off = split > 1 ? wide * 0.85 : 0, w = split > 1 ? wide * 0.55 : wide, dy = Math.sin(a) * off, dx = Math.cos(a) * off * Math.abs(y)
      return <g key={i}><path d={`M${8 * flat} -4.500L${far + dx} ${dy - w}A${Math.max(0.01, w * Math.abs(y))} ${w} 0 0 1 ${far + dx} ${dy + w}L${8 * flat} 4.500z`} fill={`url(#${id})`} fillOpacity={split > 1 ? 0.75 : 1} /><ellipse cx={far + dx} cy={dy} rx={w * Math.abs(y)} ry={w} fill={lit} fillOpacity={on * (y > 0 ? 0.18 : 0.08)} />{on > 0 && image(far + dx, dy, w * Math.max(Math.abs(y), gobo === 'open' ? 0 : 0.35) * 0.9, w * 0.9, on * (y > 0 ? 0.75 : 0.3))}</g>
    })}</g>
    const housing = <g transform={`translate(${cx} ${cy}) rotate(${turn})`}><path d={`M${-5 * flat} 0h${9 * flat + 0.01}`} stroke="#07090c" strokeWidth="15.500" strokeLinecap="round" /><path d={`M${-5 * flat} 0h${9 * flat + 0.01}`} stroke={HOUSING[0]} strokeWidth="13.500" strokeLinecap="round" /><path d={`M${-5 * flat} -3.500h${8 * flat}`} stroke="#fff" strokeOpacity=".14" strokeWidth="2" strokeLinecap="round" />{y > -0.15 && lens({ cx: 8.5 * flat, cy: 0, rx: Math.max(1.4, 5.6 * Math.abs(y)), ry: 5.6 })}</g>
    return <>
      <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={Math.max(1, far)} y2="0"><stop offset="0" stopColor={hot(lit, 0.35)} stopOpacity={0.95 * on} /><stop offset=".25" stopColor={lit} stopOpacity={0.6 * on} /><stop offset="1" stopColor={lit} stopOpacity={0.08 * on} /></linearGradient></defs>
      {y < 0 && cone}<rect x="35" y={base - 4} width="26" height="8" rx="2.500" fill={shell} /><rect x="38" y={base - 1} width="7" height="2" rx="1" fill="#0a0b0f" fillOpacity=".7" /><circle cx="57" cy={base} r="1" fill={level > 0 ? '#7ddc9a' : '#59636e'} />
      <path d={`M${cx - arm} ${base}V${cy}M${cx + arm} ${base}V${cy}`} stroke={HOUSING[1]} strokeWidth="4.500" strokeLinecap="round" /><path d={`M${cx - arm} ${base}V${cy}M${cx + arm} ${base}V${cy}`} stroke={HOUSING[0]} strokeWidth="2" strokeLinecap="round" />{housing}{y >= 0 && cone}
    </>
  }
  /** The front of a light made of LEDs, as you see it from the floor. */
  const front = () => {
    const cols = Math.min(16, body.columns), rows = Math.min(10, body.rows), fit = Math.min(74 / body.width, 40 / body.height), w = Math.max(14, body.width * fit), h = Math.max(7, body.height * fit), round = body.shape === 'round', x = 48 - w / 2, y = 28 - h / 2, white = fx?.white ?? 0
    const cw = (w - 4) / cols, ch = (h - 4) / rows, run = fx?.program, strips = run ? Math.max(4, cols) : 1, middle = Math.min(body.whiteRows, rows) * ch, single = cols * rows === 1
    const halo = Math.max(on, white * 0.9, fx?.flash ? 0.6 : 0), tint = white > on && white > 0.2 ? '#FFFFFF' : run ? programColour(run, 0.5, at).colour : lit, dots = Math.min(cw, ch)
    return <>
      <defs>
        <radialGradient id={id}><stop offset=".25" stopColor={tint} stopOpacity={0.62 * halo} /><stop offset="1" stopColor={tint} stopOpacity="0" /></radialGradient>
        <pattern id={`${id}g`} patternUnits="userSpaceOnUse" x={x + 2} y={y + 2} width={cw} height={ch}><path d={`M0 0h${cw}v${ch}h${-cw}z${round || type === 'blinder' ? disc(cw / 2, ch / 2, dots * 0.42) : `M${cw * 0.1} ${ch * 0.1}v${ch * 0.8}h${cw * 0.8}v${-ch * 0.8}z`}`} fillRule="evenodd" fill="#0b0d11" /></pattern>
        <clipPath id={`${id}c`}>{round ? <circle cx="48" cy="28" r={h / 2 - 2} /> : <rect x={x + 2} y={y + 2} width={w - 4} height={h - 4} rx="1.500" />}</clipPath>
      </defs>
      <ellipse cx="48" cy="28" rx="48" ry="28" fill={`url(#${id})`} />
      {round ? <circle cx="48" cy="28" r={h / 2} fill={shell} /> : <rect x={x} y={y} width={w} height={h} rx="3" fill={shell} />}
      <g clipPath={`url(#${id}c)`}>
        <rect x={x} y={y} width={w} height={h} fill="#0b0d11" />
        {single ? <>{lens({ cx: 48, cy: 28, rx: (round ? h : w) / 2 - 3, ry: h / 2 - 3 })}{on > 0 && gobo !== 'open' && image(48, 28, h / 2 - 3, h / 2 - 3, on)}</> : <>
          {Array.from({ length: strips }, (_, i) => { const c = run ? programColour(run, i / strips, at) : { colour: lit, level: 1 }, power = on * c.level; return <rect key={i} x={x + 2 + ((w - 4) / strips) * i} y={y} width={(w - 4) / strips + 0.05} height={h} fill={hot(c.colour, power * 0.22)} fillOpacity={0.1 + power * 0.9} /> })}
          {middle > 0 && <rect x={x} y={28 - middle / 2} width={w} height={middle} fill={mix('#1A1D22', '#FFFFFF', white)} />}
          <rect x={x} y={y} width={w} height={h} fill={`url(#${id}g)`} /></>}
      </g>
    </>
  }
  /** Beams that leave one small housing in many directions, turned by its motor. */
  const fan = (n: number, colour: (i: number) => string, power: number, spin: number, width: number) => Array.from({ length: n }, (_, i) => {
    const a = ((i + 0.5) / n - 0.5) * Math.min(2.5, (body.fan / 180) * Math.PI) + Math.sin(spin * Math.PI * 2 + i * 0.4) * 0.16, long = 42 + 6 * Math.cos(i * 2.4 + spin * 6)
    return <path key={i} d={`M48 14L${48 + Math.sin(a) * long} ${14 + Math.cos(a) * long}`} stroke={colour(i)} strokeOpacity={0.05 + power * 0.8} strokeWidth={width} strokeLinecap="round" />
  })
  const effect = () => {
    const spin = (m?: { spin: number; at?: number }) => (m ? at * m.spin + (m.at ?? 0) : 0), run = fx?.program, laser = fx?.laser, own = type === 'laser' && !laser, name = `${id}f`
    return <>
      <defs><radialGradient id={name} gradientUnits="userSpaceOnUse" cx="48" cy="14" r="44"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity=".12" /></radialGradient><mask id={`${id}m`}><rect width="96" height="56" fill={`url(#${name})`} /></mask></defs>
      <g mask={`url(#${id}m)`}>{fan(Math.min(11, body.beams), (i) => (run ? programColour(run, i / body.beams, at).colour : lit), on, spin(fx?.motor), own ? 0.9 : 3.2)}{laser && fan(13, (i) => laser.colours[i % laser.colours.length] ?? lit, 1, spin(laser), 0.8)}</g>
      <rect x="33" y="3" width="30" height="15" rx="4" fill={shell} />{lens({ cx: 48, cy: 13, rx: own ? 3 : 8, ry: own ? 2.5 : 3.6 })}
      {[37, 59].map((x) => <circle key={x} cx={x} cy="10" r="2.300" fill={fx?.flash ? '#fff' : '#0b0d11'} />)}
    </>
  }
  const machine = () => {
    const out = fx?.smoke ?? 0, puff = 0.5 + out * 0.5
    return <>
      {out > 0 && <g className="puff" fill={on && !dark ? mix(lit, '#FFFFFF', 0.4) : '#cfd6dd'} fillOpacity={0.25 + out * 0.35}><circle cx="63" cy="27" r={5 * puff} /><circle cx="70" cy="22" r={8 * puff} /><circle cx="80" cy="18" r={10.5 * puff} /><circle cx="86" cy="28" r={8 * puff} /></g>}
      {!dark && on > 0 && <><defs><linearGradient id={id}><stop offset="0" stopColor={lit} stopOpacity={on * 0.8} /><stop offset="1" stopColor={lit} stopOpacity="0" /></linearGradient></defs><path d="M57 30L96 8v46z" fill={`url(#${id})`} /></>}
      <rect x="14" y="20" width="36" height="25" rx="4" fill={shell} /><path d="M19 17h26M24 17v3M40 17v3" stroke={HOUSING[1]} strokeWidth="2.500" strokeLinecap="round" /><path d="M50 27h7v11h-7z" fill={HOUSING[1]} />
      {[25, 31, 37].map((y) => <circle key={y} cx="46" cy={y + 1.5} r="1.800" fill={lit} fillOpacity={dark ? 0.12 : 0.15 + on * 0.85} />)}<path d="M20 27h12M20 31h12M20 35h12" stroke="#0a0b0f" strokeOpacity=".5" strokeWidth="1.500" />
    </>
  }
  const draw = () => (glow.pose || type === 'moving-head' ? head(glow.pose ?? { x: 0, y: 0, z: -1, yaw: 0, mount: 'hanging' }) : type === 'derby' || type === 'laser' ? effect() : type === 'smoke' ? machine() : front())
  return <svg className="widget" viewBox="0 0 96 56" role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label} data-mount={glow.pose?.mount}>
    <defs><linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={HOUSING[0]} /><stop offset="1" stopColor={HOUSING[1]} /></linearGradient></defs>{draw()}
    {!!(glow.strobe && level > 0) && <g className="strobing" stroke="#fff" strokeWidth="1.800" strokeLinecap="round">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} d="M0 -4V-6.500" transform={`translate(87 9) rotate(${a})`} />)}<circle cx="87" cy="9" r="1.800" fill="#fff" stroke="none" /></g>}
  </svg>
}

/** The same head from above; the room is at the bottom. */
export function TopView({ pose, colour }: { pose: Pose; colour: string }) {
  const x = 28 + pose.x * 23, y = 28 + pose.y * 23
  return <svg className="top-view" viewBox="0 0 56 56" aria-hidden><circle cx="28" cy="28" r="26" fill="none" stroke="var(--strong)" strokeDasharray="2 3" /><path d={`M28 28L${x} ${y}`} stroke={colour} strokeWidth="4" strokeLinecap="round" strokeOpacity=".75" /><circle cx={x} cy={y} r="4" fill={colour} /><circle cx="28" cy="28" r="6" fill="var(--metal)" /></svg>
}

/** How big the cards of a strip can be: the biggest that need no more than these rows. The width and the number of lights decide, never what the lights do, so nothing jumps during playback. */
const SIZES = [['', 104, 1], ['small', 84, 2], ['tiny', 66, Infinity]] as const
export function useLampSize<T extends HTMLElement>(lights: number, groups = 0) {
  const ref = useRef<T>(null), [width, setWidth] = useState(1200)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth), ro = new ResizeObserver(measure)
    measure(); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [size, card] = SIZES.find(([, w, rows]) => Math.ceil((lights * (w + 4) + groups * 14) / width) <= rows)!
  return { ref, size, card }
}

/**
 * The same for a strip with a fixed height, where groups make it hard to say beforehand what fits: tries the sizes from big to small, before
 * anything is painted. Only another width, window or set of lights makes it try again, so nothing jumps while a loop plays.
 */
const FITTING = [...SIZES.map(([size, card]) => [size, card] as const), ['mini', 36]] as const
export function useFittingSize<T extends HTMLElement>(lights: string) {
  const ref = useRef<T>(null), [box, setBox] = useState(''), [found, setFound] = useState({ of: '', i: 0 }), of = `${lights} ${box}`, i = found.of === of ? found.i : 0
  useLayoutEffect(() => {
    const el = ref.current!, measure = () => setBox(`${el.offsetWidth} ${innerHeight}`), ro = new ResizeObserver(measure)
    measure(); ro.observe(el); addEventListener('resize', measure)
    return () => { ro.disconnect(); removeEventListener('resize', measure) }
  }, [])
  useLayoutEffect(() => { const el = ref.current!; if (box && i < FITTING.length - 1 && el.scrollHeight > el.clientHeight + 1) setFound({ of, i: i + 1 }) }, [of, i, box])
  const [size, card] = FITTING[i]!
  return { ref, size, card }
}

/** The card a fixture is shown as, in the loop editor and on the Venue page. */
export function Lamp({ fixture, context, glow, text, group, className = '', style, ...rest }: { fixture: Fixture; context: AiContext; glow: Glow; text: string; group?: ReactNode } & HTMLAttributes<HTMLElement>) {
  return <figure className={`lamp ${className}`} style={{ '--lit': glow.colour ?? 'transparent', '--level': glow.colour ? glow.level / 100 : 0, ...style } as CSSProperties} {...rest}><FixtureWidget type={typeOf(fixture, context)} body={bodyOf(fixture, context)} glow={glow} /><figcaption><b>{fixtureLabel(fixture, context)}</b><small>{text}</small>{group}</figcaption><i className="meter" aria-hidden /></figure>
}
