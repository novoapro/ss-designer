import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FormatError, readAutoloop, readLoopIndex, hiddenLooks, lookIsEmpty, readVenues, writeAutoloop, writeLoopIndex, writeVenues, sameBytes,
  type AutoloopFile, type Look, type LoopIndex, emptyFixtureTrack, repairFooter } from '@ssd/codec'
import { arranged, cleanLook, cleanLoop, describeVenues, editedVenues, lookId, lookToReadable, loopId, loopToReadable, named, normaliseLook, normaliseLoop, readableToLook, readableToLoop, same, sameVenue, tagged, type Known, type Venue } from './convert.ts'
import { modelKey } from './fixture-type.ts'
import { venueOf } from './rig.ts'
import { BEATS_PER_BAR, LOOPS_PER_BANK, type Autoloop, type Project, type StaticLook } from './schema.ts'
import type { Baseline } from './validate.ts'

export type Files = Map<string, Uint8Array>
const VENUES = 'SoundSwitchVenues.bin', LEGACY = 'SoundSwitchAutoLoops.bin', EXTENDED = 'SoundSwitchAutoLoopsEx.bin'
/** The older index only knows the first 32 slots; the extended one holds the rest and every bank's order. */
const LEGACY_SLOTS = 32
const loopFile = (slot: number) => `SSAutoLoop${slot}.ssfile`

/** An imported SoundSwitch project: raw structures plus their readable form. */
export interface Source {
  files: Files; /** The main venue. */ venue: Venue; /** All of them, the main one first. */ venues: Venue[]; legacy: LoopIndex; extended: LoopIndex
  loops: Map<string, { file: AutoloopFile; readable: Autoloop }>
  looks: Map<string, { raw: Look; readable: StaticLook }>
  project: Project; baseline: Baseline; warnings: string[]
}

/** `known` is what an earlier reading of the same project called its venues, so ids stay the same. */
export function readSource(files: Files, known?: Known): Source {
  const need = (name: string) => {
    const f = files.get(name)
    if (!f) throw new FormatError(`This is not a complete SoundSwitch project: ${name} is missing.`)
    return f
  }
  const inFile = <T>(name: string, read: () => T): T => {
    try { return read() } catch (e) { throw e instanceof FormatError ? new FormatError(`${name}: ${e.message}`) : e }
  }
  const venues = inFile(VENUES, () => tagged(readVenues(need(VENUES)), known)), venue = venues[0]!
  const legacy = inFile(LEGACY, () => readLoopIndex(need(LEGACY))), extended = inFile(EXTENDED, () => readLoopIndex(need(EXTENDED)))
  const warnings = venues.flatMap((v) => v.problems)

  const loops: Source['loops'] = new Map()
  for (const e of [...legacy.entries, ...extended.entries].sort((a, b) => a.slot - b.slot)) {
    const slot = e.slot + 1, name = loopFile(slot)
    if (!files.has(name)) { warnings.push(`"${e.name}" is listed in slot ${slot}, but its file is missing. It is not shown.`); continue }
    const file = inFile(name, () => readAutoloop(need(name)))
    if (file.lengthBars !== e.lengthBars) warnings.push(`"${e.name}" is ${file.lengthBars} bars long, but the bank list says ${e.lengthBars}. The loop's own length is used.`)
    loops.set(loopId(slot), { file, readable: loopToReadable(file, venues, slot, e.name) })
  }
  const looks: Source['looks'] = new Map()
  for (const v of venues) v.looks.forEach(({ start: _s, end: _e, ...raw }, i) => {
    if (lookIsEmpty(raw) && (raw.name === '' || raw.name === String(i + 1))) return
    looks.set(lookId(i + 1, v.tag), { raw, readable: lookToReadable(raw, v, i + 1, venues.length > 1 || !!venue.tag) })
  })

  const banks = extended.banks.map((name, i) => ({ number: i + 1, name: named(name, `Bank ${i + 1}`), loops: extended.order[i]!.map((s) => loopId(s + 1)).filter((id) => loops.has(id)) }))
  // One that no bank's order mentions goes to the bank its own entry names, so it can be seen and edited.
  const placed = new Set(banks.flatMap((b) => b.loops)), room = (b: (typeof banks)[number] | undefined) => (b && b.loops.length < LOOPS_PER_BANK ? b : undefined)
  for (const e of [...legacy.entries, ...extended.entries]) { const id = loopId(e.slot + 1); if (loops.has(id) && !placed.has(id)) { (room(banks[e.bank]) ?? banks.find(room))?.loops.push(id); placed.add(id) } }
  const project = arranged({
    venue: describeVenues(venues),
    context: { schema: 'context/v1', general: '', models: {}, fixtures: {}, positions: {}, attributeCues: {}, palette: [], fixtureOrder: [], manualFixtures: [] },
    banks: { schema: 'banks/v1', banks },
    autoloops: [...loops.values()].map((l) => l.readable), staticLooks: [...looks.values()].map((l) => l.readable),
  }), { autoloops, staticLooks } = project
  for (const l of autoloops) loops.get(l.id)!.readable = l
  for (const l of staticLooks) looks.get(l.id)!.readable = l
  const baseline: Baseline = { venue: project.venue, autoloops: new Map(autoloops.map((l) => [l.id, l])), staticLooks: new Map(staticLooks.map((l) => [l.id, l])) }
  return { files, venue, venues, legacy, extended, loops, looks, project, baseline, warnings }
}

/** Counts for choosing a project, without reading its loops. */
export function summarise(dir: string) {
  const bytes = (n: string) => new Uint8Array(readFileSync(join(dir, n)))
  const venues = tagged(readVenues(bytes(VENUES))), entries = [LEGACY, EXTENDED].flatMap((n) => readLoopIndex(bytes(n)).entries), models = describeVenues(venues).fixtures.map(modelKey)
  return {
    venue: venues[0]!.name, ...(venues.length > 1 ? { venues: venues.map((v) => v.name) } : {}), autoloops: entries.filter((e) => existsSync(join(dir, loopFile(e.slot + 1)))).length,
    staticLooks: venues.flatMap((v) => v.looks.filter((raw, i) => !(lookIsEmpty(raw) && (raw.name === '' || raw.name === String(i + 1))))).length,
    fixtures: [...new Set(models)].map((name) => ({ name, count: models.filter((m) => m === name).length })),
  }
}

/** Takes out what does nothing: static looks without any fixture, and attribute cues without any setting together with their uses. */
export function dropEmpty(project: Project): { project: Project; cleaned: { item: string; removed: string[] }[] } {
  const looks = project.staticLooks.filter((l) => !l.fixtures.length), cues = project.venue.attributeCues.filter((c) => !c.settings.length)
  if (!looks.length && !cues.length) return { project, cleaned: [] }
  const next = structuredClone(project), gone = new Set(cues.map((c) => c.id))
  next.staticLooks = next.staticLooks.filter((l) => l.fixtures.length)
  next.venue.attributeCues = next.venue.attributeCues.filter((c) => !gone.has(c.id))
  for (const id of gone) { delete next.context.attributeCues[id]; delete next.context.eventColours?.[id] }
  for (const { main } of next.autoloops) if (main.cues?.some((c) => gone.has(c.cue))) { const left = main.cues.filter((c) => !gone.has(c.cue)); if (left.length) main.cues = left; else delete main.cues }
  return { project: next, cleaned: [...looks.map((l) => ({ item: `Static look "${l.name}"`, removed: ['empty, so it is deleted'] })), ...cues.map((c) => ({ item: `Attribute cue "${c.name}"`, removed: ['empty, so it is deleted'] }))] }
}

export interface ExportResult { files: Files; rewritten: string[]; cleaned: { item: string; removed: string[] }[] }

const content = ({ id: _i, slot: _s, name: _n, about: _a, ...rest }: Autoloop) => rest

/** Mechanical translation. Files that were neither edited nor cleaned are passed through untouched. */
export function writeProject(source: Source, input: Project, options: { clean: boolean; /** The number the next light or group of a venue gets, if it is known to be further than in the source. */ next?: (venue: string) => number | undefined }): ExportResult {
  const project: Project = { ...input, autoloops: input.autoloops.map((l) => normaliseLoop(l, input.venue)), staticLooks: input.staticLooks.map((l) => normaliseLook(l, input.venue)) }
  const files = new Map(source.files), cleaned: ExportResult['cleaned'] = []
  const edited = editedVenues(source.venues, project.venue), { venues } = edited, venue = venues[0]!

  if (options.clean) {
    const listed = new Set(project.autoloops.map((l) => loopFile(l.slot))), loose = [...files.keys()].filter((n) => /^SSAutoLoop\d+\.ssfile$/.test(n) && !listed.has(n) && ![...source.loops.values()].some((l) => loopFile(l.readable.slot) === n))
    for (const n of loose) files.delete(n)
    if (loose.length) cleaned.push({ item: 'Autoloop files', removed: [`${loose.length} not in any bank`] })
  }
  // All of them first: a loop may have moved into the slot another one is leaving.
  for (const { readable } of source.loops.values()) files.delete(loopFile(readable.slot))
  /** Rows of groups made here. A loop can have something left on such a number from long ago, which must not come back. */
  const fresh = new Map(venues.map((v, i) => [v.guid, new Set(v.groups.map((g) => g.row).filter((r) => !source.venues[i]!.groups.some((g) => g.row === r)))]))
  for (const loop of project.autoloops) {
    const kept = source.loops.get(loop.id), old = kept?.file.sections.some((s) => s.tracks.some((t) => fresh.get(s.venue)?.has(t.id)))
    const before = kept && old ? { ...kept, file: { ...kept.file, sections: kept.file.sections.map((s) => ({ ...s, tracks: s.tracks.map((t) => (fresh.get(s.venue)?.has(t.id) ? emptyFixtureTrack(t.id, t.positionMap) : t)) })) } } : kept
    const file = readableToLoop(loop, venues, before)
    let dirty = !before || !!old || !same(content(loop), content(before.readable))
    if (options.clean) {
      const rowsBefore = JSON.stringify(file).length
      const removed = cleanLoop(file, venues)
      if (removed.length) cleaned.push({ item: `Autoloop "${loop.name}"`, removed })
      dirty ||= JSON.stringify(file).length !== rowsBefore
    }
    dirty = repairFooter(file, venue.name) || dirty
    files.set(loopFile(loop.slot), dirty ? writeAutoloop(file) : source.files.get(loopFile(before!.readable.slot))!)
  }

  const looks = venues.map((v) => {
    const changes = new Map<number, Look>(), moves = new Map<number, number>(), mine = project.staticLooks.filter((l) => venueOf(project.venue, l).id === v.guid)
    for (let i = 0; i < v.looks.length; i++) {
      const { start: _s, end: _e, ...original } = v.looks[i]!
      const look = mine.find((l) => l.slot === i + 1)
      let raw: Look = original
      if (look) {
        // Found by its id, because it may have been moved here from another slot.
        const before = source.looks.get(look.id), known = before && venueOf(source.project.venue, before.readable).id === v.guid ? before : undefined
        raw = readableToLook(look, v, known)
        if (known && known.readable.slot !== look.slot) moves.set(i, known.readable.slot - 1)
      } else if (source.looks.has(lookId(i + 1, v.tag))) raw = { name: String(i + 1), intensity: [], strobe: [], colour: [], position: [], attributes: [] }
      if (options.clean && look) {
        raw = structuredClone(raw)
        const removed = cleanLook(raw, v)
        if (removed.length) cleaned.push({ item: `Static look "${look.name}"`, removed })
      }
      if (!same(raw, original)) changes.set(i, raw)
    }
    return { changes, moves }
  })
  const broken = (l: { items: unknown[]; folders: { items: number[] }[] | undefined } | undefined) => !!l?.folders?.some((f) => f.items.some((i) => i >= l.items.length))
  const positions = edited.positions || broken(source.venue.positionList), cues = edited.cues || broken(source.venue.cueList)
  const rows = new Map(venues.map((v) => [v.guid, new Set([...v.fixtures, ...v.groups].map((f) => f.row))]))
  const stale = (l: { items: { body: { venue: string; values: { row: number }[] }[] }[] } | undefined) => (l?.items ?? []).filter((e) => e.body.some((s) => !rows.has(s.venue) || s.values.some((v) => !rows.get(s.venue)!.has(v.row)))).length
  const old = [[stale(source.venue.positionList), 'Positions'], [stale(source.venue.cueList), 'Attribute cues']] as const, prune = options.clean && venues.every((v) => v.complete) && old.some(([n]) => n > 0)
  if (prune) for (const [n, item] of old) if (n) cleaned.push({ item, removed: [`values for removed fixtures in ${n} of them`] })
  if (looks.some((l) => l.changes.size + l.moves.size) || source.venues.some((v) => hiddenLooks(v).length) || positions || cues || edited.groups || prune || source.venues.some((v) => (options.next?.(v.guid) ?? 0) > (v.trackList?.next ?? Infinity))) files.set(VENUES, writeVenues(source.files.get(VENUES)!, source.venues.map((v, i) => ({
    venue: v, looks: looks[i]!.changes, lookMoves: looks[i]!.moves, next: options.next?.(v.guid), ...(edited.groups && !same(venues[i]!.groups, v.groups) ? { groups: venues[i]!.groups } : {}), ...(positions || prune ? { positions: venues[i]!.positions } : {}), ...(cues || prune ? { attributeCues: venues[i]!.attributeCues } : {}),
  })), prune))

  const slotOf = new Map(project.autoloops.map((l) => [l.id, l.slot - 1]))
  const order = project.banks.banks.map((b) => b.loops.map((id) => slotOf.get(id)!))
  const bankOf = new Map(order.flatMap((slots, b) => slots.map((s) => [s, b] as const)))
  const names = project.banks.banks.map((b) => b.name)
  const rebuild = (index: LoopIndex, holds: (slot: number) => boolean, listed: (slot: number) => boolean): LoopIndex => {
    const mine = project.autoloops.filter((l) => holds(l.slot - 1))
    const orphan = (slot: number) => !options.clean && !source.loops.has(loopId(slot + 1)) && !slotOf.has(loopId(slot + 1))
    const kept = index.entries.flatMap((e) => {
      const l = mine.find((x) => x.slot - 1 === e.slot)
      return l ? [{ ...e, lengthBars: l.lengthBeats / BEATS_PER_BAR, name: l.name, bank: bankOf.get(e.slot)! }] : orphan(e.slot) && !mine.some((x) => x.slot - 1 === e.slot) ? [e] : []
    })
    const added = mine.filter((l) => !index.entries.some((e) => e.slot === l.slot - 1)).map((l) => ({ slot: l.slot - 1, lengthBars: l.lengthBeats / BEATS_PER_BAR, name: l.name, bank: bankOf.get(l.slot - 1)! }))
    return {
      ...index, banks: names, entries: [...kept, ...added.sort((a, b) => a.slot - b.slot)],
      order: order.map((slots, b) => [...slots.filter(listed), ...(index.order[b] ?? []).filter((s) => orphan(s) && !bankOf.has(s))]),
    }
  }
  const missing = [...source.legacy.entries, ...source.extended.entries].filter((e) => !source.loops.has(loopId(e.slot + 1))).length
  if (options.clean && missing) cleaned.push({ item: 'Banks', removed: [`${missing} loop${missing > 1 ? 's' : ''} whose file is missing`] })
  files.set(LEGACY, writeLoopIndex(rebuild(source.legacy, (s) => s < LEGACY_SLOTS, (s) => s < LEGACY_SLOTS)))
  files.set(EXTENDED, writeLoopIndex(rebuild(source.extended, (s) => s >= LEGACY_SLOTS, () => true)))

  const rewritten = [...files].filter(([n, b]) => !source.files.has(n) || !sameBytes(b, source.files.get(n)!)).map(([n]) => n)
  for (const n of source.files.keys()) if (!files.has(n)) rewritten.push(`${n} (deleted)`)
  verify(files, project)
  return { files, rewritten: rewritten.sort(), cleaned }
}

/** Reads the finished files back and insists they say exactly what the readable project says. */
function verify(files: Files, project: Project) {
  const source = readSource(files, project.venue)
  const folders = [source.venue.positionList, source.venue.cueList].some((l) => l?.folders?.some((f) => f.items.some((i) => i >= l.items.length)))
  const what = mismatch(source.project, project) ?? (source.venues.some((v) => hiddenLooks(v).length) ? 'whether SoundSwitch shows every static look' : undefined) ?? (folders ? 'a folder of positions or attribute cues' : undefined)
  if (what) throw new Error(`Export stopped: ${what} did not survive translation. Nothing was exported.`)
}

/** The first thing SoundSwitch files (`back`) say differently from the readable project. AI Context and ids are ours alone, so they do not count. */
export function mismatch(back: Project, project: Project): string | undefined {
  if (!sameVenue(back.venue, project.venue)) return 'the venue'
  const banks = (p: Project) => p.banks.banks.map((b) => ({ name: b.name, slots: b.loops.map((id) => p.autoloops.find((l) => l.id === id)?.slot) }))
  if (!same(banks(back), banks(project))) return 'the bank order'
  const view = (l: Autoloop | StaticLook) => { const { id: _i, about: _a, ...rest } = l; return rest }
  for (const l of project.autoloops) { const b = back.autoloops.find((x) => x.slot === l.slot); if (!b || !same(view(b), view(l))) return `autoloop "${l.name}"` }
  if (back.autoloops.length !== project.autoloops.length) return 'the number of autoloops'
  const there = (l: StaticLook) => (x: StaticLook) => x.slot === l.slot && x.venue === l.venue
  for (const l of project.staticLooks) { const b = back.staticLooks.find(there(l)); if (l.fixtures.length && (!b || !same(view(b), view(l)))) return `static look "${l.name}"` }
  const extra = back.staticLooks.find((b) => b.fixtures.length && !project.staticLooks.some(there(b)))
  return extra && `static look "${extra.name}"`
}
