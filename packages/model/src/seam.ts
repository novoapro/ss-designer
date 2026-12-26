import { said } from './extra.ts'
import { levelAt } from './playback.ts'
import { BEATS_PER_BAR, type Autoloop } from './schema.ts'

/** Where a loop repeats, its end is followed by its beginning. A big step there that the loop does not make anywhere else looks like a fault. */
const BIG = 50, SUDDEN = 0.25

/** The level a loop ends and starts at, when the step between them is not meant. A step is meant when it is one of the loop's own hits, or the light is cut just before the end. */
export function levelSeam(l: Autoloop): { end: number; start: number } | undefined {
  const points = l.main.intensity ?? [], start = points[0]?.percent, end = points.at(-1)?.percent
  if (start === undefined || end === undefined || Math.abs(start - end) <= BIG) return undefined
  const steps = points.slice(1).map((b, i) => ({ beat: b.beat, by: b.beat - points[i]!.beat <= SUDDEN ? b.percent - points[i]!.percent : 0 })).filter((s) => Math.abs(s.by) >= BIG)
  const hit = steps.some((s) => Math.sign(s.by) === Math.sign(start - end))
  const cut = start > end && steps.some((s) => s.by < 0 && s.beat >= l.lengthBeats - BEATS_PER_BAR && points.every((p) => p.beat <= s.beat || p.percent === end))
  return hit || cut ? undefined : { end, start }
}
/** Whether the last colour block fades to something else than the loop starts with. */
export function colourSeam(l: Autoloop): boolean {
  const first = l.main.colour?.[0], last = l.main.colour?.at(-1)
  if (!first || !last || last.to < l.lengthBeats) return false
  const end = said(last.end, last.endExtra)
  return said(first.start, first.startExtra) !== end && said(last.start, last.startExtra) !== end
}

/** The loop with its end leading into its beginning: the level goes there over the last bar, and the last fade ends on the first colour. What is right already stays. */
export function closeSeam(l: Autoloop, what: 'intensity' | 'colour'): Autoloop {
  if (what === 'intensity') {
    const seam = levelSeam(l)
    if (!seam) return l
    const from = l.lengthBeats - BEATS_PER_BAR, points = l.main.intensity!, kept = points.filter((p) => p.beat <= from)
    if (kept.at(-1)?.beat !== from) kept.push({ beat: from, percent: Math.round(levelAt(points, from)! * 100) / 100 })
    return { ...l, main: { ...l.main, intensity: [...kept, { beat: l.lengthBeats, percent: seam.start }] } }
  }
  if (!colourSeam(l)) return l
  const colour = l.main.colour!, { start, startExtra } = colour[0]!, { endExtra: _e, ...last } = colour.at(-1)!
  return { ...l, main: { ...l.main, colour: [...colour.slice(0, -1), { ...last, end: start, ...(startExtra ? { endExtra: startExtra } : {}) }] } }
}
