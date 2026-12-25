import { z } from 'zod'
import { guessType, modelKey, type FixtureType } from './fixture-type.ts'
import type { Fixture, AiContext } from './schema.ts'

/**
 * What a light is built like, and what the values of its other channels do. SoundSwitch knows neither, so both come from the AI Context of the
 * model, with a usual light of its kind until then. They decide the pictures and the 3D view and tell agents what values do; no light gets them.
 */
export const HOUSINGS = ['black', 'grey', 'silver', 'white'] as const
export const GOBOS = ['open', 'dots', 'star', 'cross', 'flower', 'swirl', 'rings', 'triangle', 'bars', 'breakup', 'window', 'burst'] as const
export type Gobo = (typeof GOBOS)[number]
export const USES = ['none', 'gobo', 'gobo-turn', 'prism', 'zoom', 'white', 'white-strobe', 'flash', 'smoke', 'motor', 'laser', 'laser-turn', 'laser-strobe', 'program', 'program-speed'] as const
export type Use = (typeof USES)[number]
export const PROGRAMS = ['solid', 'fade', 'jump', 'pulse', 'chase', 'rainbow'] as const
export type Program = (typeof PROGRAMS)[number]

const size = z.number().min(2).max(600).optional(), dmx = z.int().min(0).max(255), hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'use #RRGGBB').transform((s) => s.toUpperCase())
export const Body = z.strictObject({
  shape: z.enum(['round', 'box']).optional().describe('The housing: round like a par can, or a box'),
  width: size.describe('Centimetres'), height: size.describe('Centimetres'), depth: size.describe('Centimetres'),
  housing: z.enum(HOUSINGS).optional(),
  columns: z.int().min(1).max(32).optional().describe('LEDs or LED zones side by side on the front; 1 with 1 row is a single lens'), rows: z.int().min(1).max(16).optional().describe('The same from top to bottom'),
  whiteRows: z.int().min(0).max(8).optional().describe('How many rows in the middle are the separate white LEDs that a "white" channel drives'),
  beamAngle: z.number().min(0.1).max(170).optional().describe('Degrees across the whole beam, from the data sheet'), wideAngle: z.number().min(0.1).max(170).optional().describe('The same at the widest zoom, for a light with a zoom channel'),
  edge: z.enum(['sharp', 'soft']).optional().describe('How the edge of the light on a wall looks'),
  beams: z.int().min(1).max(24).optional().describe('How many separate beams leave it, such as those of a derby'), fan: z.number().min(0).max(180).optional().describe('Degrees over which those beams are spread'),
  facets: z.int().min(2).max(18).optional().describe('In how many beams its prism splits the light'),
  watts: z.number().min(1).max(3000).optional().describe('Power of the light source; how bright it is next to the others'),
}).describe('What the light is built like. Only for the pictures and the 3D view')
export type Body = z.infer<typeof Body>

const ramp = (min: number, max: number) => z.strictObject({ start: z.number().min(min).max(max), end: z.number().min(min).max(max) }).optional()
export const ChannelRange = z.strictObject({
  from: dmx, to: dmx, name: z.string().trim().max(80).optional().describe('What the manual calls it'),
  off: z.literal(true).optional().describe('It does nothing here'),
  level: ramp(0, 100).describe('Percent at the first and the last value: of light, smoke, speed or zoom, or the angle a motor stands at'),
  spin: ramp(-100, 100).describe('Percent of the fastest turning at the first and the last value; negative turns the other way'),
  picture: z.enum(GOBOS).optional().describe('The gobo that looks most like it'),
  colours: z.array(hex).max(7).optional().describe('Colours of a program or a laser'), program: z.enum(PROGRAMS).optional().describe('What a built-in program does with them'),
})
export type ChannelRange = z.infer<typeof ChannelRange>
export const ChannelUse = z.strictObject({ does: z.enum(USES), ranges: z.array(ChannelRange).max(64).optional().describe('What the values do, as in the DMX map. Without it, a usual light of this kind is assumed') })
export type ChannelUse = z.infer<typeof ChannelUse>

/** Everything filled in. */
export type FullBody = { [K in keyof Body]-?: NonNullable<Body[K]> }
const BASE: FullBody = { shape: 'box', width: 25, height: 25, depth: 20, housing: 'black', columns: 1, rows: 1, whiteRows: 0, beamAngle: 25, wideAngle: 0, edge: 'soft', beams: 1, fan: 0, facets: 8, watts: 100 }
const USUAL: Record<FixtureType, Partial<FullBody>> = {
  'moving-head': { width: 28, height: 46, depth: 22, beamAngle: 14, edge: 'sharp', watts: 120 },
  wash: { shape: 'round', width: 24, height: 24, depth: 22, columns: 5, rows: 5, beamAngle: 35 },
  spot: { shape: 'round', width: 16, height: 16, depth: 34, beamAngle: 18, edge: 'sharp' },
  'led-bar': { width: 100, height: 9, depth: 10, columns: 12, beamAngle: 45 },
  panel: { width: 46, height: 28, depth: 12, columns: 12, rows: 8, beamAngle: 105, watts: 300 },
  strobe: { width: 46, height: 26, depth: 14, columns: 8, rows: 4, beamAngle: 110, watts: 400 },
  blinder: { width: 44, height: 22, depth: 14, columns: 2, beamAngle: 65, watts: 200 },
  derby: { width: 32, height: 24, depth: 26, beams: 9, fan: 130, beamAngle: 6, edge: 'sharp', watts: 60 },
  laser: { width: 22, height: 13, depth: 20, beams: 12, fan: 70, beamAngle: 0.5, edge: 'sharp', watts: 5 },
  smoke: { width: 26, height: 22, depth: 38, columns: 3, rows: 2, beamAngle: 40, watts: 30 },
  other: {},
}
export const typeFor = (f: Fixture, context: Pick<AiContext, 'fixtures'>): FixtureType => context.fixtures[f.id]?.type ?? guessType(f)
export function usualBody(f: Fixture, type: FixtureType): FullBody {
  const watts = /(\d{2,4})\s*w\b/i.exec(`${f.profile} ${f.name}`)?.[1], white = channelUses(f, undefined).some((x) => x.use.does === 'white')
  return { ...BASE, ...USUAL[type], ...(watts ? { watts: Math.min(3000, Number(watts)) } : {}), ...(white && (USUAL[type].rows ?? 1) > 3 ? { whiteRows: 2 } : {}) }
}
export function bodyOf(f: Fixture, context: Pick<AiContext, 'fixtures' | 'models'>): FullBody {
  const usual = usualBody(f, typeFor(f, context)), body = { ...usual, ...context.models[modelKey(f)]?.body }
  return { ...body, whiteRows: Math.min(body.whiteRows, body.rows), wideAngle: body.wideAngle || Math.min(170, body.beamAngle * 3) }
}

/** What a channel probably does, by its name. */
export function guessUse(name: string): Use {
  const n = name.toLowerCase(), is = (r: RegExp) => r.test(n)
  if (is(/reset|motor speed|pan|tilt|function|focus|iris|frost|dimmer curve/)) return 'none'
  if (is(/gobo/)) return is(/rot|turn|spin|index/) ? 'gobo-turn' : 'gobo'
  if (is(/prism/)) return 'prism'
  if (is(/zoom/)) return 'zoom'
  if (is(/smoke|shoot|fog|haze/)) return 'smoke'
  if (is(/laser/)) return is(/strobe/) ? 'laser-strobe' : is(/rot|turn|motor|speed/) ? 'laser-turn' : 'laser'
  if (is(/white/)) return is(/strobe/) ? 'white-strobe' : is(/mode|speed|program/) ? 'none' : 'white'
  if (is(/strobe|smd|flash/)) return 'flash'
  if (is(/speed/)) return 'program-speed'
  if (is(/motor|rotat/)) return 'motor'
  return is(/mode|program|macro|auto|effect|pattern/) ? 'program' : 'none'
}
const over = (from: number, to: number, start: number, end: number, by: 'level' | 'spin' = 'level'): ChannelRange => ({ from, to, [by]: { start, end } }), off = (to: number, from = 0): ChannelRange => ({ from, to, off: true })
const TURNING = [over(1, 127, 0, 100), over(128, 255, 5, 100, 'spin')]
const RED = '#FF0000', GREEN = '#00FF00'
/** How most lights divide the values of a channel. */
export const USUAL_RANGES: Record<Use, ChannelRange[]> = {
  none: [], gobo: [{ from: 0, to: 15, picture: 'open' }, ...GOBOS.slice(1, 8).map((picture, i) => ({ from: 16 + i * 16, to: 31 + i * 16, picture })), { ...over(128, 255, 5, 100, 'spin'), name: 'Changes by itself' }],
  'gobo-turn': [off(0), ...TURNING], prism: [off(7), { from: 8, to: 127, name: 'In, still' }, { ...over(128, 255, 5, 100, 'spin'), name: 'In, turning' }], zoom: [over(0, 255, 0, 100)],
  white: [over(0, 255, 0, 100)], smoke: [over(0, 255, 0, 100)], 'white-strobe': [off(5), over(6, 255, 5, 100)], 'laser-strobe': [off(9), over(10, 255, 5, 100)], flash: [off(9), over(10, 255, 20, 100)],
  motor: [off(0), ...TURNING], laser: [off(9), { from: 10, to: 49, colours: [RED] }, { from: 50, to: 89, colours: [GREEN] }, { from: 90, to: 255, colours: [RED, GREEN] }],
  'laser-turn': [off(4), over(5, 127, -5, -100, 'spin'), off(133, 128), over(134, 255, 100, 5, 'spin')],
  program: [off(9), { from: 10, to: 255, program: 'rainbow' }], 'program-speed': [over(0, 255, 0, 100)],
}
/** The other channels of a light with what each does, as the user said or by its name. */
export function channelUses(f: Fixture, context: Pick<AiContext, 'models'> | undefined): { name: string; channel: number; use: ChannelUse; guessed: boolean }[] {
  const said = context?.models[modelKey(f)]?.channels
  return f.attributes.map((a) => ({ ...a, use: said?.[a.name] ?? { does: guessUse(a.name) }, guessed: !said?.[a.name] }))
}
export interface Reading { range: ChannelRange | undefined; off: boolean; level: number; spin: number }
/** What a channel does at a value. `level` and `spin` run evenly over a range; a range without a level is fully on. */
export function readChannel(use: ChannelUse, value: number): Reading {
  const range = (use.ranges?.length ? use.ranges : USUAL_RANGES[use.does]).find((r) => r.from <= value && r.to >= value)
  if (!range || range.off) return { range, off: true, level: 0, spin: 0 }
  const t = range.to > range.from ? (value - range.from) / (range.to - range.from) : 0, at = (p: { start: number; end: number } | undefined, none: number) => (p ? p.start + (p.end - p.start) * t : none) / 100
  return { range, off: false, level: at(range.level, 100), spin: at(range.spin, 0) }
}
/** One range in words, for agents. */
export const rangeText = (r: ChannelRange) => `${r.from}-${r.to} ${[r.name, r.off && 'off', r.picture && `gobo ${r.picture}`, r.program, r.colours?.join(' '), r.level && `${r.level.start} to ${r.level.end}%`, r.spin && `turning ${r.spin.start} to ${r.spin.end}%`].filter(Boolean).join(', ') || 'on'}`
