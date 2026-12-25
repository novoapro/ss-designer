import type { Project } from './schema.ts'

/** No vowels, so no words, and nothing that reads like something else (0/O, 1/I, 2/Z, 5/S, 8/B). Positions and cues start with letters of their own, so no two things share a code. */
const FIRST = { positions: 'BCDFGHJ', attributeCues: 'NPQRSTVXZ' }, REST = 'BCDFGHJNPQRSTVXZ34679'
const hash = (text: string) => { let h = 0x811c9dc5; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; return h }
const code = (id: string, first: string) => { const h = hash(id), a = Math.floor(h / first.length), b = Math.floor(a / REST.length); return first[h % first.length]! + REST[a % REST.length]! + REST[b % REST.length]! }

const known = new WeakMap<object, Map<string, string>>()
/**
 * A code of three characters for every position and attribute cue, to recognise it by in every loop. It comes from the id, so it stays the same when the thing
 * is renamed, moved or used again. In the rare case that two get the same one, the later in the list takes another.
 */
export function eventCodes(venue: Pick<Project['venue'], 'positions' | 'attributeCues'>): Map<string, string> {
  const had = known.get(venue)
  if (had) return had
  const out = new Map<string, string>(), taken = new Set<string>()
  for (const key of ['positions', 'attributeCues'] as const) for (const { id } of venue[key]) {
    let c = code(id, FIRST[key])
    for (let n = 1; taken.has(c) && n < 1000; n++) c = code(`${id} ${n}`, FIRST[key])
    taken.add(c); out.set(id, c)
  }
  known.set(venue, out)
  return out
}
