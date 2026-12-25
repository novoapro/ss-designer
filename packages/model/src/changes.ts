import { contextOf, fingerprint, hasContextFor, liveMemory, SHOW } from './context.ts'
import { normaliseLook, normaliseLoop, same } from './convert.ts'
import { modelKey } from './fixture-type.ts'
import { placesIn } from './playback.ts'
import { findVenue, groupsOf, newGroupId, parentOf, setGroups, venueOf } from './rig.ts'
import type { Room } from './room.ts'
import { LOOP_SLOTS, type Autoloop, type Changes as ChangesInput, Changes, type Project, type StaticLook, type VenueInfo } from './schema.ts'
import type { Issue } from './validate.ts'

export class InvalidError extends Error {
  issues: Issue[]
  constructor(message: string, issues: Issue[]) { super(message); this.issues = issues }
}

export const pathOf = (path: PropertyKey[]) => path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('').replace(/^\./, '')

const problem = (path: string, message: string, allowed?: string[]): Issue => ({ level: 'error', file: 'changes', path, message, ...(allowed ? { allowed } : {}) })

/** Applies a change bundle to a project in memory. Content rules are checked separately by validateProject. */
export function applyChanges(project: Project, input: ChangesInput, /** The first number SoundSwitch has never given to a light or group of this venue. */ nextRow: (venue: string) => number | undefined = () => undefined): Project {
  const parsed = Changes.safeParse(input)
  if (!parsed.success) throw new InvalidError('The changes do not match the schema.', parsed.error.issues.map((i) => problem(pathOf(i.path), i.message)))
  const c = parsed.data
  const p = structuredClone(project)
  const issues: Issue[] = []
  const bankOf = (n: number, path: string) => {
    const b = p.banks.banks.find((x) => x.number === n)
    if (!b) issues.push(problem(path, `there is no bank ${n}`, p.banks.banks.map((x) => `${x.number} (${x.name})`)))
    return b
  }
  const unplace = (id: string) => { for (const b of p.banks.banks) b.loops = b.loops.filter((x) => x !== id) }
  const firstFree = (used: { slot: number }[], max: number) => {
    const taken = new Set(used.map((u) => u.slot))
    for (let s = 1; s <= max; s++) if (!taken.has(s)) return s
    return undefined
  }

  const { positions, attributeCues } = p.venue
  const remember = (all: Record<string, string>, id: string, text?: string) => { if (text?.trim()) all[id] = text.trim(); else if (text !== undefined) delete all[id] }
  const paint = (id: string, colour: string | null | undefined) => {
    if (colour === undefined) return
    const { [id]: _old, ...rest } = p.context.eventColours ?? {}, next = colour ? { ...rest, [id]: colour.toUpperCase() } : rest
    if (Object.keys(next).length) p.context.eventColours = next; else delete p.context.eventColours
  }
  const upsert = <T extends { id: string; name: string }>(what: string, list: T[], all: Record<string, string>, wanted: { id?: string | undefined; name?: string | undefined; context?: string | undefined; colour?: string | null | undefined }[] | undefined, key: string, make: (id: string, name: string, i: number) => T, edit: (x: T, i: number) => void) => wanted?.forEach((w, i) => {
    let x = w.id ? list.find((o) => o.id === w.id) : undefined
    if (w.id && !x) return void issues.push(problem(`${key}[${i}].id`, `there is no ${what} "${w.id}"; leave out the id to create one`, list.map((o) => `${o.id} (${o.name})`)))
    if (!x && !w.name) return void issues.push(problem(`${key}[${i}].name`, `a new ${what} needs a name`))
    if (!x) list.push(x = make(crypto.randomUUID().toUpperCase(), w.name!, i))
    else if (w.name) x.name = w.name
    edit(x, i)
    remember(all, x.id, w.context); paint(x.id, w.colour)
  })
  upsert('position', positions, p.context.positions, c.positions, 'positions', (id, name) => ({ id, name, aim: [] }), (x, i) => {
    const aim = c.positions![i]!.aim?.map((a) => ({ ...a, pan: Number(a.pan.toFixed(2)), tilt: Number(a.tilt.toFixed(2)) })) ?? []
    x.aim = [...x.aim.map((a) => aim.find((n) => n.fixture === a.fixture) ?? a), ...aim.filter((n) => !x.aim.some((a) => a.fixture === n.fixture))]
  })
  upsert('attribute cue', attributeCues, p.context.attributeCues, c.attributeCues, 'attributeCues', (id, name) => ({ id, name, settings: [] }), (x, i) => { x.settings = c.attributeCues![i]!.settings ?? x.settings })
  for (const [shape, colour] of Object.entries(c.movementColours ?? {})) paint(shape, colour)
  /** Loops and looks may name a position or cue instead of giving its id, so one bundle can create and use it. */
  const resolve = (list: { id: string; name: string }[], ref: string) => {
    if (list.some((x) => x.id === ref)) return ref
    const named = list.filter((x) => x.name.trim().toLowerCase() === ref.trim().toLowerCase())
    return named.length === 1 ? named[0]!.id : ref
  }

  // Groups first: loops in the same file may have a track for a new one, by its name.
  const groups = structuredClone(p.venue.groups ?? []), gone = new Set(c.delete?.filter((id) => groups.some((g) => g.id === id))), touched = new Set<string>()
  const rig = () => ({ ...p.venue, groups })
  c.groups?.forEach((w, i) => {
    const at = `groups[${i}]`, all = [...p.venue.fixtures, ...groups], items = w.members?.map((id) => all.find((x) => x.id === id))
    let g = groups.find((x) => x.id === w.id)
    if (w.id && !g) return void issues.push(problem(`${at}.id`, `there is no group "${w.id}"; leave out the id to create one`, groups.map((x) => `${x.id} (${x.name})`)))
    if (!g && !(w.name && w.members)) return void issues.push(problem(at, 'a new group needs a name and members'))
    const unknown = w.members?.find((_, k) => !items![k])
    if (unknown !== undefined) return void issues.push(problem(`${at}.members`, `there is no fixture or group "${unknown}"`, all.map((x) => `${x.id} (${x.name})`)))
    const home = venueOf(p.venue, g ?? items![0]!), stranger = items?.find((x) => venueOf(p.venue, x!).id !== home.id)
    if (stranger) return void issues.push(problem(`${at}.members`, `${stranger.name} is in ${venueOf(p.venue, stranger).name}, and this group is in ${home.name}`))
    if (g && items?.some((x) => x!.id === g!.id || groupsOf(rig(), g!.id).some((o) => o.id === x!.id))) return void issues.push(problem(`${at}.members`, `"${g.name}" cannot be inside itself`))
    if (!g) {
      g = { id: newGroupId(rig(), home.id, nextRow(home.id)), name: w.name!, ...(p.venue.venues ? { venue: home.id } : {}), members: [] }
      // It takes the place of what it is made of, so grouping two lights of a group keeps them in it.
      const around = [...new Set(w.members!.map((id) => parentOf(rig(), id)))]
      if (around.length === 1 && around[0] && w.members!.length < around[0].members.length) around[0].members.push(g.id)
      groups.push(g)
    } else if (w.name) g.name = w.name
    if (!w.members) return
    const next = [...new Set(w.members)]
    for (const o of groups) if (o !== g && o.members.some((id) => next.includes(id))) { o.members = o.members.filter((id) => !next.includes(id)); touched.add(o.id) }
    // What leaves a group goes to the group around it.
    const out = g.members.filter((id) => !next.includes(id)), around = parentOf(rig(), g.id)
    g.members = next
    around?.members.push(...out)
  })
  for (const id of gone) {
    const g = groups.find((x) => x.id === id)!, around = parentOf(rig(), id)
    if (around) around.members.splice(around.members.indexOf(id), 1, ...g.members)
    groups.splice(groups.indexOf(g), 1)
  }
  for (const g of groups) if (!g.members.length && touched.has(g.id)) issues.push(problem('groups', `"${g.name}" (${g.id}) would be left without lights; list it under "delete" as well`))
  if (gone.size) p.autoloops = p.autoloops.map((l) => (l.tracks.some((t) => gone.has(t.fixture)) ? { ...l, tracks: l.tracks.filter((t) => !gone.has(t.fixture)) } : l))
  if (c.groups || gone.size) setGroups(p.venue, groups)

  const removeLater: string[] = []
  c.delete?.forEach((id, i) => {
    if (gone.has(id)) return
    if ([...positions, ...attributeCues].some((x) => x.id === id)) return void removeLater.push(id)
    const before = p.autoloops.length + p.staticLooks.length
    p.autoloops = p.autoloops.filter((l) => l.id !== id)
    p.staticLooks = p.staticLooks.filter((l) => l.id !== id)
    if (p.autoloops.length + p.staticLooks.length === before) issues.push(problem(`delete[${i}]`, `there is no loop, look, position, attribute cue or group "${id}"`))
    unplace(id)
  })
  /** Whoever sends a whole loop or look back without its context did not mean to remove it. */
  const about = <T extends StaticLook['about']>(next: T, old: StaticLook['about']): { about?: NonNullable<T> } => {
    const { context: _c, ...rest } = next ?? {}, context = (next?.context ?? old?.context)?.trim(), made = { ...rest, ...(context ? { context } : {}) }
    return Object.keys(made).length ? { about: made as NonNullable<T> } : {}
  }
  c.autoloops?.forEach(({ bank, slot, about: told, ...rest }, i) => {
    const old = p.autoloops.find((l) => l.id === rest.id)
    if (old && slot !== undefined && slot !== old.slot) issues.push(problem(`autoloops[${i}].slot`, `"${rest.id}" is in slot ${old.slot}, which cannot change; use "bank" or "move" to reorder`))
    const at = old?.slot ?? slot ?? firstFree(p.autoloops, LOOP_SLOTS)
    if (at === undefined) return void issues.push(problem(`autoloops[${i}]`, 'all autoloop slots are in use; delete one first'))
    const main = { ...rest.main }
    if (main.positions) main.positions = main.positions.map((q) => ({ ...q, position: resolve(positions, q.position) }))
    if (main.cues) main.cues = main.cues.map((q) => ({ ...q, cue: resolve(attributeCues, q.cue) }))
    const tracks = rest.tracks.map((t) => ({
      ...t, ...(p.venue.groups?.some((g) => g.id === t.fixture) ? {} : { fixture: resolve(p.venue.groups ?? [], t.fixture) }),
      ...(t.positions ? { positions: { ...t.positions, points: t.positions.points.map((q) => ({ ...q, position: resolve(positions, q.position) })) } } : {}),
    }))
    const loop = normaliseLoop({ ...rest, ...about(told, old?.about), main, tracks, slot: at } as Autoloop, p.venue)
    if (old) p.autoloops[p.autoloops.indexOf(old)] = loop
    else p.autoloops.push(loop)
    if (bank !== undefined) {
      const b = bankOf(bank, `autoloops[${i}].bank`)
      if (b && !b.loops.includes(loop.id)) { unplace(loop.id); b.loops.push(loop.id) }
    } else if (!old) issues.push(problem(`autoloops[${i}].bank`, 'a new loop needs a bank', p.banks.banks.map((x) => `${x.number} (${x.name})`)))
  })
  c.staticLooks?.forEach(({ slot, venue: wanted, about: told, ...rest }, i) => {
    const old = p.staticLooks.find((l) => l.id === rest.id)
    if (old && slot !== undefined && slot !== old.slot) issues.push(problem(`staticLooks[${i}].slot`, `"${rest.id}" is in slot ${old.slot}; use "moveLooks" to move it`))
    // A look belongs to the venue of its lights, and every venue has slots of its own.
    const named = wanted === undefined ? undefined : findVenue(p.venue, wanted)
    if (wanted !== undefined && !named) return void issues.push(problem(`staticLooks[${i}].venue`, `there is no venue "${wanted}"`, p.venue.venues?.map((v) => `${v.id} (${v.name})`)))
    const home = old ? venueOf(p.venue, old) : named ?? venueOf(p.venue, p.venue.fixtures.find((f) => rest.fixtures.some((x) => x.fixture === f.id)) ?? {})
    if (named && named.id !== home.id) issues.push(problem(`staticLooks[${i}].venue`, `"${rest.id}" belongs to ${home.name}, which cannot change; make a new look instead`))
    const at = old?.slot ?? slot ?? firstFree(p.staticLooks.filter((l) => venueOf(p.venue, l).id === home.id), home.lookSlots)
    if (at === undefined) return void issues.push(problem(`staticLooks[${i}]`, `all static look slots${p.venue.venues ? ` of ${home.name}` : ''} are in use; delete one first`))
    const look = normaliseLook({ ...rest, ...about(told, old?.about), ...(p.venue.venues ? { venue: home.id } : {}), fixtures: rest.fixtures.map((f) => (f.position ? { ...f, position: resolve(positions, f.position) } : f)), slot: at } as StaticLook, p.venue)
    if (old) p.staticLooks[p.staticLooks.indexOf(old)] = look
    else p.staticLooks.push(look)
  })
  for (const [id, name] of Object.entries(c.rename ?? {})) {
    const hit = [...p.autoloops, ...p.staticLooks, ...positions, ...attributeCues, ...(p.venue.groups ?? [])].find((x) => x.id === id)
    if (hit) hit.name = name
    else issues.push(problem(`rename.${id}`, `there is no loop, look, position, attribute cue or group "${id}"`))
  }
  for (const [id, colour] of Object.entries(c.buttonColours ?? {})) {
    const hit = [...p.autoloops, ...p.staticLooks].find((x) => x.id === id)
    if (!hit) { issues.push(problem(`buttonColours.${id}`, `there is no loop or look "${id}"`)); continue }
    const { buttonColour: _b, ...about } = hit.about ?? {}, next = { ...about, ...(colour ? { buttonColour: colour.toUpperCase() } : {}) }
    if (Object.keys(next).length) hit.about = next
    else delete hit.about
  }
  for (const [id, mode] of Object.entries(c.buttonModes ?? {})) {
    const hit = p.staticLooks.find((x) => x.id === id)
    if (!hit) { issues.push(problem(`buttonModes.${id}`, `there is no static look "${id}"; only looks have a button mode`)); continue }
    const { buttonMode: _m, ...about } = hit.about ?? {}, next = { ...about, ...(mode ? { buttonMode: mode } : {}) }
    if (Object.keys(next).length) hit.about = next
    else delete hit.about
  }
  c.move?.forEach((m, i) => {
    if (!p.autoloops.some((l) => l.id === m.loop)) return void issues.push(problem(`move[${i}].loop`, `there is no loop "${m.loop}"`))
    const b = bankOf(m.bank, `move[${i}].bank`)
    if (!b) return
    unplace(m.loop)
    b.loops.splice(m.position === undefined ? b.loops.length : m.position - 1, 0, m.loop)
  })
  c.moveLooks?.forEach((m, i) => {
    const look = p.staticLooks.find((l) => l.id === m.look)
    if (look) look.slot = m.slot
    else issues.push(problem(`moveLooks[${i}].look`, `there is no static look "${m.look}"`))
  })
  c.banks?.forEach((b, i) => { const hit = bankOf(b.number, `banks[${i}].number`); if (hit) hit.name = b.name })
  if (c.context) p.context = c.context
  for (const [id, context] of Object.entries(c.contextOn ?? {})) {
    const hit = [...p.autoloops, ...p.staticLooks].find((x) => x.id === id)
    if (id === SHOW) { if (context.trim()) p.context.show = context.trim(); else delete p.context.show }
    else if (hit) { const next = about({ ...hit.about, context }, undefined).about; if (next) hit.about = next; else delete hit.about }
    else if (positions.some((x) => x.id === id)) remember(p.context.positions, id, context)
    else if (attributeCues.some((x) => x.id === id)) remember(p.context.attributeCues, id, context)
    else issues.push(problem(`contextOn.${id}`, `there is no loop, look, position or attribute cue "${id}"; for a light, use "learned"`))
  }
  for (const [id, { context, model, manual, mount }] of Object.entries(c.learned ?? {})) {
    const f = p.venue.fixtures.find((x) => x.id === id)
    if (f && model) {
      const key = modelKey(f), m = p.context.models[key] ?? {}, lines = m.context?.split('\n') ?? []
      if (!lines.includes(model)) p.context.models[key] = { ...m, context: [...lines, model].join('\n') }
    }
    if (f && manual) {
      const key = modelKey(f), m = p.context.models[key] ?? {}
      if (m.manual && m.manual !== manual) issues.push(problem(`learned.${id}.manual`, `this model already has a manual: ${m.manual}`))
      else p.context.models[key] = { ...m, manual }
    }
    if (!context && !mount && f) continue
    const n = p.context.fixtures[id] ?? {}, known = n.context?.split('\n') ?? []
    p.context.fixtures[id] = { ...n, ...(context && !known.includes(context) ? { context: [...known, context].join('\n') } : {}), ...(mount ? { mount } : {}) }
  }
  for (const [id, to] of Object.entries(c.replace ?? {})) {
    const list = [positions, attributeCues].find((l) => l.some((x) => x.id === id))
    const next = to === null ? null : resolve(list ?? [], to)
    if (!list || (next !== null && !list.some((x) => x.id === next))) { issues.push(problem(`replace.${id}`, list ? `there is no "${to}" to use instead` : `there is no position or attribute cue "${id}"`, list?.map((x) => `${x.id} (${x.name})`))); continue }
    for (const l of p.autoloops) {
      const swap = <T extends { position: string }>(l: T[]) => l.flatMap((q) => (q.position !== id ? [q] : next === null ? [] : [{ ...q, position: next }]))
      if (list === positions && l.main.positions) l.main.positions = swap(l.main.positions)
      // Without any position left, a range would hold the head for nothing.
      if (list === positions) for (const t of l.tracks) if (t.positions?.points.some((q) => q.position === id)) { t.positions.points = swap(t.positions.points); if (!t.positions.points.length) delete t.positions }
      l.tracks = l.tracks.filter((t) => Object.keys(t).length > 1)
      if (list === attributeCues && l.main.cues?.some((q) => q.cue === id)) l.main.cues = l.main.cues.flatMap((q) => (q.cue !== id ? [q] : next === null ? [] : [{ ...q, cue: next }]))
      if (!l.main.positions?.length) delete l.main.positions
      if (!l.main.cues?.length) delete l.main.cues
    }
    if (list === positions) p.staticLooks = p.staticLooks.map((l) => (l.fixtures.some((f) => f.position === id) ? normaliseLook({ ...l, fixtures: l.fixtures.map(({ position, ...f }) => (position === undefined || (position === id && next === null) ? f : { ...f, position: position === id ? next! : position })) }, p.venue) : l))
  }
  for (const id of removeLater) {
    const uses = usesOf(p, id), item = [...positions, ...attributeCues].find((x) => x.id === id)!
    if (uses.length) { issues.push(problem('delete', `"${item.name}" is used in ${uses.length} loop${uses.length > 1 ? 's' : ''} or look${uses.length > 1 ? 's' : ''} (${uses.slice(0, 5).map((u) => u.name).join(', ')}${uses.length > 5 ? '...' : ''}); say in "replace" what should take its place`)); continue }
    p.venue.positions = p.venue.positions.filter((x) => x.id !== id)
    p.venue.attributeCues = p.venue.attributeCues.filter((x) => x.id !== id)
    delete p.context.positions[id]; delete p.context.attributeCues[id]; paint(id, null)
  }
  // Last, so a memory always belongs to the text as these changes leave it.
  for (const [id, text] of Object.entries(c.memory ?? {})) {
    const from = contextOf(p, id)
    if (text !== null && !from) { issues.push(problem(`memory.${id}`, hasContextFor(p, id) ? 'it has no AI Context to make a memory of' : `there is nothing called "${id}" that has an AI Context`)); continue }
    const { [id]: _old, ...rest } = p.memory ?? {}
    p.memory = text === null ? rest : { ...rest, [id]: { text, of: fingerprint(from!) } }
  }
  const memory = liveMemory(p)
  if (memory) p.memory = memory; else delete p.memory
  if (issues.length) throw new InvalidError('The changes could not be applied.', issues)
  p.autoloops.sort((a, b) => a.slot - b.slot)
  p.staticLooks.sort((a, b) => a.slot - b.slot)
  return p
}

function aboutChanges(x: StaticLook['about'], y: StaticLook['about']): string[] {
  const rest = (a: StaticLook['about']) => ({ ...a, buttonColour: undefined, buttonMode: undefined, context: undefined })
  return [...(x?.buttonColour === y?.buttonColour ? [] : [`button colour ${y?.buttonColour ?? 'no longer set'}`]), ...(x?.buttonMode === y?.buttonMode ? [] : [`button mode ${y?.buttonMode ?? 'no longer set'}`]), ...(x?.context === y?.context ? [] : [y?.context ? x?.context ? 'AI Context edited' : 'AI Context added' : 'AI Context removed']), ...(same(rest(x), rest(y)) ? [] : ['description edited'])]
}

/** Loops and looks that use a position or attribute cue. */
export const usesOf = (p: Project, id: string): { id: string; name: string }[] => [
  ...p.autoloops.filter((l) => placesIn(l).some((q) => q.position === id) || l.main.cues?.some((q) => q.cue === id)),
  ...p.staticLooks.filter((l) => l.fixtures.some((f) => f.position === id)),
]

export interface Difference { kind: 'created' | 'changed' | 'deleted'; type: 'autoloop' | 'static look' | 'position' | 'attribute cue' | 'group' | 'bank' | 'context' | 'memory'; id: string; name: string; details: string[] }

type Timed = { beat?: number; from?: number; to?: number }
/** Names the beats that differ, so a reviewer can see an edit stayed where it was meant to. */
function edited(what: string, a: Timed[] = [], b: Timed[] = []): string[] {
  if (same(a, b)) return []
  const only = (x: Timed[], y: Timed[]) => x.filter((e) => !y.some((o) => same(e, o)))
  const moved = [...only(a, b), ...only(b, a)]
  if (!moved.length) return [`${what} reordered`]
  const from = Math.min(...moved.map((e) => e.beat ?? e.from!)), to = Math.max(...moved.map((e) => e.beat ?? e.to!))
  return [`${what} edited (${from === to ? `beat ${from}` : `beats ${from} to ${to}`})`]
}

export function diffProjects(before: Project, after: Project): Difference[] {
  const out: Difference[] = []
  const bank = (p: Project, id: string) => p.banks.banks.find((b) => b.loops.includes(id))?.number
  const compare = <T extends { id: string; name: string }>(type: Difference['type'], a: T[], b: T[], parts: (x: T, y: T) => string[]) => {
    for (const x of a) if (!b.some((y) => y.id === x.id)) out.push({ kind: 'deleted', type, id: x.id, name: x.name, details: [] })
    for (const y of b) {
      const x = a.find((z) => z.id === y.id)
      if (!x) { out.push({ kind: 'created', type, id: y.id, name: y.name, details: type === 'autoloop' ? [`in bank ${bank(after, y.id)}, ${(y as unknown as Autoloop).lengthBeats / 4} bars`] : [] }); continue }
      const details = [...(x.name !== y.name ? [`renamed from "${x.name}"`] : []), ...parts(x, y)]
      if (details.length) out.push({ kind: 'changed', type, id: y.id, name: y.name, details })
    }
  }
  const tracks = (x: { fixture: string }[], y: { fixture: string }[]) =>
    [...new Set([...x, ...y].map((t) => t.fixture))].filter((f) => !same(x.find((t) => t.fixture === f), y.find((t) => t.fixture === f))).map((f) => `${f} edited`)
  compare<VenueInfo['positions'][number]>('position', before.venue.positions, after.venue.positions, (x, y) => tracks(x.aim, y.aim).map((t) => t.replace('edited', 'aim edited')))
  compare<VenueInfo['attributeCues'][number]>('attribute cue', before.venue.attributeCues, after.venue.attributeCues, (x, y) => (same(x.settings, y.settings) ? [] : ['settings edited']))
  const inIt = (p: Project, id: string) => [...p.venue.fixtures, ...(p.venue.groups ?? [])].find((x) => x.id === id)?.name ?? id
  compare('group', before.venue.groups ?? [], after.venue.groups ?? [], (x, y) => [
    ...y.members.filter((id) => !x.members.includes(id)).map((id) => `${inIt(after, id)} added`), ...x.members.filter((id) => !y.members.includes(id)).map((id) => `${inIt(before, id)} taken out`),
    ...(same([...x.members].sort(), [...y.members].sort()) && !same(x.members, y.members) ? ['lights reordered'] : [])])
  compare('autoloop', before.autoloops, after.autoloops, (x, y) => {
    const from = bank(before, x.id), to = bank(after, y.id)
    const keys = [...new Set([...Object.keys(x.main), ...Object.keys(y.main)])] as (keyof Autoloop['main'])[]
    return [...(from !== to ? [`moved from bank ${from} to bank ${to}`] : []), ...(x.lengthBeats !== y.lengthBeats ? [`length changed from ${x.lengthBeats / 4} to ${y.lengthBeats / 4} bars`] : []), ...keys.flatMap((k) => edited(`main ${k}`, x.main[k], y.main[k])),
      ...[...new Set([...x.tracks, ...y.tracks].map((t) => t.fixture))].flatMap((f) => {
        const p = x.tracks.find((t) => t.fixture === f), q = y.tracks.find((t) => t.fixture === f)
        return [...edited(`${f} intensity`, p?.intensity?.points, q?.intensity?.points), ...edited(`${f} own-intensity ranges`, p?.intensity?.active, q?.intensity?.active), ...edited(`${f} colour`, p?.colour, q?.colour), ...edited(`${f} strobe`, p?.strobe, q?.strobe), ...edited(`${f} positions`, p?.positions?.points, q?.positions?.points), ...edited(`${f} own-position ranges`, p?.positions?.active, q?.positions?.active), ...edited(`${f} movements`, p?.movements, q?.movements)]
      }), ...aboutChanges(x.about, y.about)]
  })
  compare('static look', before.staticLooks, after.staticLooks, (x, y) => [...(x.slot !== y.slot ? [`moved from slot ${x.slot} to slot ${y.slot}`] : []), ...tracks(x.fixtures, y.fixtures), ...aboutChanges(x.about, y.about)])
  for (const b of after.banks.banks) {
    const a = before.banks.banks.find((x) => x.number === b.number)
    const kept = (l: string[], other: string[]) => l.filter((x) => other.includes(x))
    const details = [...(a && a.name !== b.name ? [`renamed from "${a.name}"`] : []), ...(a && !same(kept(a.loops, b.loops), kept(b.loops, a.loops)) ? ['loops reordered'] : [])]
    if (details.length) out.push({ kind: 'changed', type: 'bank', id: `bank-${b.number}`, name: b.name, details })
  }
  if (!same(before.context, after.context)) {
    const changed = (a: Record<string, unknown>, b: Record<string, unknown>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]))
    const nameOf = (id: string) => [...after.venue.positions, ...after.venue.attributeCues, ...after.venue.fixtures, ...before.venue.positions, ...before.venue.attributeCues].find((x) => x.id === id)?.name ?? id
    const a = before.context, b = after.context, words = (r?: Room) => r && [r.context, ...r.objects.map((o) => o.context)].filter(Boolean)
    out.push({ kind: 'changed', type: 'context', id: 'context', name: 'AI Context', details: [
      ...changed(a.models, b.models).map((k) => `AI Context of every ${k}`),
      ...[...changed(a.fixtures, b.fixtures), ...changed(a.positions, b.positions), ...changed(a.attributeCues, b.attributeCues)].map((id) => `AI Context of ${nameOf(id)}`),
      ...changed(a.eventColours ?? {}, b.eventColours ?? {}).map((id) => `timeline colour of ${nameOf(id)}`), ...(a.show !== b.show ? ['the goal of the show'] : []), ...(a.general !== b.general ? ['general AI Context'] : []), ...changed(a.rooms ?? {}, b.rooms ?? {}).map((id) => (same(words(a.rooms?.[id]), words(b.rooms?.[id])) ? 'the room' : 'the room and its AI Context')), ...(same(a.palette, b.palette) ? [] : ['colour palette']), ...(same(a.fixtureOrder, b.fixtureOrder) ? [] : ['fixture order']), ...(same(a.manualFixtures, b.manualFixtures) ? [] : ['fixtures typed in by hand']),
    ] })
  }
  if (!same(before.memory ?? {}, after.memory ?? {})) {
    const was = before.memory ?? {}, now = after.memory ?? {}, ids = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((id) => !same(was[id], now[id]))
    const all = [...after.autoloops, ...after.staticLooks, ...after.venue.positions, ...after.venue.attributeCues, ...after.venue.fixtures], nameOf = (id: string) => all.find((x) => x.id === id)?.name ?? (id === SHOW ? 'the goal of the show' : id.startsWith('room:') ? 'the room' : id.replace(/^model:/, ''))
    out.push({ kind: 'changed', type: 'memory', id: 'memory', name: 'AI memory', details: ids.map((id) => `${nameOf(id)}: ${now[id] ? (was[id] ? 'rewritten' : 'made') : 'removed'}`) })
  }
  return out
}
