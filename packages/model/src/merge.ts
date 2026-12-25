import { randomUUID } from 'node:crypto'
import { normaliseLook, normaliseLoop, same, stable } from './convert.ts'
import { placesIn } from './playback.ts'
import { groupsOf, membersOf, newGroupId, parentOf, setGroups, venueOf, venuesOf } from './rig.ts'
import { LOOPS_PER_BANK, LOOP_SLOTS, type Autoloop, type FixtureGroup, type Project, type StaticLook, type VenueInfo } from './schema.ts'

export type Choice = 'both' | 'mine' | 'soundswitch'
/** One thing that was changed both here and in SoundSwitch, so only the user can say what it should be. Without `suggested` every slot is taken, so each choice loses something and none is made for the user. */
export interface MergeConflict { key: string; type: 'autoloop' | 'static look' | 'position' | 'attribute cue'; name: string; mine: string; soundSwitch: string; choices: Choice[]; suggested?: Choice }
export interface Merged { project: Project; conflicts: MergeConflict[]; notes: string[] }

type Item = Autoloop | StaticLook
type Position = VenueInfo['positions'][number]
type Cue = VenueInfo['attributeCues'][number]
type Shared = Position | Cue

const by = <T,>(list: T[], key: (x: T) => string | number) => new Map(list.map((x) => [key(x), x] as const))
const sorted = <T,>(list: T[], key: (x: T) => string) => [...list].sort((a, b) => (key(a) < key(b) ? -1 : 1))

const loopBody = ({ lengthBeats, main, tracks }: Autoloop) => ({ lengthBeats, main, tracks })
const lookBody = (l: StaticLook) => l.fixtures

type Tree = { [key: string]: Tree | [unknown] }
const isTree = (x: unknown): x is Tree => !!x && typeof x === 'object' && !Array.isArray(x)
const CLASH = Symbol('clash')
/** Takes every part from the side that changed it. A part, boxed as [value], is never mixed itself. */
function weave(b: Tree | [unknown] | undefined, m: Tree | [unknown] | undefined, t: Tree | [unknown] | undefined): Tree | [unknown] | undefined | typeof CLASH {
  if (same([m], [t]) || same([b], [m])) return t
  if (same([b], [t])) return m
  if (!isTree(b) || !isTree(m) || !isTree(t)) return CLASH
  const out: Tree = {}
  for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
    const v = weave(b[k], m[k], t[k])
    if (v === CLASH) return CLASH
    if (v !== undefined) out[k] = v
  }
  return out
}
const box = (o: object): Tree => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, [v]]))
const unbox = (t: Tree) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (v as [unknown])[0]]))
const keyed = <T,>(list: T[], key: (x: T) => string, tree: (x: T) => Tree | [unknown]): Tree | undefined => (new Set(list.map(key)).size === list.length ? Object.fromEntries(list.map((x) => [key(x), tree(x)])) : undefined)

/** How each kind of thing falls into parts that can be edited apart from each other. `split` gives nothing when it cannot be told. */
interface Parts<T> { /** When this differs, the thing is taken as one whole. */ whole?: (x: T) => unknown; /** Into the form an export gives back, or it would count as not exported for ever. */ tidy?: (x: T, venue: VenueInfo) => T; split: (x: T) => Tree | undefined; join: (t: Tree) => Partial<T> }
const loopParts: Parts<Autoloop> = {
  whole: (l) => l.lengthBeats, tidy: normaliseLoop,
  split: (l) => { const tracks = keyed(l.tracks, (x) => x.fixture, ({ fixture: _f, ...x }) => box(x)); return tracks && { main: box(l.main), tracks } },
  join: (t) => ({ main: unbox(t.main as Tree), tracks: Object.entries(t.tracks as Tree).map(([fixture, x]) => ({ fixture, ...unbox(x as Tree) })) }),
}
const lookParts: Parts<StaticLook> = {
  tidy: normaliseLook,
  split: (l) => keyed(l.fixtures, (x) => x.fixture, ({ fixture: _f, attributes, ...x }) => ({ values: box(x), attributes: box(attributes ?? {}) })),
  join: (t) => ({ fixtures: Object.entries(t).map(([fixture, x]) => { const { values, attributes } = x as { values: Tree; attributes: Tree }; return { fixture, ...unbox(values), ...(Object.keys(attributes).length ? { attributes: unbox(attributes) as Record<string, number> } : {}) } }) }),
}
const positionParts: Parts<Position> = { split: (p) => keyed(p.aim, (a) => a.fixture, (a) => [a]), join: (t) => ({ aim: Object.values(unbox(t)) as Position['aim'] }) }
const cueParts: Parts<Cue> = { split: (c) => keyed(c.settings, (s) => `${s.fixture} ${s.attribute}`, (s) => [s]), join: (t) => ({ settings: Object.values(unbox(t)) as Cue['settings'] }) }

/**
 * Which loop or look is which, as id in `other` to id in `base`. SoundSwitch gives them no lasting id, and moves them to other slots
 * when banks are reordered, so content and name decide first and the slot last.
 */
function pairUp<T extends Item>(base: T[], other: T[], body: (x: T) => unknown): Map<string, string> {
  const pairs = new Map<string, string>(), texts = new Map<T, string>([...base, ...other].map((x) => [x, stable(body(x))])), done = new Set<T>()
  const match = (key: (x: T) => string, unique: boolean) => {
    const open = new Map<string, T[]>(), left = other.filter((x) => !pairs.has(x.id)), count = new Map<string, number>()
    for (const b of base) if (!done.has(b)) open.set(key(b), [...(open.get(key(b)) ?? []), b])
    for (const x of left) count.set(key(x), (count.get(key(x)) ?? 0) + 1)
    for (const x of left) { const found = open.get(key(x)); if (!found?.length || (unique && (found.length > 1 || count.get(key(x))! > 1))) continue; const b = found.shift()!; pairs.set(x.id, b.id); done.add(b) }
  }
  match((x) => `${x.slot} ${x.name} ${texts.get(x)}`, false)
  match((x) => `${x.name} ${texts.get(x)}`, false)
  match((x) => `${x.slot} ${x.name}`, false)
  match((x) => `${x.slot} ${texts.get(x)}`, false)
  match((x) => texts.get(x)!, true)
  match((x) => x.name, true)
  match((x) => String(x.slot), false)
  return pairs
}

/** `other` with the ids `base` uses for the same loops and looks, so both can be compared. */
export function aligned(base: Project, other: Project): Project {
  const rename = <T extends Item>(b: T[], o: T[], body: (x: T) => unknown, homes: [((x: T) => unknown), ((x: T) => unknown)] = [() => 0, () => 0]) => {
    const pairs = new Map([...new Set(o.map(homes[1]))].flatMap((h) => [...pairUp(b.filter((x) => homes[0](x) === h), o.filter((x) => homes[1](x) === h), body)])), taken = new Set(b.map((x) => x.id))
    return new Map(o.map((x) => [x.id, pairs.get(x.id) ?? (taken.has(x.id) ? `${x.id}-new` : x.id)]))
  }
  const loops = rename(base.autoloops, other.autoloops, loopBody), looks = rename(base.staticLooks, other.staticLooks, lookBody, [(l) => venueOf(base.venue, l).id, (l) => venueOf(other.venue, l).id])
  return {
    ...other, autoloops: other.autoloops.map((l) => ({ ...l, id: loops.get(l.id)! })), staticLooks: other.staticLooks.map((l) => ({ ...l, id: looks.get(l.id)! })),
    banks: { ...other.banks, banks: other.banks.banks.map((b) => ({ ...b, loops: b.loops.map((id) => loops.get(id)!) })) },
  }
}
/** The same show, wherever its loops and looks are stored. */
export const sameShow = (base: Project, other: Project) => {
  const plain = (p: Project) => { const list = <T extends Item>(l: T[]) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ slot: _s, ...x }) => x); return { ...p, autoloops: list(p.autoloops), staticLooks: p.staticLooks } }
  return same(plain(base), plain(aligned(base, other)))
}

/**
 * Combines the work done here with the changes made in SoundSwitch since both were last the same (`base`).
 * What only one side changed is taken from that side, also within one loop, look, position or cue: the colours of one light there and the main cues here.
 * What both changed is a conflict, settled by `choices`, or by the suggestion that loses nothing. When there is no room for that, the user has to choose.
 * Positions and cues are matched by their id, loops and looks by what they are.
 */
export function mergeProjects(base: Project, mine: Project, theirs: Project, choices: Record<string, Choice> = {}, nextRow: (venue: string) => number | undefined = () => undefined): Merged {
  const conflicts: MergeConflict[] = [], notes: string[] = [], regrouped = mergeGroups(base, mine, theirs, nextRow, notes)
  ;({ base, mine, theirs } = regrouped)
  const fixtures = by(theirs.venue.fixtures, (f) => f.id), before = by(base.venue.fixtures, (f) => f.id)
  /** Same id but another model: what was programmed for the old one means nothing on it. */
  const groups = new Set(theirs.venue.groups?.map((g) => g.id))
  const kept = (id: string) => { if (groups.has(id)) return true; const f = fixtures.get(id); return !!f && (!before.has(id) || before.get(id)!.profile === f.profile) }
  const dropped = (name: string, n: number) => { if (n) notes.push(`"${name}": what it did on lights that were removed or replaced in SoundSwitch was left out`) }

  const texts = new Map<object, string>()
  /** Slots still free for copies when everything else stays, whatever is chosen, so the choices offered hold until the import. Below 0 not even that fits. */
  let room = Infinity
  /** Both versions in one, when they changed different parts of it. */
  const combine = <T extends object>(b: T, m: T, t: T, parts: Parts<T>, fits: (x: T) => T): T | undefined => {
    if (parts.whole && !(same(parts.whole(b), parts.whole(m)) && same(parts.whole(b), parts.whole(t)))) return undefined
    const n = notes.length, old = parts.split(fits(b))
    notes.length = n // what the old version did on lights that are gone is no news
    const mine = parts.split(fits(m)), now = parts.split(t), all = old && mine && now ? weave(old, mine, now) : CLASH
    if (all === CLASH) { notes.length = n; return undefined }
    const out = { ...t, ...parts.join(all as Tree) }
    return parts.tidy ? parts.tidy(out, theirs.venue) : out
  }
  /** The result of one item, or both versions. `body` is what counts as its content, without name and ids. */
  const settle = <T extends { id: string; name: string }>(type: MergeConflict['type'], key: string, b: T | undefined, m: T | undefined, t: T | undefined, body: (x: T) => unknown, parts: Parts<T>, fits: (x: T) => T): { main?: T; from?: 'mine' | 'theirs'; copy?: T } => {
    const text = (x: T) => { let s = texts.get(x); if (s === undefined) texts.set(x, (s = stable(body(x)))); return s }
    const eq = (x?: T, y?: T) => (!x || !y ? x === y : x.name === y.name && text(x) === text(y))
    const pick = (x: T | undefined, from: 'mine' | 'theirs') => (x ? { main: x, from } : {})
    if (eq(b, t)) return pick(m, 'mine')
    if (eq(b, m) || eq(m, t)) return pick(t, 'theirs')
    if (!b) return { ...pick(t, 'theirs'), ...(m ? { copy: m } : {}) }
    if (m && t) {
      const names = [m.name !== b.name, t.name !== b.name], bodies = [text(m) !== text(b), text(t) !== text(b)]
      const name = names[0] ? m.name : t.name
      if (!(names[0] && names[1] && m.name !== t.name)) {
        if (!(bodies[0] && bodies[1] && text(m) !== text(t))) { const from = bodies[0] ? 'mine' : 'theirs'; return { main: { ...(from === 'mine' ? m : t), name }, from } }
        const all = combine(b, m, t, parts, fits)
        if (all) { notes.push(`"${name}" was changed on both sides, in different parts, so both changes were kept`); return { main: { ...all, name }, from: 'theirs' } }
      }
    }
    const what = (x: T | undefined) => (!x ? 'deleted' : x.name === b.name ? 'changed' : text(x) === text(b) ? `renamed to "${x.name}"` : `changed and renamed to "${x.name}"`)
    const tight = m && t ? room < 1 : room < 0
    if (m && t ? !tight : tight) room += m && t ? -1 : 1
    const c: MergeConflict = { key, type, name: b.name, mine: what(m), soundSwitch: what(t), choices: m && t && !tight ? ['both', 'mine', 'soundswitch'] : tight && !(m && t) ? [m ? 'soundswitch' : 'mine'] : ['mine', 'soundswitch'], ...(tight ? {} : { suggested: m && t ? 'both' : m ? 'mine' : 'soundswitch' }) }
    conflicts.push(c)
    // Until the user has chosen, the result only has to fit: my version, or without the thing one side deleted.
    const wanted = choices[key], choice = wanted && c.choices.includes(wanted) ? wanted : c.suggested ?? (m && !t ? 'soundswitch' : 'mine')
    if (choice === 'both') return { ...pick(t, 'theirs'), copy: m! }
    return choice === 'mine' ? pick(m, 'mine') : pick(t, 'theirs')
  }
  const copyName = (name: string) => `${name.slice(0, 51)} (my version)`

  // Positions and attribute cues
  const cueFits = (c: Cue): Cue => {
    const settings = c.settings.filter((s) => kept(s.fixture))
    dropped(c.name, c.settings.length - settings.length)
    return { ...c, settings }
  }
  const movers = theirs.venue.fixtures.filter((f) => f.capabilities.position)
  const positionFits = (p: Position): Position => {
    const known = theirs.venue.positions.find((x) => x.id === p.id) ?? theirs.venue.positions[0]
    // Only in venues it is used in: one made for the club has nothing to say about the bar.
    const here = (f: { venue?: string }) => !theirs.venue.venues || movers.some((o) => o.venue === f.venue && p.aim.some((a) => a.fixture === o.id))
    const added = movers.filter((f) => here(f) && !p.aim.some((a) => a.fixture === f.id))
    if (added.length) notes.push(`Position "${p.name}": check where ${added.map((f) => f.name).join(' and ')} should point; it is new in SoundSwitch`)
    const aim = p.aim.filter((a) => movers.some((f) => f.id === a.fixture))
    return { ...p, aim: [...aim, ...added.map((f) => known?.aim.find((a) => a.fixture === f.id) ?? { fixture: f.id, pan: 50, tilt: 50 })] }
  }
  const contextOf = { positions: { ...mine.context.positions }, attributeCues: { ...mine.context.attributeCues }, ...(mine.context.eventColours ? { eventColours: { ...mine.context.eventColours } } : {}) }
  const shared = <T extends Shared>(type: 'position' | 'attribute cue', key: 'positions' | 'attributeCues', lists: [T[], T[], T[]], body: (x: T) => unknown, parts: Parts<T>, fits: (x: T) => T): T[] => {
    const [b, m, t] = lists.map((l) => by(l, (x) => x.id)) as [Map<string | number, T>, Map<string | number, T>, Map<string | number, T>]
    return [...new Set([...t.keys(), ...m.keys()])].flatMap((id) => {
      const r = settle(type, `${type}:${id}`, b.get(id), m.get(id), t.get(id), body, parts, fits), out: T[] = []
      if (r.main) out.push(r.from === 'mine' ? fits(r.main) : r.main)
      if (r.copy) {
        const next = randomUUID().toUpperCase()
        out.push({ ...fits(r.copy), id: next, name: copyName(r.copy.name) })
        if (contextOf[key][id]) contextOf[key][next] = contextOf[key][id]
        if (contextOf.eventColours?.[id]) contextOf.eventColours[next] = contextOf.eventColours[id]
      }
      return out
    })
  }
  const positions = shared<Position>('position', 'positions', [base.venue.positions, mine.venue.positions, theirs.venue.positions], (p) => sorted(p.aim, (a) => a.fixture), positionParts, positionFits)
  const attributeCues = shared<Cue>('attribute cue', 'attributeCues', [base.venue.attributeCues, mine.venue.attributeCues, theirs.venue.attributeCues], (c) => sorted(c.settings, (s) => `${s.fixture} ${s.attribute}`), cueParts, cueFits)

  // Loops and looks. `ids` follows each of my items to its id in the result, for the banks and references.
  const ids = new Map<string, string>(), was = new Map<string, string>(), taken = new Set<string>()
  const copies: { id: string; after: string }[] = []
  const slotted = <T extends Item>(type: 'autoloop' | 'static look', max: number, lists: [T[], T[], T[]], body: (x: T) => unknown, parts: Parts<T>, fits: (x: T) => T): T[] => {
    const [base, mine, theirs] = lists, m = pairUp(base, mine, body), t = pairUp(base, theirs, body), slots = new Set(theirs.map((x) => x.slot))
    const inMine = new Map(mine.flatMap((x) => (m.has(x.id) ? [[m.get(x.id)!, x] as const] : []))), inTheirs = new Map(theirs.flatMap((x) => (t.has(x.id) ? [[t.get(x.id)!, x] as const] : [])))
    const out: T[] = [], extra: { item: T; copyOf?: string }[] = [], moved = new Map<T, number>()
    const add = (x: T) => { out.push(x); taken.add(x.id) }
    const created = theirs.filter((x) => !t.has(x.id))
    for (const x of created) add(x)
    for (const x of mine) if (!m.has(x.id)) {
      const twin = created.find((o) => o.name === x.name && same(body(o), body(x)) && ![...ids.values()].includes(o.id))
      if (twin) ids.set(x.id, twin.id); else extra.push({ item: x })
    }
    const text = (x: T) => stable([x.name, body(x)]), stays = (b: T) => { const x = inMine.get(b.id), there = inTheirs.get(b.id); return x && there ? true : !!(x ?? there) && text((x ?? there)!) !== text(b) }
    room = max - created.length - extra.length - base.filter(stays).length
    for (const b of base) {
      const x = inMine.get(b.id), there = inTheirs.get(b.id), r = settle(type, `${type}:${b.id}`, b, x, there, body, parts, fits)
      if (r.main && !there) extra.push({ item: r.main })
      else if (r.main) {
        // SoundSwitch's own id and slot are used wherever it has the item, so its hidden data is found again when exporting.
        const { id, slot } = there!, about = x?.about && !r.copy ? { about: x.about } : {}
        const next = { ...(r.from === 'mine' ? fits(r.main) : r.main), id, slot, ...about }
        add(next); was.set(b.id, id)
        if (type === 'static look' && x && x.slot !== b.slot && slot === b.slot && x.slot <= max) moved.set(next, x.slot)
        if (x && !r.copy) ids.set(x.id, id)
      }
      if (r.copy) extra.push({ item: r.copy, copyOf: there!.id })
    }
    if (type === 'static look') {
      // The place of a look is its slot. One moved only here keeps its new one, unless something in SoundSwitch is there now.
      const used = new Set(out.filter((x) => !moved.has(x)).map((x) => x.slot)), late: T[] = []
      for (const [x, slot] of moved) if (used.has(slot)) late.push(x); else used.add(x.slot = slot)
      for (const x of late) {
        if (used.has(x.slot)) x.slot = Array.from({ length: max }, (_, i) => i + 1).find((s) => !used.has(s))!
        used.add(x.slot)
        notes.push(`"${x.name}" was placed in slot ${x.slot}, because the slot you moved it to is used in SoundSwitch now`)
      }
      slots.clear()
    }
    for (const { item, copyOf } of extra) {
      const used = new Set(out.map((x) => x.slot)), free = !used.has(item.slot) && !slots.has(item.slot) ? item.slot : Array.from({ length: max }, (_, i) => i + 1).find((s) => !used.has(s) && !extra.some((e) => e.item !== item && e.item.slot === s)) ?? Array.from({ length: max }, (_, i) => i + 1).find((s) => !used.has(s))
      if (free === undefined) throw new Error(`All ${max} ${type} slots are used, so "${item.name}" does not fit next to what is new in SoundSwitch. Delete one that you do not need first, here or in SoundSwitch.`)
      const stem = copyOf ? `${item.id}-mine` : item.id
      let id = stem
      for (let n = 2; taken.has(id) || theirs.some((x) => x.id === id); n++) id = `${stem}-${n}`
      ids.set(item.id, id)
      if (copyOf) copies.push({ id, after: copyOf })
      else if (m.has(item.id)) was.set(m.get(item.id)!, id)
      add({ ...fits(item), id, slot: free, name: copyOf ? copyName(item.name) : item.name })
    }
    return out.sort((x, y) => x.slot - y.slot)
  }
  const autoloops = slotted<Autoloop>('autoloop', Math.min(LOOP_SLOTS, theirs.banks.banks.length * LOOPS_PER_BANK), [base.autoloops, mine.autoloops, theirs.autoloops], loopBody, loopParts, (l) => {
    const tracks = l.tracks.filter((x) => kept(x.fixture)); dropped(l.name, l.tracks.length - tracks.length); return { ...l, tracks }
  })
  // Each venue has looks and slots of its own.
  const looksIn = (p: Project, venue: string) => p.staticLooks.filter((l) => venueOf(p.venue, l).id === venue)
  const staticLooks = venuesOf(theirs.venue).flatMap((v) => slotted<StaticLook>('static look', v.lookSlots, [looksIn(base, v.id), looksIn(mine, v.id), looksIn(theirs, v.id)], lookBody, lookParts, (l) => {
    const left = l.fixtures.filter((x) => kept(x.fixture)); dropped(l.name, l.fixtures.length - left.length); return { ...l, fixtures: left }
  }).map(({ venue: _v, ...l }): StaticLook => (theirs.venue.venues ? { ...l, venue: v.id } : l))).sort((a, b) => a.slot - b.slot)
  for (const v of venuesOf(mine.venue)) { const n = looksIn(mine, v.id).length; if (n && !venuesOf(theirs.venue).some((x) => x.id === v.id)) notes.push(`The venue "${v.name}" was removed in SoundSwitch, so its ${n} static look${n > 1 ? 's were' : ' was'} left out`) }

  // A position or cue deleted on one side stays when a loop or look from the other side still uses it.
  const restore = <T extends Shared>(list: T[], used: Set<string>, all: T[], fits: (x: T) => T) => {
    for (const id of used) if (!list.some((x) => x.id === id)) { const x = all.find((o) => o.id === id); if (x) { list.push(fits(x)); notes.push(`"${x.name}" was deleted on one side but is still used, so it was kept`) } }
  }
  restore(positions, new Set([...autoloops.flatMap((l) => placesIn(l).map((p) => p.position)), ...staticLooks.flatMap((l) => l.fixtures.flatMap((f) => (f.position ? [f.position] : [])))]), [...theirs.venue.positions, ...mine.venue.positions, ...base.venue.positions], positionFits)
  restore(attributeCues, new Set(autoloops.flatMap((l) => l.main.cues?.map((c) => c.cue) ?? [])), [...theirs.venue.attributeCues, ...mine.venue.attributeCues, ...base.venue.attributeCues], cueFits)

  return { project: { venue: { ...theirs.venue, positions, attributeCues }, banks: mergeBanks(base, mine, theirs, autoloops, ids, was, copies, notes), autoloops, staticLooks, context: { ...mine.context, ...contextOf }, ...(mine.memory ? { memory: Object.fromEntries(Object.entries(mine.memory).map(([id, m]) => [ids.get(id) ?? id, m])) } : {}) }, conflicts, notes: [...new Set(notes)] }
}

function mergeBanks(base: Project, mine: Project, theirs: Project, loops: Autoloop[], ids: Map<string, string>, was: Map<string, string>, copies: { id: string; after: string }[], notes: string[]): Project['banks'] {
  const lists = (p: Project, name: (id: string) => string | undefined) => new Map(p.banks.banks.map((b) => [b.number, b.loops.flatMap((id) => name(id) ?? [])]))
  const m = lists(mine, (id) => ids.get(id)), t = lists(theirs, (id) => id), b = lists(base, (id) => was.get(id))
  const bankOf = (l: Map<number, string[]>, id: string) => [...l].find(([, list]) => list.includes(id))?.[0]
  const fallback = theirs.banks.banks[0]!.number, extra = new Set(copies.map((c) => c.id))
  const home = new Map(loops.map(({ id }) => {
    const [x, y, z] = [bankOf(m, id), bankOf(t, id), bankOf(b, id)], at = x !== undefined && (y === undefined || (x !== z && y === z)) ? x : y
    return [id, at !== undefined && t.has(at) ? at : fallback]
  }))
  const moved = (x: string[], y: string[]) => !same(x.filter((id) => y.includes(id)), y.filter((id) => x.includes(id)))
  const banks = theirs.banks.banks.map((bank) => {
    const n = bank.number, tl = t.get(n)!, ml = m.get(n) ?? [], bl = b.get(n) ?? [], mineFirst = moved(ml, bl) && !moved(tl, bl)
    const [first, second] = mineFirst ? [ml, tl] : [tl, ml], here = (id: string) => home.get(id) === n && !extra.has(id), out = first.filter(here)
    second.forEach((id, i) => { if (here(id) && !out.includes(id)) { const prev = second.slice(0, i).reverse().find((x) => out.includes(x)); out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, id) } })
    for (const c of copies) if (home.get(c.id) === n) { const at = out.indexOf(c.after); out.splice(at < 0 ? out.length : at + 1, 0, c.id) }
    for (const [id, at] of home) if (at === n && !out.includes(id)) out.push(id)
    const old = base.banks.banks.find((x) => x.number === n)?.name, my = mine.banks.banks.find((x) => x.number === n)?.name
    if (my !== undefined && my !== old && bank.name !== old && my !== bank.name) notes.push(`Bank ${n} was renamed on both sides; it is called "${bank.name}", as in SoundSwitch`)
    return { number: n, name: my !== undefined && my !== old && bank.name === old ? my : bank.name, loops: out }
  })
  for (const bank of banks) while (bank.loops.length > LOOPS_PER_BANK) {
    const room = banks.find((x) => x.loops.length < LOOPS_PER_BANK), id = [...bank.loops].reverse().find((x) => !t.get(bank.number)!.includes(x)) ?? bank.loops.at(-1)!
    if (!room) throw new Error('All banks are full, so the loops from both sides do not fit. Delete some here first.')
    bank.loops = bank.loops.filter((x) => x !== id); room.loops.push(id)
    notes.push(`"${loops.find((l) => l.id === id)!.name}" was placed in ${room.name}, because ${bank.name} is full`)
  }
  return { ...theirs.banks, banks }
}

/**
 * Groups from both sides. Each light goes where the side that moved it put it, and SoundSwitch's word counts when both did.
 * Returns the three versions with these groups settled: mine with its new groups under numbers that are still free there, and none with tracks of a group that was deleted here.
 */
function mergeGroups(base: Project, mine: Project, theirs: Project, nextRow: (venue: string) => number | undefined, notes: string[]): { base: Project; mine: Project; theirs: Project } {
  const list = (p: Project) => p.venue.groups ?? [], has = (p: Project, id: string) => list(p).some((g) => g.id === id)
  if (same(list(base), list(mine))) return { base, mine, theirs }
  const renamed = new Map<string, string>(), out: FixtureGroup[] = list(theirs).filter((g) => !has(base, g.id) || has(mine, g.id)).map((g) => ({ ...g, members: [] as string[] }))
  for (const g of out) { const b = list(base).find((x) => x.id === g.id), m = list(mine).find((x) => x.id === g.id); if (b && m && m.name !== b.name) g.name = m.name }
  for (const g of list(mine)) if (!has(base, g.id) && venuesOf(theirs.venue).some((v) => v.id === venueOf(mine.venue, g).id)) {
    const home = venueOf(theirs.venue, { venue: venueOf(mine.venue, g).id }), id = newGroupId({ ...theirs.venue, groups: [...list(theirs), ...out] }, home.id, nextRow(home.id))
    renamed.set(g.id, id)
    out.push({ id, name: g.name, ...(theirs.venue.venues ? { venue: home.id } : {}), members: [] })
  }
  const known = (id: string | undefined) => out.some((g) => g.id === id), own = new Map([...renamed].map(([a, b]) => [b, a]))
  /** The nearest group around it that is still there. */
  const above = (p: Project, id: string, name = (x: string) => x) => groupsOf(p.venue, id).map((g) => name(g.id)).find(known)
  const place = new Map<string, string | undefined>()
  for (const { id } of [...theirs.venue.fixtures, ...out]) {
    const made = own.get(id), t = above(theirs, id), here = made !== undefined || has(mine, id) || mine.venue.fixtures.some((f) => f.id === id)
    const moved = made !== undefined || (here && parentOf(mine.venue, id)?.id !== parentOf(base.venue, id)?.id && parentOf(theirs.venue, id)?.id === parentOf(base.venue, id)?.id)
    place.set(id, moved ? above(mine, made ?? id, (x) => renamed.get(x) ?? x) : t)
  }
  for (const { id } of out) { const seen = new Set([id]); for (let at = place.get(id); at; at = place.get(at)) { if (seen.has(at)) { place.set(id, undefined); break } seen.add(at) } }
  const order = [...list(theirs), ...list(mine)].flatMap((g) => g.members.map((id) => renamed.get(id) ?? id)), rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i }
  for (const g of out) g.members = [...place].filter(([, to]) => to === g.id).map(([id]) => id).sort((a, b) => rank(a) - rank(b))
  for (let empty; (empty = out.find((g) => !g.members.length && list(theirs).find((x) => x.id === g.id)?.members.length !== 0)); ) {
    notes.push(`Group "${empty.name}" was left out, because no light is in it any more`)
    out.splice(out.indexOf(empty), 1)
    for (const g of out) g.members = g.members.filter((id) => id !== empty!.id)
  }
  const left = (p: Project, name = (x: string) => x) => p.autoloops.map((l) => (l.tracks.some((t) => has(p, t.fixture)) ? { ...l, tracks: l.tracks.map((t) => ({ ...t, fixture: name(t.fixture) })).filter((t) => !t.fixture.startsWith('gr-') || known(t.fixture) || !has(theirs, t.fixture)) } : l))
  const venue = structuredClone(theirs.venue)
  setGroups(venue, out)
  return { base: { ...base, autoloops: left(base) }, mine: { ...mine, autoloops: left(mine, (x) => renamed.get(x) ?? x) }, theirs: { ...theirs, venue, autoloops: left(theirs) } }
}

/** What happened in SoundSwitch to the lights and their groups. */
export function fixtureChanges(before: VenueInfo, after: VenueInfo): string[] {
  const many = !!(before.venues ?? after.venues), at = (f: VenueInfo['fixtures'][number]) => `DMX ${f.dmx.start}${many ? ` in ${venueOf(before.fixtures.includes(f) ? before : after, f).name}` : ''}`, out: string[] = []
  const was = venuesOf(before), now = venuesOf(after)
  for (const v of was) { const x = now.find((o) => o.id === v.id); if (!x) out.push(`Venue "${v.name}" removed`); else if (x.name !== v.name) out.push(`Venue "${v.name}" renamed to "${x.name}"`) }
  for (const v of now) if (!was.some((x) => x.id === v.id)) out.push(`Venue "${v.name}" added`)
  for (const f of before.fixtures) {
    const now = after.fixtures.find((x) => x.id === f.id)
    if (!now) out.push(`${f.name} (${at(f)}) removed`)
    else if (now.profile !== f.profile) out.push(`${f.name} (${at(f)}) replaced by ${now.name} (${at(now)})`)
    else if (now.dmx.start !== f.dmx.start) out.push(`${now.name} moved from ${at(f)} to ${at(now)}`)
    else if (!same({ ...now, venue: 0 }, { ...f, venue: 0 })) out.push(`${now.name} (${at(now)}) changed`)
  }
  for (const f of after.fixtures) if (!before.fixtures.some((x) => x.id === f.id)) out.push(`${f.name} (${at(f)}) added`)
  for (const g of before.groups ?? []) {
    const now = after.groups?.find((x) => x.id === g.id)
    if (!now) out.push(`Group "${g.name}" removed`)
    else if (now.name !== g.name) out.push(`Group "${g.name}" renamed to "${now.name}"`)
    else if (!same(membersOf(before, g).map((f) => f.id), membersOf(after, now).map((f) => f.id))) out.push(`Group "${g.name}" has other lights in it`)
  }
  for (const g of after.groups ?? []) if (!before.groups?.some((x) => x.id === g.id)) out.push(`Group "${g.name}" added`)
  return out
}
