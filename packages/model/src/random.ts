import { said, type Extra } from './extra.ts'

/**
 * Random colours, levels and strobes for a stretch of a loop. The same seed gives the same result, so changing one setting does not throw
 * the rest over. All times are in beats.
 */
export interface Stretch { from: number; to: number; /** How long a step may be. With several, every step takes one of them at random. */ sizes: number[] }
export interface Tint { colour: string; extra?: Extra | undefined }
export type Blend = 'solid' | 'joined' | 'separate' | 'mixed'
export type Curve = 'steps' | 'ramps' | 'pulses'

type Random = () => number
/** Mulberry32: small, and even enough for lights. */
export function randomFrom(seed: number): Random {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
}
const pick = <T>(list: readonly T[], random: Random) => list[Math.floor(random() * list.length)]!

/** Cuts the stretch into steps. A step starts on a multiple of its own length, so a mix of lengths still falls on the bars and beats. */
export function stepsOf({ from, to, sizes }: Stretch, random: Random): { from: number; to: number }[] {
  const all = [...new Set(sizes)].filter((s) => s > 0).sort((a, b) => a - b), out: { from: number; to: number }[] = []
  if (!all.length) return out
  for (let at = from; at < to - 1e-6;) {
    const fits = all.filter((s) => at + s <= to + 1e-6 && Math.abs((at - from) / s - Math.round((at - from) / s)) < 1e-6)
    const end = Math.min(to, at + (fits.length ? pick(fits, random) : all[0]!))
    out.push({ from: at, to: end }); at = end
  }
  return out
}

const same = (a: Tint, b: Tint) => said(a.colour, a.extra) === said(b.colour, b.extra)
/** One colour after the other: as listed, or shuffled so that each has its turn before any comes back, and never the same twice in a row. */
function dealer(colours: Tint[], shuffle: boolean, random: Random): () => Tint {
  let hand: Tint[] = [], last: Tint | undefined
  return () => {
    if (!hand.length) {
      hand = [...colours]
      if (shuffle) for (let i = hand.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [hand[i], hand[j]] = [hand[j]!, hand[i]!] }
      if (shuffle && last && hand.length > 1 && same(hand[0]!, last)) hand.push(hand.shift()!)
    }
    return (last = hand.shift()!)
  }
}
const fade = (at: { from: number; to: number }, a: Tint, b: Tint) => ({ ...at, start: a.colour, end: b.colour, ...(a.extra ? { startExtra: a.extra } : {}), ...(b.extra ? { endExtra: b.extra } : {}) })
export type ColourBlock = ReturnType<typeof fade>

/** `close` makes the last fade end on the first colour, for a stretch that is the whole loop. */
export function randomColours(o: Stretch & { colours: Tint[]; shuffle: boolean; blend: Blend; close?: boolean }, seed: number): ColourBlock[] {
  const random = randomFrom(seed), steps = stepsOf(o, random), next = dealer(o.colours, o.shuffle, random)
  if (!o.colours.length || !steps.length) return []
  if (o.blend === 'solid') return steps.map((s) => { const c = next(); return fade(s, c, c) })
  if (o.blend === 'separate') return steps.map((s) => fade(s, next(), next()))
  const first = next(), out: ColourBlock[] = []
  let now = first
  steps.forEach((s, i) => {
    if (o.blend === 'mixed' && random() < 0.5) { out.push(fade(s, now, now)); now = next(); return }
    let to = next()
    if (o.close && i === steps.length - 1) to = first
    // The last fade goes back to the first colour, so the one before it should not be there already.
    else if (o.close && o.shuffle && i === steps.length - 2 && same(to, first)) to = o.colours.find((c) => !same(c, first) && !same(c, now)) ?? to
    out.push(fade(s, now, to)); now = to
  })
  return out
}

/** A level in steps of 5, clearly different from the one before. */
function leveller(min: number, max: number, random: Random): () => number {
  const [lo, hi] = [Math.min(min, max), Math.max(min, max)], all = [...new Set([lo, ...Array.from({ length: 21 }, (_, i) => i * 5).filter((v) => v > lo && v < hi), hi])]
  let last: number | undefined
  return () => { const far = all.filter((v) => last === undefined || Math.abs(v - last) >= (hi - lo) / 4); return (last = pick(far.length ? far : all, random)) }
}

/** Two points on one beat are a jump. `close` makes ramps end on the first level. */
export function randomLevels(o: Stretch & { min: number; max: number; curve: Curve; close?: boolean }, seed: number): { beat: number; percent: number }[] {
  const random = randomFrom(seed), steps = stepsOf(o, random), [lo, hi] = [Math.min(o.min, o.max), Math.max(o.min, o.max)]
  if (!steps.length) return []
  const level = leveller(o.curve === 'pulses' ? Math.round((lo + hi) / 2) : lo, hi, random)
  if (o.curve === 'ramps') { const points = steps.map((s) => ({ beat: s.from, percent: level() })); return [...points, { beat: o.to, percent: o.close ? points[0]!.percent : level() }] }
  return steps.flatMap((s) => { const v = level(); return [{ beat: s.from, percent: v }, { beat: s.to, percent: o.curve === 'pulses' ? lo : v }] })
}

/** A strobe at the start of some of the steps, at least one. `share` is how many of them, in percent; `burst` how long each lasts at most. */
export function randomStrobes(o: Stretch & { min: number; max: number; share: number; burst: number; ramp: boolean }, seed: number): { from: number; to: number; start: number; end: number }[] {
  const random = randomFrom(seed), steps = stepsOf(o, random), speed = leveller(o.min, o.max, random)
  const lots = steps.map((s) => ({ s, luck: random() })), least = Math.min(...lots.map((x) => x.luck))
  return lots.filter((x) => x.luck < o.share / 100 || x.luck === least).map(({ s }) => { const start = speed(); return { from: s.from, to: Math.min(s.to, s.from + o.burst), start, end: o.ramp ? speed() : start } })
}
