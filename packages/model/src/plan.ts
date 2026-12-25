import { channelUses } from './body.ts'
import { contextOf, forAgent, SHOW } from './context.ts'
import { MEANINGS, meaningOf } from './event-colours.ts'
import { placesIn } from './playback.ts'
import type { Autoloop, Fixture, Project, StaticLook } from './schema.ts'
import { attributesAt, effectsOf } from './simulate.ts'
import type { Issue } from './validate.ts'

/**
 * What makes a project one show: it has a goal, every position and cue has a purpose, and every loop and look is made of those for a reason that
 * serves the goal. SoundSwitch knows none of this. Agents are held to it when they apply something; the user is free.
 */
type Item = Autoloop | StaticLook
const isLoop = (x: Item): x is Autoloop => x.schema === 'autoloop/v1'
/** The positions and attribute cues something is made of. */
export const piecesOf = (x: Item): string[] => [...new Set(isLoop(x) ? [...placesIn(x).map((q) => q.position), ...(x.main.cues ?? []).map((q) => q.cue)] : x.fixtures.flatMap((f) => (f.position ? [f.position] : [])))]

export const TOOLS = ['movement', 'strobe', 'smoke'] as const
export type Tool = (typeof TOOLS)[number]
const canSmoke = (p: Project, f: Fixture) => channelUses(f, p.context).some((c) => c.use.does === 'smoke')
/** What the rig has for it, leaving out lights the user never wants to strobe. */
export function toolsOf(p: Project): Tool[] {
  const f = p.venue.fixtures, has: Record<Tool, boolean> = { movement: f.some((x) => x.capabilities.position), strobe: f.some((x) => x.capabilities.strobe && !p.context.fixtures[x.id]?.noStrobe), smoke: f.some((x) => canSmoke(p, x)) }
  return TOOLS.filter((t) => has[t])
}
/** What a loop makes use of, also when an attribute cue does it. */
export function toolsIn(p: Project, l: Autoloop): Tool[] {
  const beats = [...new Set((l.main.cues ?? []).map((c) => c.beat))], effects = p.venue.fixtures.flatMap((f) => (f.attributes.length ? beats.map((b) => effectsOf(f, p.context, attributesAt(p, l, f.id, b))) : [])), parts = [l.main, ...l.tracks]
  const has: Record<Tool, boolean> = { movement: parts.some((x) => x.movements?.length), strobe: parts.some((x) => x.strobe?.some((s) => s.start > 0 || s.end > 0)) || effects.some((e) => e.flash > 0 || e.whiteStrobe > 0), smoke: effects.some((e) => e.smoke > 0) }
  return TOOLS.filter((t) => has[t])
}
/** Where each belongs. Not everywhere: a dinner loop needs no strobe, and smoke in every loop fills the room. */
const EXPECTED: Record<string, Tool[]> = { mid: ['movement'], high: ['movement', 'strobe'], peak: ['movement', 'strobe', 'smoke'] }
const ADVICE: Record<Tool, string> = { movement: 'the moving heads never draw a movement', strobe: 'nothing strobes', smoke: 'the smoke machine is not used' }

/** What an agent still has to say about what it made, before it counts as part of the show. */
export function purposeIssues(before: Project, after: Project): Issue[] {
  const out: Issue[] = [], say = (level: Issue['level'], path: string, message: string) => { out.push({ level, file: 'purpose', path, message }) }
  const old = new Map<string, Item>([...before.autoloops, ...before.staticLooks].map((x) => [x.id, x])), made = <T extends { id: string }>(now: T[], was: { id: string }[]) => now.filter((x) => !was.some((o) => o.id === x.id))
  const items: Item[] = [...after.autoloops, ...after.staticLooks.filter((l) => l.fixtures.length)], fresh = items.filter((x) => !old.has(x.id))
  if (fresh.length && !contextOf(after, SHOW)) say('error', SHOW, `the show has no goal yet, so nothing can serve it. Say what the show is for, how it should feel and how it goes from start to end, with "contextOn": { "${SHOW}": "..." }`)
  for (const x of fresh) {
    if (!x.about?.context?.trim()) say('error', x.id, `"${x.name}" has no goal: say in about.context what it does for the show, at which moment, and what must stay`)
    if (isLoop(x) && !x.about?.energy) say('error', x.id, `"${x.name}" needs about.energy: low, mid, high or peak`)
  }
  const pieces = [...after.venue.positions, ...after.venue.attributeCues], nameOf = (id: string) => pieces.find((q) => q.id === id)?.name ?? id
  for (const q of [...made(after.venue.positions, before.venue.positions), ...made(after.venue.attributeCues, before.venue.attributeCues)]) {
    if (!contextOf(after, q.id)) say('error', q.name, 'is new and has no purpose: say in its context what it looks like and when to use it')
    if (!meaningOf(after.context.eventColours?.[q.id])) say('error', q.name, `is new and has no role: give it the timeline colour of one, ${MEANINGS.map((m) => `${m.colour} ${m.word}`).join(', ')}`)
    if (!items.some((x) => piecesOf(x).includes(q.id))) say('warning', q.name, 'is new, and no loop or look uses it. Use it, or leave it out unless the user asked for it')
  }
  // What was already used stays as it is; only what someone chooses now has to be understood.
  const blind = new Map<string, string[]>()
  for (const x of items) { const was = old.get(x.id), known = was ? piecesOf(was) : []; for (const id of piecesOf(x)) if (!known.includes(id) && !contextOf(after, id) && [before.venue.positions, before.venue.attributeCues].some((l) => l.some((q) => q.id === id))) blind.set(id, [...(blind.get(id) ?? []), x.name]) }
  for (const [id, by] of blind) say('error', id, `"${nameOf(id)}" is used in ${by.map((n) => `"${n}"`).join(', ')}, but nothing says what it is for. Work it out from its name, values and where the beams land, or ask the user, then add it with "contextOn"`)
  const rig = toolsOf(after)
  for (const l of fresh) if (isLoop(l)) { const uses = toolsIn(after, l); for (const t of EXPECTED[l.about?.energy ?? ''] ?? []) if (rig.includes(t) && !uses.includes(t)) say('warning', l.id, `"${l.name}" is ${l.about!.energy} energy, but ${ADVICE[t]}. Add it, or say in its AI Context why not`) }
  return out
}

/** The show as one thing: its goal, what serves it, what that is made of, and what is missing. */
export function planText(p: Project): string {
  const out: string[] = [], goal = forAgent(p, SHOW), looks = p.staticLooks.filter((l) => l.fixtures.length), items: Item[] = [...p.autoloops, ...looks], pieces = [...p.venue.positions, ...p.venue.attributeCues], rig = toolsOf(p)
  const short = (id: string) => { const t = forAgent(p, id)?.replaceAll('\n', ' '); return t ? (t.length > 140 ? `${t.slice(0, 137)}...` : t) : undefined }, nameOf = (id: string) => pieces.find((q) => q.id === id)?.name ?? id, few = (list: string[]) => `${list.slice(0, 12).join(', ')}${list.length > 12 ? ` and ${list.length - 12} more` : ''}`
  out.push('THE SHOW', `  ${goal?.replaceAll('\n', '\n  ') ?? 'no goal yet'}`)
  for (const e of ['low', 'mid', 'high', 'peak'] as const) {
    const here = p.autoloops.filter((l) => l.about?.energy === e)
    if (here.length) out.push('', `LOOPS, ${e.toUpperCase()}`, ...here.map((l) => { const of = [...piecesOf(l).map(nameOf), ...toolsIn(p, l)]; return `  ${l.name} (${l.id}): ${short(l.id) ?? 'NO GOAL'}${of.length ? `  [${of.join(', ')}]` : ''}` }))
  }
  const told = looks.filter((l) => short(l.id)); if (told.length) out.push('', 'STATIC LOOKS', ...told.map((l) => `  ${l.name} (${l.id}): ${short(l.id)}`))
  if (pieces.length) {
    const used = new Map<string, number>(); for (const x of items) for (const id of piecesOf(x)) used.set(id, (used.get(id) ?? 0) + 1)
    out.push('', 'BUILDING BLOCKS (role, name, purpose, how many loops and looks use it)')
    for (const m of [...MEANINGS, undefined]) for (const q of pieces.filter((x) => meaningOf(p.context.eventColours?.[x.id]) === m)) out.push(`  ${m?.word ?? 'no role'}  ${q.name}: ${short(q.id) ?? 'NO PURPOSE'}  (${used.get(q.id) ?? 0})`)
  }
  const gaps: string[] = [], list = (what: string, all: { name: string }[]) => { if (all.length) gaps.push(`${what}: ${few(all.map((x) => x.name))}`) }
  if (!goal) gaps.push('the show has no goal')
  list('loops and looks without a goal', items.filter((x) => !contextOf(p, x.id))); list('loops without an energy', p.autoloops.filter((l) => !l.about?.energy)); list('positions and cues without a purpose', pieces.filter((q) => !contextOf(p, q.id)))
  for (const t of rig) if (!p.autoloops.some((l) => toolsIn(p, l).includes(t))) gaps.push(`no loop uses ${t}`)
  out.push('', 'GAPS', ...(gaps.length ? gaps.map((g) => `  ${g}`) : ['  none']))
  return out.join('\n')
}
