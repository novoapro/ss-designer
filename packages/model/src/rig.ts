import type { Fixture, FixtureGroup, Project, VenueInfo, VenueName } from './schema.ts'

/**
 * Venues and groups. One project can hold several venues, each with its own lights and static looks; loops, positions and cues are shared.
 * A group is a set of lights, and has a track of its own in every loop.
 */
type Rig = Pick<VenueInfo, 'fixtures'> & Partial<Pick<VenueInfo, 'id' | 'name' | 'lookSlots' | 'groups' | 'venues'>>

/** Every venue, the main one first. A project with one venue does not list it. */
export const venuesOf = (v: Rig): VenueName[] => v.venues ?? [{ id: v.id ?? '', name: v.name ?? '', lookSlots: v.lookSlots ?? 0 }]
export const venueOf = (v: Rig, item: { venue?: string | undefined }): VenueName => { const all = venuesOf(v); return all.find((x) => x.id === item.venue) ?? all[0]! }
/** By its id or its name. */
export const findVenue = (v: Rig, ref: string) => venuesOf(v).find((x) => x.id === ref) ?? venuesOf(v).find((x) => x.name.trim().toLowerCase() === ref.trim().toLowerCase())

/** Whether two lights are the same kind of light, in the same mode, so what is set on one means the same on the other. Parts of one light differ in what they can do. */
export const alike = (a: Fixture, b: Fixture) => { const kind = (f: Fixture) => JSON.stringify([f.manufacturer, f.profile, f.dmx.channels, f.capabilities, f.wheelColours, f.colourExtras?.map((x) => x.part), f.attributes.map((x) => x.name)]); return a === b || kind(a) === kind(b) }

/** The lights in a group, also those in groups inside it. */
export function membersOf(v: Rig, group: FixtureGroup, seen = new Set<string>()): Fixture[] {
  if (seen.has(group.id)) return []
  seen.add(group.id)
  return group.members.flatMap((id) => { const inner = v.groups?.find((g) => g.id === id); return inner ? membersOf(v, inner, seen) : v.fixtures.filter((f) => f.id === id) })
}
/** The groups a light is in, the nearest first. SoundSwitch asks them in this order for what the light's own track does not say. */
export function groupsOf(v: Rig, id: string): FixtureGroup[] {
  const out: FixtureGroup[] = []
  for (let at = v.groups?.find((g) => g.members.includes(id)); at && !out.includes(at); at = v.groups?.find((g) => g.members.includes(out.at(-1)!.id))) out.push(at)
  return out
}

/** What a fixture or group is directly in. */
export const parentOf = (v: Rig, id: string) => v.groups?.find((g) => g.members.includes(id))
/** Whether a group is one light with several parts, which stay together. */
export const isOneLight = (v: Rig, id: string) => { const g = v.groups?.find((x) => x.id === id); return !!g && g.members.length > 0 && g.members.every((m) => v.fixtures.find((f) => f.id === m)?.parts === g.members.length) }
/** The number at the end of an id, which SoundSwitch counts per venue for lights and groups together. */
export const rowOf = (id: string) => Number(id.split('-').at(-1))
/** The id of a group that is new in a venue. `next` is the first number SoundSwitch has never used there. */
export function newGroupId(v: Rig, venue: string, next = 0): string {
  const home = venueOf(v, { venue }), here = (x: { id: string; venue?: string | undefined }) => (!v.venues || x.venue === home.id ? [rowOf(x.id) + 1] : [])
  return `gr-${home.tag ? `${home.tag}-` : ''}${Math.max(1, next, ...v.fixtures.flatMap(here), ...(v.groups ?? []).flatMap(here))}`
}
/** Gives the venue these groups, in the order of their numbers. None at all is not written down. */
export function setGroups(v: VenueInfo, groups: FixtureGroup[]): void {
  if (groups.length) v.groups = [...groups].sort((a, b) => venuesOf(v).findIndex((x) => x.id === a.venue) - venuesOf(v).findIndex((x) => x.id === b.venue) || rowOf(a.id) - rowOf(b.id))
  else delete v.groups
}

/** What can have a track in a loop: a light, or a group. A group can do what any of its lights can. */
export type Target = Pick<Fixture, 'id' | 'name' | 'capabilities' | 'wheelColours' | 'colourExtras' | 'venue'> & { members?: Fixture[] }
/** Whether a colour does anything on it. A light can have only white, amber or UV. */
export const takesColour = (t: Pick<Fixture, 'capabilities' | 'colourExtras'>) => t.capabilities.colour !== 'none' || !!t.colourExtras?.length
export function targetsOf(v: Rig): Target[] {
  const groups = (v.groups ?? []).map((g): Target => {
    const members = membersOf(v, g), can = members.map((f) => f.capabilities), some = (k: 'dimmer' | 'strobe' | 'position') => can.some((c) => c[k])
    const parts = members.flatMap((f) => f.colourExtras ?? []).filter((x, i, l) => l.findIndex((y) => y.part === x.part) === i)
    return { id: g.id, name: g.name, ...(parts.length ? { colourExtras: parts } : {}), ...(g.venue ? { venue: g.venue } : {}), members, capabilities: { colour: can.some((c) => c.colour === 'rgb') ? 'rgb' : can.some((c) => c.colour === 'wheel') ? 'wheel' : 'none', dimmer: some('dimmer'), strobe: some('strobe'), position: some('position') } }
  })
  if (!v.venues) return [...groups, ...v.fixtures]
  return venuesOf(v).flatMap(({ id }) => { const here = (x: Target) => (x.venue ?? id) === id; return [...groups.filter(here), ...v.fixtures.filter(here)] })
}

/** Groups with what is in them, as SoundSwitch shows them. Lights keep the order they have in the venue; a group stands where its first light would. */
export interface Branch { target: Target; inside: Branch[] }
export function treeOf(v: Rig): Branch[] {
  const all = new Map(targetsOf(v).map((t) => [t.id, t])), inner = new Set(v.groups?.flatMap((g) => g.members)), place = new Map(v.fixtures.map((f, i) => [f.id, i]))
  const first = ({ target: t }: Branch) => Math.min(...(t.members ?? [t]).map((f) => place.get(f.id) ?? Infinity))
  const grow = (ids: string[], above: string[]): Branch[] => ids.flatMap((id) => {
    const target = all.get(id)
    return target && !above.includes(id) ? [{ target, inside: grow(v.groups?.find((g) => g.id === id)?.members ?? [], [...above, id]) }] : []
  }).sort((a, b) => first(a) - first(b) || 0)
  return grow([...all.keys()].filter((id) => !inner.has(id)), [])
}
/** The tracks to show when some lights are hidden: a group stays for as long as one of its lights does. */
export const shownIn = (tree: Branch[], hidden: ReadonlySet<string>): string[] => tree.flatMap((b) => ((b.target.members ?? [b.target]).some((f) => !hidden.has(f.id)) ? [b.target.id, ...shownIn(b.inside, hidden)] : []))

/** The project as one venue sees it: its lights, groups and looks. Loops, positions and cues stay whole, so nothing of another venue is lost when they are saved. */
export function inVenue(p: Project, venue: string): Project {
  if (!p.venue.venues) return p
  const { id, name, lookSlots } = venueOf(p.venue, { venue }), here = (x: { venue?: string | undefined }) => x.venue === id
  return { ...p, venue: { ...p.venue, id, name, lookSlots, fixtures: p.venue.fixtures.filter(here), ...(p.venue.groups ? { groups: p.venue.groups.filter(here) } : {}) }, staticLooks: p.staticLooks.filter(here) }
}
