import { same } from './convert.ts'
import { modelKey } from './fixture-type.ts'
import { PARTS, said, type Extra } from './extra.ts'
import { takesColour, targetsOf, venueOf, venuesOf } from './rig.ts'
import { BEATS_PER_BAR, LOOP_BARS, LOOPS_PER_BANK, LOOP_SLOTS, type Autoloop, type Fixture, type Project, type StaticLook, type VenueInfo } from './schema.ts'

export interface Issue { level: 'error' | 'warning'; file: string; path: string; message: string; allowed?: string[] }
/** The imported state. Items still equal to it are trusted and skip the content rules. */
export interface Baseline { venue: VenueInfo; autoloops: Map<string, Autoloop>; staticLooks: Map<string, StaticLook> }

/** Imported loops run up to one beat past either end, so that much is allowed. */
const OVERRUN = 1
const LONG_STROBE = 8, LONG_SMOKE = 16

export function validateProject(p: Project, baseline?: Baseline): Issue[] {
  const issues: Issue[] = []
  const report = (level: Issue['level'], file: string, path: string, message: string, allowed?: string[]) =>
    issues.push({ level, file, path, message, ...(allowed ? { allowed } : {}) })

  const seen = new Map<string, string>()
  const looksOf = venuesOf(p.venue).map((v) => [p.staticLooks.filter((l) => venueOf(p.venue, l).id === v.id), 'static-looks', v.lookSlots] as const)
  for (const [items, dir, max] of [[p.autoloops, 'autoloops', LOOP_SLOTS] as const, ...looksOf]) {
    const slots = new Map<number, string>()
    for (const it of items) {
      const file = `${dir}/${it.id}.json`
      if (seen.has(it.id)) report('error', file, 'id', `id "${it.id}" is already used by ${seen.get(it.id)}`)
      seen.set(it.id, file)
      if (slots.has(it.slot)) report('error', file, 'slot', `slot ${it.slot} is already used by "${slots.get(it.slot)}"`)
      slots.set(it.slot, it.id)
      if (it.slot > max) report('error', file, 'slot', `slot ${it.slot} does not exist; the last slot is ${max}`)
    }
  }
  const placed = new Map<string, number>(), loops = new Set(p.autoloops.map((l) => l.id))
  p.banks.banks.forEach((b, i) => {
    if (b.loops.length > LOOPS_PER_BANK) report('error', 'banks.json', `banks[${i}].loops`, `a bank holds at most ${LOOPS_PER_BANK} loops`)
    b.loops.forEach((id, j) => {
      if (!loops.has(id)) report('error', 'banks.json', `banks[${i}].loops[${j}]`, `there is no loop "${id}"`)
      if (placed.has(id)) report('error', 'banks.json', `banks[${i}].loops[${j}]`, `"${id}" is already in bank ${placed.get(id)}`)
      placed.set(id, b.number)
    })
  })
  for (const l of p.autoloops) if (!placed.has(l.id)) report('error', 'banks.json', 'banks', `loop "${l.id}" is not in any bank`)

  const ids = new Set(p.venue.fixtures.map((f) => f.id))
  const models = new Set(p.venue.fixtures.map(modelKey))
  for (const key of Object.keys(p.context.models)) if (!models.has(key)) report('error', 'context.json', `models.${key}`, `there is no fixture of the model "${key}"`, [...models])
  for (const [key, m] of Object.entries(p.context.models)) {
    const names = p.venue.fixtures.filter((f) => modelKey(f) === key).flatMap((f) => f.attributes.map((x) => x.name))
    // A light can lose a channel in SoundSwitch, so what was said about it must not stop an import.
    for (const c of Object.keys(m.channels ?? {})) if (names.length && !names.includes(c)) report('warning', 'context.json', `models.${key}.channels.${c}`, `this model has no attribute "${c}"`, [...new Set(names)])
  }
  for (const [v, r] of Object.entries(p.context.rooms ?? {})) for (const o of r.objects) for (const id of o.holds ?? []) if (!ids.has(id)) report('warning', 'context.json', `rooms.${v}.objects.${o.id}.holds`, `there is no fixture "${id}"`, [...ids])
  for (const [v, r] of Object.entries(p.context.rooms ?? {})) for (const o of r.objects) for (const [id, host] of Object.entries(o.shares ?? {})) if (!o.holds?.includes(id) || !o.holds.includes(host)) report('warning', 'context.json', `rooms.${v}.objects.${o.id}.shares.${id}`, `both "${id}" and "${host}" must be in holds, so this does nothing`)
  for (const id of Object.keys(p.context.fixtures)) if (!ids.has(id)) report('error', 'context.json', `fixtures.${id}`, `there is no fixture "${id}"`, [...ids])

  validateVenue(p, baseline?.venue, report)
  // Checked even on untouched loops and looks, because what they point to can be deleted.
  const positions = new Set(p.venue.positions.map((x) => x.id)), cues = new Set(p.venue.attributeCues.map((x) => x.id))
  for (const l of p.autoloops) {
    const file = `autoloops/${l.id}.json`
    l.main.positions?.forEach((q, i) => { if (!positions.has(q.position)) report('error', file, `main.positions[${i}].position`, `there is no position "${q.position}"`, p.venue.positions.map(label)) })
    l.tracks.forEach((t, j) => t.positions?.points.forEach((q, i) => { if (!positions.has(q.position)) report('error', file, `tracks[${j}].positions.points[${i}].position`, `there is no position "${q.position}"`, p.venue.positions.map(label)) }))
    l.main.cues?.forEach((c, i) => { if (!cues.has(c.cue)) report('error', file, `main.cues[${i}].cue`, `there is no attribute cue "${c.cue}"`, p.venue.attributeCues.map(label)) })
  }
  for (const l of p.staticLooks) l.fixtures.forEach((t, i) => { if (t.position && !positions.has(t.position)) report('error', `static-looks/${l.id}.json`, `fixtures[${i}].position`, `there is no position "${t.position}"`, p.venue.positions.map(label)) })

  // Problems an item already had when it was imported never block editing the rest of it.
  const review = <T extends { id: string }>(items: T[], imported: Map<string, T> | undefined, validate: (item: T, p: Project, report: Report) => void) => {
    for (const item of items) {
      const before = imported?.get(item.id)
      if (same(item, before)) continue
      const known = new Set<string>()
      if (before) validate(before, p, (_l, _f, _p, message) => known.add(message))
      validate(item, p, (level, file, path, message, allowed) => { if (!known.has(message)) report(level, file, path, message, allowed) })
    }
  }
  review(p.autoloops, baseline?.autoloops, validateLoop)
  review(p.staticLooks, baseline?.staticLooks, validateLook)
  return issues
}

type Report = (level: Issue['level'], file: string, path: string, message: string, allowed?: string[]) => void

const label = (x: { id: string; name: string }) => `${x.id} (${x.name})`

/** Which of white, amber and UV are asked for but not there. */
function missing(lights: Pick<Fixture, 'colourExtras'>[], asked: (Extra | undefined)[]): string | undefined {
  const none = PARTS.filter((p) => asked.some((e) => e?.[p]) && !lights.some((f) => f.colourExtras?.some((x) => x.part === p))).map((p) => (p === 'uv' ? 'UV' : p))
  return none.length ? none.join(' or ') : undefined
}

function wheelWarning(f: Pick<Fixture, 'name' | 'wheelColours'>, colour: string): string | undefined {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [r, g, b] = rgb(colour) as [number, number, number]
  const best = (f.wheelColours ?? []).map((w) => {
    const [x, y, z] = rgb(w.colour) as [number, number, number]
    return { w, d: Math.hypot(r - x, g - y, b - z) }
  }).sort((a, c) => a.d - c.d)[0]
  return best && best.d > 60 ? `${f.name} has a colour wheel without ${colour}; it will show the nearest colour, probably ${best.w.name} ${best.w.colour}` : undefined
}

function validateVenue(p: Project, before: VenueInfo | undefined, report: Report) {
  const { fixtures, positions, attributeCues } = p.venue
  const movers = fixtures.filter((f) => f.capabilities.position)
  const list = <T extends { id: string; name: string }>(what: string, key: string, items: T[], old: T[] | undefined, inspect: (x: T, was: T | undefined, at: string) => void) => {
    const ids = new Set<string>()
    items.forEach((x, i) => {
      const at = `${key}[${i}]`, was = old?.find((o) => o.id === x.id)
      if (ids.has(x.id)) report('error', 'venue.json', at, `id "${x.id}" is used twice`)
      ids.add(x.id)
      if (same(x, was)) return
      if (items.some((o, j) => j !== i && o.name.toLowerCase() === x.name.toLowerCase())) report('warning', 'venue.json', at, `there is another ${what} called "${x.name}"`)
      inspect(x, was, at)
    })
  }
  list('position', 'positions', positions, before?.positions, (x, was, at) => {
    x.aim.forEach((a, j) => {
      if (!movers.some((f) => f.id === a.fixture)) report('error', 'venue.json', `${at}.aim[${j}]`, `"${a.fixture}" is not a moving head`, movers.map(label))
      if (x.aim.findIndex((o) => o.fixture === a.fixture) !== j) report('error', 'venue.json', `${at}.aim[${j}]`, `${a.fixture} is listed twice`)
    })
    // Heads of a venue this position is not used in are left out, but within a venue it needs all of them.
    const aimed = (aim: { fixture: string }[] | undefined) => new Set(movers.filter((f) => aim?.some((a) => a.fixture === f.id)).map((f) => f.venue)), here = aimed(x.aim), before = aimed(was?.aim)
    const missing = movers.filter((f) => !x.aim.some((a) => a.fixture === f.id) && (was?.aim.some((a) => a.fixture === f.id) || (before.has(f.venue) ? false : here.size ? here.has(f.venue) : !was)))
    if (missing.length) report('error', 'venue.json', `${at}.aim`, `"${x.name}" does not say where ${missing.map((f) => f.id).join(' and ')} should point`)
  })
  list('attribute cue', 'attributeCues', attributeCues, before?.attributeCues, (x, was, at) => {
    if (!x.settings.length) report('warning', 'venue.json', at, `"${x.name}" does not set anything`)
    x.settings.forEach((s, j) => {
      const f = fixtures.find((o) => o.id === s.fixture), path = `${at}.settings[${j}]`
      if (!f) return report('error', 'venue.json', path, `there is no fixture "${s.fixture}"`, fixtures.map(label))
      if (!f.attributes.some((a) => a.name === s.attribute) && !was?.settings.some((o) => o.fixture === s.fixture && o.attribute === s.attribute)) report('error', 'venue.json', path, `${label(f)} has no attribute "${s.attribute}"`, f.attributes.map((a) => a.name))
      if (x.settings.findIndex((o) => o.fixture === s.fixture && o.attribute === s.attribute) !== j) report('error', 'venue.json', path, `${s.fixture} ${s.attribute} is set twice`)
    })
  })
}

function validateLoop(l: Autoloop, p: Project, report: Report) {
  const file = `autoloops/${l.id}.json`
  const err = (path: string, message: string, allowed?: string[]) => report('error', file, path, message, allowed)
  const warn = (path: string, message: string) => report('warning', file, path, message)

  const inside = (path: string, beat: number) => {
    if (beat < -OVERRUN || beat > l.lengthBeats + OVERRUN) err(path, `beat ${beat} is outside the loop (0 to ${l.lengthBeats})`)
  }
  const blocks = (path: string, list: { from: number; to: number }[] = []) => list.forEach((b, i) => {
    inside(`${path}[${i}].from`, b.from); inside(`${path}[${i}].to`, b.to)
    if (b.to <= b.from) err(`${path}[${i}]`, `"to" (${b.to}) must be after "from" (${b.from})`)
    const prev = list[i - 1]
    if (prev && b.from < prev.to) err(`${path}[${i}]`, `starts at beat ${b.from}, before the previous block ends at ${prev.to}; blocks must be in order and not overlap`)
  })
  const points = (path: string, list: { beat: number }[] = []) => list.forEach((q, i) => {
    inside(`${path}[${i}].beat`, q.beat)
    const prev = list[i - 1]
    if (prev && q.beat < prev.beat) err(`${path}[${i}]`, `beat ${q.beat} comes after beat ${prev.beat}; keep entries in time order`)
  })

  if (!LOOP_BARS.includes(l.lengthBeats / BEATS_PER_BAR)) err('lengthBeats', `SoundSwitch has no loops of ${l.lengthBeats / BEATS_PER_BAR} bars`, LOOP_BARS.map((b) => `${b * BEATS_PER_BAR} (${b} bars)`))

  const m = l.main
  points('main.intensity', m.intensity); blocks('main.colour', m.colour); blocks('main.strobe', m.strobe)
  points('main.positions', m.positions); blocks('main.movements', m.movements); points('main.cues', m.cues)
  const first = m.intensity?.[0], last = m.intensity?.at(-1)
  if (first && last && Math.abs(first.percent - last.percent) > 50) warn('main.intensity', `ends at ${last.percent}% but starts at ${first.percent}%, so the loop will jump when it repeats`)
  const ends = (c: NonNullable<typeof m.colour>[number]) => [said(c.start, c.startExtra), said(c.end, c.endExtra)], asks = (list: typeof m.colour) => (list ?? []).flatMap((c) => [c.startExtra, c.endExtra])
  const nowhere = missing(p.venue.fixtures, asks(m.colour))
  if (nowhere) warn('main.colour', `no light here has ${nowhere}, so that does nothing`)
  if (m.colour?.length && ends(m.colour[0]!)[0] !== ends(m.colour.at(-1)!)[1] && m.colour.at(-1)!.to >= l.lengthBeats && ends(m.colour.at(-1)!)[0] !== ends(m.colour.at(-1)!)[1])
    warn('main.colour', 'the last fade does not end on the first colour, so the colour will jump when the loop repeats')

  m.strobe?.forEach((s, i) => {
    if (s.to - s.from > LONG_STROBE) warn(`main.strobe[${i}]`, `strobes for ${s.to - s.from} beats without a break`)
  })
  if (m.strobe?.length) for (const f of p.venue.fixtures) {
    if (p.context.fixtures[f.id]?.noStrobe && f.capabilities.strobe) warn('main.strobe', `the AI Context says ${label(f)} should not strobe, and main strobe affects every fixture`)
  }
  const smoke = new Map<string, number>()
  const flagSmoke = (f: string, to: number, from: number) => { if (to - from > LONG_SMOKE) warn('main.cues', `${f} makes smoke for ${to - from} beats without being switched off`) }
  for (const c of m.cues ?? []) for (const s of p.venue.attributeCues.find((x) => x.id === c.cue)?.settings ?? []) {
    if (!/smoke|shoot|fog|haze/i.test(s.attribute)) continue
    if (s.value > 0 && !smoke.has(s.fixture)) smoke.set(s.fixture, c.beat)
    if (s.value === 0 && smoke.has(s.fixture)) { flagSmoke(s.fixture, c.beat, smoke.get(s.fixture)!); smoke.delete(s.fixture) }
  }
  for (const [f, from] of smoke) flagSmoke(f, Infinity, from)
  const moves = [...(m.movements ?? []), ...l.tracks.flatMap((t) => t.movements ?? [])]
  if (moves.length && !m.positions?.length && !l.tracks.some((t) => t.positions?.points.length)) warn('main.positions', 'movements draw around a position, but this loop never sets one')

  const used = new Set<string>(), targets = targetsOf(p.venue)
  l.tracks.forEach((t, i) => {
    const at = `tracks[${i}]`
    const f = targets.find((x) => x.id === t.fixture)
    if (!f) return err(`${at}.fixture`, `there is no fixture${p.venue.groups ? ' or group' : ''} "${t.fixture}"`, targets.map(label))
    if (used.has(f.id)) err(`${at}.fixture`, `${f.id} already has a track in this loop`)
    used.add(f.id)
    if (t.colour?.length && !takesColour(f)) err(`${at}.colour`, `${label(f)} cannot change colour`)
    if (t.movements?.length && !f.capabilities.position) err(`${at}.movements`, `${label(f)} cannot move`)
    if (t.intensity && !f.capabilities.dimmer) err(`${at}.intensity`, `${label(f)} has no dimmer`)
    if (t.strobe?.length && !f.capabilities.strobe) err(`${at}.strobe`, `${label(f)} has no strobe`)
    if (t.positions && !f.capabilities.position) err(`${at}.positions`, `${label(f)} cannot move`)
    blocks(`${at}.colour`, t.colour); blocks(`${at}.strobe`, t.strobe); blocks(`${at}.movements`, t.movements)
    t.strobe?.forEach((s, j) => { if (s.to - s.from > LONG_STROBE) warn(`${at}.strobe[${j}]`, `strobes for ${s.to - s.from} beats without a break`) })
    if (t.strobe?.length) for (const x of f.members ?? [f]) if (p.context.fixtures[x.id]?.noStrobe && x.capabilities.strobe) warn(`${at}.strobe`, `the AI Context says ${label(x)} should not strobe`)
    if (t.positions) {
      const { active, points: own } = t.positions
      blocks(`${at}.positions.active`, active); points(`${at}.positions.points`, own)
      const lost = own.findIndex((q) => !active.some((r) => q.beat >= r.from && q.beat <= r.to))
      if (lost >= 0) warn(`${at}.positions.points[${lost}]`, 'has no effect because it is outside every "active" range')
      active.forEach((r, j) => { if (!own.some((q) => q.beat >= r.from && q.beat <= r.to)) warn(`${at}.positions.active[${j}]`, 'has no position in it, so it is not known where the head points there') })
    }
    if (t.intensity) {
      blocks(`${at}.intensity.active`, t.intensity.active); points(`${at}.intensity.points`, t.intensity.points)
      const lost = t.intensity.points.findIndex((q) => !t.intensity!.active.some((r) => q.beat >= r.from && q.beat <= r.to))
      if (lost >= 0) warn(`${at}.intensity.points[${lost}]`, 'has no effect because it is outside every "active" range')
      t.intensity.active.forEach((r, j) => {
        if (!t.intensity!.points.some((q) => q.beat >= r.from && q.beat <= r.to)) warn(`${at}.intensity.active[${j}]`, 'has no intensity points, so the level there is undefined')
      })
      for (const x of f.members ?? [f]) {
        const max = p.context.fixtures[x.id]?.maxIntensity
        if (max !== undefined && t.intensity.points.some((q) => q.percent > max)) warn(`${at}.intensity`, `the settings of the light limit ${label(x)} to ${max}%`)
      }
    }
    const colour = t.colour?.flatMap((c) => [c.start, c.end]).flatMap((c) => (f.members ?? [f]).map((x) => wheelWarning(x, c))).find(Boolean)
    if (colour) warn(`${at}.colour`, colour)
    const not = missing(f.members ?? [f as Fixture], asks(t.colour))
    if (not) warn(`${at}.colour`, `${label(f)} has no ${not}, so that does nothing`)
  })
}

function validateLook(l: StaticLook, p: Project, report: Report) {
  const file = `static-looks/${l.id}.json`
  const err = (path: string, message: string, allowed?: string[]) => report('error', file, path, message, allowed)
  const warn = (path: string, message: string) => report('warning', file, path, message)
  if (!l.fixtures.length) warn('fixtures', 'this look does nothing')
  const venues = p.venue.venues, home = venueOf(p.venue, l)
  if (venues ? !venues.some((v) => v.id === l.venue) : l.venue !== undefined) err('venue', venues ? `there is no venue "${l.venue}"` : 'this project has one venue, so a look does not name it', venues?.map(label))
  const used = new Set<string>()
  l.fixtures.forEach((t, i) => {
    const at = `fixtures[${i}]`
    const f = p.venue.fixtures.find((x) => x.id === t.fixture)
    if (!f) return err(`${at}.fixture`, `${p.venue.groups?.some((g) => g.id === t.fixture) ? `"${t.fixture}" is a group; a static look names each fixture` : `there is no fixture "${t.fixture}"`}`, p.venue.fixtures.filter((x) => !venues || x.venue === home.id).map(label))
    if (venues && f.venue !== home.id) err(`${at}.fixture`, `${label(f)} is in ${venueOf(p.venue, f).name}, and this look belongs to ${home.name}; make a look for each venue`)
    if (used.has(f.id)) err(`${at}.fixture`, `${f.id} is listed twice`)
    used.add(f.id)
    const c = f.capabilities, own = p.context.fixtures[f.id]
    if (t.intensity !== undefined && !c.dimmer) err(`${at}.intensity`, `${label(f)} has no dimmer`)
    if (t.colour && !takesColour(f)) err(`${at}.colour`, `${label(f)} cannot change colour`)
    if (t.strobe && !c.strobe) err(`${at}.strobe`, `${label(f)} cannot strobe`)
    if (t.position && !c.position) err(`${at}.position`, `${label(f)} cannot move`)
    const names = f.attributes.map((a) => a.name)
    for (const name of Object.keys(t.attributes ?? {})) if (!names.includes(name)) err(`${at}.attributes`, `${label(f)} has no attribute "${name}"`, names)
    if (t.strobe && own?.noStrobe) warn(`${at}.strobe`, `the AI Context says ${label(f)} should not strobe`)
    if (own?.maxIntensity !== undefined && (t.intensity ?? 0) > own.maxIntensity) warn(`${at}.intensity`, `the settings of the light limit ${label(f)} to ${own.maxIntensity}%`)
    const colour = t.colour && wheelWarning(f, t.colour)
    if (colour) warn(`${at}.colour`, colour)
    const not = missing([f], [t.colourExtra])
    if (not) warn(`${at}.colourExtra`, `${label(f)} has no ${not}, so that does nothing`)
  })
}
