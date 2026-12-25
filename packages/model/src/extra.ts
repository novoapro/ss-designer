/**
 * White, amber and UV: LEDs that some lights have next to red, green and blue. SoundSwitch keeps them with the colour, in a second number of four
 * bytes: amber, white, UV and one it does not use. Read from SoundSwitch 2.11.2 itself: its colour dialog, its preview and what it sends to the lights.
 */
export const PARTS = ['white', 'amber', 'uv'] as const
export type Part = (typeof PARTS)[number]
/** How far each is up, 0 to 255 like the colour itself. One that is not there is off. */
export type Extra = { [K in Part]?: number | undefined }
/** SoundSwitch's numbers for the channels. */
export const PART_TYPES: Record<Part, number> = { white: 87, amber: 105, uv: 106 }
export const PART_NAMES: Record<Part, string> = { white: 'White', amber: 'Amber', uv: 'UV' }
const SHIFT: Record<Part, number> = { amber: 24, white: 16, uv: 8 }
/** What each adds to the colour on a screen, as SoundSwitch shows it. */
const GLOW: Record<Part, [number, number, number]> = { white: [255, 255, 255], amber: [255, 191, 0], uv: [153, 50, 204] }

/** Without what is off, and nothing at all when everything is. */
export function tidyExtra(e: Extra | undefined): Extra | undefined {
  const on = PARTS.filter((p) => e?.[p])
  return on.length ? Object.fromEntries(on.map((p) => [p, e![p]])) : undefined
}
export const packExtra = (e: Extra | undefined) => PARTS.reduce((n, p) => n + (e?.[p] ?? 0) * 2 ** SHIFT[p], 0)
export const unpackExtra = (n = 0) => tidyExtra(Object.fromEntries(PARTS.map((p) => [p, (n >>> SHIFT[p]) & 255])))
export const mixExtra = (a: Extra | undefined, b: Extra | undefined, t: number) => (a || b ? tidyExtra(Object.fromEntries(PARTS.map((p) => [p, Math.round((a?.[p] ?? 0) + ((b?.[p] ?? 0) - (a?.[p] ?? 0)) * t)]))) : undefined)

/** The colour roughly as the eye gets it, with white, amber and UV in it. For a light, only what it has counts. */
export function seen(colour: string, extra: Extra | undefined, has: readonly Part[] = PARTS): string {
  const on = PARTS.filter((p) => extra?.[p] && has.includes(p))
  if (!on.length) return colour
  return '#' + [1, 3, 5].map((at, i) => Math.min(255, Math.round(on.reduce((n, p) => n + (GLOW[p][i]! * extra![p]!) / 255, parseInt(colour.slice(at, at + 2), 16)))).toString(16).padStart(2, '0')).join('').toUpperCase()
}
/** In words: "#FF0000 + white 255". Two colours are the same when this is. */
export const said = (colour: string, extra?: Extra) => [...(tidyExtra(extra) && colour === '#000000' ? [] : [colour.toUpperCase()]), ...PARTS.filter((p) => extra?.[p]).map((p) => `${p === 'uv' ? 'UV' : p} ${extra![p]}`)].join(' + ')
