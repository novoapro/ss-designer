import { modelKey } from './fixture-type.ts'
import type { Memory, Project } from './schema.ts'
import { venuesOf } from './rig.ts'

/**
 * AI Context is what the user writes for agents about a loop, a look, a position, a cue, a light, a model, the room or everything. An agent can
 * keep a memory of one: the same in the form that serves agents best. Agents then read the memory instead. It belongs to the exact text it was
 * made from, so any change of that text, by whomever, ends it. Both stay in this app; SoundSwitch gets neither.
 *
 * What a context is about is told by an id: that of a loop, look, position, attribute cue or fixture, or one of these.
 */
export const GENERAL = 'general', SHOW = 'show:goal', modelContext = (key: string) => `model:${key}`, roomContext = (venue: string) => `room:${venue}`

/** The text the user wrote. For a room it includes what is written on the things in it, which have no memory of their own. */
export function contextOf(p: Project, id: string): string | undefined {
  const c = p.context, text = id === GENERAL ? c.general
    : id === SHOW ? c.show
    : id.startsWith('model:') ? c.models[id.slice(6)]?.context
    : id.startsWith('room:') ? roomWords(p, id.slice(5))
    : c.positions[id] ?? c.attributeCues[id] ?? c.fixtures[id]?.context ?? [...p.autoloops, ...p.staticLooks].find((x) => x.id === id)?.about?.context
  return text?.trim() || undefined
}
function roomWords(p: Project, venue: string) {
  const room = p.context.rooms?.[venue]
  return room && [room.context, ...room.objects.map((o) => o.context && `${o.name || o.kind} (${o.id}): ${o.context}`)].filter(Boolean).join('\n')
}
/** Whether there is something of that id at all, with or without context. */
export const hasContextFor = (p: Project, id: string) => id === GENERAL || id === SHOW || (id.startsWith('model:') ? p.venue.fixtures.some((f) => modelKey(f) === id.slice(6)) : id.startsWith('room:') ? venuesOf(p.venue).some((v) => v.id === id.slice(5))
  : [...p.autoloops, ...p.staticLooks, ...p.venue.positions, ...p.venue.attributeCues, ...p.venue.fixtures].some((x) => x.id === id))

/** Tells one text from another. The app and the browser need the same answer at once, which rules out the browser's own hashes. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0')
}
/** The memory of a context, while the text it was made from is still the same. */
export function memoryOf(p: Project, id: string): string | undefined {
  const m = p.memory?.[id], text = m && contextOf(p, id)
  return text && m.of === fingerprint(text) ? m.text : undefined
}
/** What an agent reads: the memory when there is one, or else what the user wrote. */
export const forAgent = (p: Project, id: string): string | undefined => memoryOf(p, id) ?? contextOf(p, id)
/** Only the memories that still hold. Ones that do not are never stored, so they cannot come back when an old text does. */
export function liveMemory(p: Project): Memory | undefined {
  const left = Object.entries(p.memory ?? {}).filter(([id]) => memoryOf(p, id) !== undefined)
  return left.length ? Object.fromEntries(left) : undefined
}
/** The `about` of a loop or look with this context, to spread into it. */
export const withContext = <T extends { context?: string | undefined }>(about: T | undefined, context: string) => ({ about: { ...about, context } as T })
