import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import { guessType, type FixtureType } from '../../../packages/model/src/fixture-type.ts'
import { headSetup, poseOf, restAim, type MotorAim, type Pose } from '../../../packages/model/src/direction.ts'
import type { Fixture, Notes, Project } from './api'
import { fixtureLabel } from './ui'

export { FIXTURE_TYPES, type FixtureType } from '../../../packages/model/src/fixture-type.ts'
export const TYPE_NAMES: Record<FixtureType, string> = { 'moving-head': 'Moving head', wash: 'Wash light', spot: 'Spot', 'led-bar': 'LED bar', strobe: 'Strobe', laser: 'Laser or effect', smoke: 'Smoke machine', other: 'Other' }
export const typeOf = (f: Fixture, notes: Notes): FixtureType => notes.fixtures[f.id]?.type ?? guessType(f)

/** `pose` is set for every fixture that can move, whatever kind of light it is. */
export interface Glow { colour?: string | undefined; level: number; pose?: Pose | undefined; smoke?: boolean }
/** The pose of a head for motor values, or facing the room when there are none. Undefined for fixtures that cannot move. */
export const headPose = ({ venue, notes }: Pick<Project, 'venue' | 'notes'>, fixture: string, aim?: MotorAim): Pose | undefined => {
  if (!venue.fixtures.find((f) => f.id === fixture)?.capabilities.position) return undefined
  const setup = headSetup(venue, notes, fixture)
  return poseOf(setup, aim ?? restAim(setup))
}

/** A small drawing of a fixture and what it is doing. A sketch for orientation, not a simulation. */
export function FixtureWidget({ type, glow, label }: { type: FixtureType; glow: Glow; label?: string }) {
  const id = useId(), lit = glow.colour ?? '#8b96a3', on = (glow.level / 100) * (glow.colour ? 1 : 0.35)
  const beam = <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={lit} stopOpacity={0.9 * on} /><stop offset="1" stopColor={lit} stopOpacity={0.04 * on} /></linearGradient>
  const body = 'var(--metal)', lens = { fill: lit, fillOpacity: 0.15 + on * 0.85 }
  /** A cone in space seen from the room, in perspective: a beam coming towards the viewer spreads out, one going away shrinks. */
  const head = ({ x, y, z, yaw, mount }: Pose) => {
    const cx = 48, cy = 28, flat = Math.hypot(x, z), ux = flat > 0.001 ? x / flat : 0, uy = flat > 0.001 ? -z / flat : 1, turn = (Math.atan2(uy, ux) * 180) / Math.PI
    const base = mount === 'hanging' ? 7 : 49, arm = 10 * Math.cos(yaw), near = 1 / (1 - 0.62 * y), far = 25 * flat * near, wide = Math.min(17, 7 * near)
    const cone = <g transform={`translate(${cx} ${cy}) rotate(${turn})`}><path d={`M${8 * flat} -4.500L${far} ${-wide}A${Math.max(0.01, wide * Math.abs(y))} ${wide} 0 0 1 ${far} ${wide}L${8 * flat} 4.500z`} fill={`url(#${id})`} /><ellipse cx={far} rx={wide * Math.abs(y)} ry={wide} fill={lit} fillOpacity={on * (y > 0 ? 0.3 : 0.12)} /></g>
    const housing = <g transform={`translate(${cx} ${cy}) rotate(${turn})`}><path d={`M${-4 * flat} 0h${8 * flat + 0.01}`} stroke="var(--panel)" strokeWidth="14.500" strokeLinecap="round" /><path d={`M${-4 * flat} 0h${8 * flat + 0.01}`} stroke={body} strokeWidth="13" strokeLinecap="round" />{y > -0.15 && <ellipse cx={8.5 * flat} rx={Math.max(1.2, 5 * Math.abs(y))} ry="5" {...lens} />}</g>
    return <>
      <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={Math.max(1, far)} y2="0"><stop offset="0" stopColor={lit} stopOpacity={0.9 * on} /><stop offset="1" stopColor={lit} stopOpacity={0.15 * on} /></linearGradient></defs>
      {y < 0 && cone}<rect x="36" y={base - 3.5} width="24" height="7" rx="2" fill={body} /><path d={`M${cx - arm} ${base}V${cy}M${cx + arm} ${base}V${cy}`} stroke={body} strokeWidth="3" strokeLinecap="round" />{housing}{y >= 0 && cone}
    </>
  }
  const draw = () => {
    if (glow.pose || type === 'moving-head') return head(glow.pose ?? { x: 0, y: 0, z: -1, yaw: 0, mount: 'hanging' })
    switch (type) {
      case 'wash': return <><path d="M34 14h28l24 40H10z" fill={`url(#${id})`} /><rect x="32" y="3" width="32" height="12" rx="5" fill={body} /><ellipse cx="48" cy="15" rx="13" ry="3" {...lens} /></>
      case 'spot': return <><path d="M44 16h8l9 38H35z" fill={`url(#${id})`} /><rect x="41" y="2" width="14" height="14" rx="3" fill={body} /><ellipse cx="48" cy="16" rx="5" ry="2" {...lens} /></>
      case 'led-bar': return <><path d="M14 20h68l8 34H6z" fill={`url(#${id})`} /><rect x="10" y="7" width="76" height="14" rx="4" fill={body} />{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect key={i} x={14 + i * 8.7} y="10" width="7" height="8" rx="1.500" {...lens} />)}</>
      case 'strobe': return <><rect x="22" y="8" width="52" height="32" rx="4" fill={body} />{[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={26 + (i % 3) * 15} y={12 + Math.floor(i / 3) * 13} width="13" height="11" rx="1.500" {...lens} />)}</>
      case 'laser': return <>{[-3, -2, -1, 0, 1, 2, 3].map((i) => <path key={i} d={`M48 15L${48 + i * 13} 54`} stroke={lit} strokeOpacity={0.1 + on * 0.8} strokeWidth="1.300" />)}<rect x="35" y="3" width="26" height="13" rx="3" fill={body} /><circle cx="48" cy="14" r="2.500" {...lens} /></>
      case 'smoke': return <>{glow.smoke && <g className="puff" fill={on && glow.colour ? lit : '#cfd6dd'} fillOpacity="0.45"><circle cx="66" cy="24" r="8" /><circle cx="76" cy="17" r="10" /><circle cx="86" cy="24" r="8" /></g>}{glow.colour && <path d="M56 32l34-20v34z" fill={lit} fillOpacity={on * 0.45} />}<rect x="16" y="22" width="34" height="22" rx="4" fill={body} /><path d="M50 28h7v9h-7z" fill={body} /><circle cx="25" cy="33" r="3" {...lens} /></>
      default: return <circle cx="48" cy="28" r="14" {...lens} stroke={body} strokeWidth="4" />
    }
  }
  return <svg className="widget" viewBox="0 0 96 56" role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label} data-mount={glow.pose?.mount}>{!glow.pose && type !== 'moving-head' && <defs>{beam}</defs>}{draw()}</svg>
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
export function Lamp({ fixture, notes, glow, text, group, className = '', style, ...rest }: { fixture: Fixture; notes: Notes; glow: Glow; text: string; group?: ReactNode } & HTMLAttributes<HTMLElement>) {
  return <figure className={`lamp ${className}`} style={{ '--lit': glow.colour ?? 'transparent', '--level': glow.colour ? glow.level / 100 : 0, ...style } as CSSProperties} {...rest}><FixtureWidget type={typeOf(fixture, notes)} glow={glow} /><figcaption><b>{fixtureLabel(fixture, notes)}</b><small>{text}</small>{group}</figcaption><i className="meter" aria-hidden /></figure>
}
