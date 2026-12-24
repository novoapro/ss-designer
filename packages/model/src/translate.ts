import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FormatError, readAutoloop, readLoopIndex, hiddenLooks, lookIsEmpty, readVenue, writeAutoloop, writeLoopIndex, writeVenue, sameBytes,
  type AutoloopFile, type Look, type LoopIndex, type Venue, repairFooter } from '@ssd/codec'
import { cleanLook, cleanLoop, describeVenue, editedVenue, lookId, lookToReadable, loopId, loopToReadable, named, normaliseLook, normaliseLoop, readableToLook, readableToLoop, same, sameVenue } from './convert.ts'
import { modelKey } from './fixture-type.ts'
import { BEATS_PER_BAR, LOOPS_PER_BANK, type Autoloop, type Project, type StaticLook } from './schema.ts'
import type { Baseline } from './validate.ts'

export type Files = Map<string, Uint8Array>
const VENUES = 'SoundSwitchVenues.bin', LEGACY = 'SoundSwitchAutoLoops.bin', EXTENDED = 'SoundSwitchAutoLoopsEx.bin'
/** The older index only knows the first 32 slots; the extended one holds the rest and every bank's order. */
const LEGACY_SLOTS = 32
const loopFile = (slot: number) => `SSAutoLoop${slot}.ssfile`

/** An imported SoundSwitch project: raw structures plus their readable form. */
export interface Source {
  files: Files; venue: Venue; legacy: LoopIndex; extended: LoopIndex
  loops: Map<string, { file: AutoloopFile; readable: Autoloop }>
  looks: Map<string, { raw: Look; readable: StaticLook }>
  project: Project; baseline: Baseline; warnings: string[]
}

export function readSource(files: Files): Source {
  const need = (name: string) => {
    const f = files.get(name)
    if (!f) throw new FormatError(`This is not a complete SoundSwitch project: ${name} is missing.`)
    return f
  }
  const inFile = <T>(name: string, read: () => T): T => {
    try { return read() } catch (e) { throw e instanceof FormatError ? new FormatError(`${name}: ${e.message}`) : e }
  }
  const venue = inFile(VENUES, () => readVenue(need(VENUES)))
  const legacy = inFile(LEGACY, () => readLoopIndex(need(LEGACY))), extended = inFile(EXTENDED, () => readLoopIndex(need(EXTENDED)))
  const warnings = [...venue.problems]

  const loops: Source['loops'] = new Map()
  for (const e of [...legacy.entries, ...extended.entries].sort((a, b) => a.slot - b.slot)) {
    const slot = e.slot + 1, name = loopFile(slot)
    if (!files.has(name)) { warnings.push(`"${e.name}" is listed in slot ${slot}, but its file is missing. It is not shown.`); continue }
    const file = inFile(name, () => readAutoloop(need(name)))
    if (file.lengthBars !== e.lengthBars) warnings.push(`"${e.name}" is ${file.lengthBars} bars long, but the bank list says ${e.lengthBars}. The loop's own length is used.`)
    loops.set(loopId(slot), { file, readable: loopToReadable(file, venue, slot, e.name) })
  }
  const looks: Source['looks'] = new Map()
  venue.looks.forEach(({ start: _s, end: _e, ...raw }, i) => {
    if (lookIsEmpty(raw) && (raw.name === '' || raw.name === String(i + 1))) return
    looks.set(lookId(i + 1), { raw, readable: lookToReadable(raw, venue, i + 1) })
  })

  const autoloops = [...loops.values()].map((l) => l.readable), staticLooks = [...looks.values()].map((l) => l.readable)
  const banks = extended.banks.map((name, i) => ({ number: i + 1, name: named(name, `Bank ${i + 1}`), loops: extended.order[i]!.map((s) => loopId(s + 1)).filter((id) => loops.has(id)) }))
  // One that no bank's order mentions goes to the bank its own entry names, so it can be seen and edited.
  const placed = new Set(banks.flatMap((b) => b.loops)), room = (b: (typeof banks)[number] | undefined) => (b && b.loops.length < LOOPS_PER_BANK ? b : undefined)
  for (const e of [...legacy.entries, ...extended.entries]) { const id = loopId(e.slot + 1); if (loops.has(id) && !placed.has(id)) { (room(banks[e.bank]) ?? banks.find(room))?.loops.push(id); placed.add(id) } }
  const project: Project = {
    venue: describeVenue(venue),
    notes: { schema: 'notes/v1', general: '', models: {}, fixtures: {}, positions: {}, attributeCues: {}, palette: [], fixtureOrder: [], manualFixtures: [] },
    banks: { schema: 'banks/v1', banks },
    autoloops, staticLooks,
  }
  const baseline: Baseline = { venue: project.venue, autoloops: new Map(autoloops.map((l) => [l.id, l])), staticLooks: new Map(staticLooks.map((l) => [l.id, l])) }
  return { files, venue, legacy, extended, loops, looks, project, baseline, warnings }
}

/** Counts for choosing a project, without reading its loops. */
export function summarise(dir: string) {
  const bytes = (n: string) => new Uint8Array(readFileSync(join(dir, n)))
  const venue = readVenue(bytes(VENUES)), entries = [LEGACY, EXTENDED].flatMap((n) => readLoopIndex(bytes(n)).entries), models = describeVenue(venue).fixtures.map(modelKey)
  return {
    venue: venue.name, autoloops: entries.filter((e) => existsSync(join(dir, loopFile(e.slot + 1)))).length,
    staticLooks: venue.looks.filter((raw, i) => !(lookIsEmpty(raw) && (raw.name === '' || raw.name === String(i + 1)))).length,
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
  for (const id of gone) delete next.notes.attributeCues[id]
  for (const { main } of next.autoloops) if (main.cues?.some((c) => gone.has(c.cue))) { const left = main.cues.filter((c) => !gone.has(c.cue)); if (left.length) main.cues = left; else delete main.cues }
  return { project: next, cleaned: [...looks.map((l) => ({ item: `Static look "${l.name}"`, removed: ['empty, so it is deleted'] })), ...cues.map((c) => ({ item: `Attribute cue "${c.name}"`, removed: ['empty, so it is deleted'] }))] }
}

export interface ExportResult { files: Files; rewritten: string[]; cleaned: { item: string; removed: string[] }[] }

const content = ({ id: _i, slot: _s, name: _n, about: _a, ...rest }: Autoloop) => rest

/** Mechanical translation. Files that were neither edited nor cleaned are passed through untouched. */
export function writeProject(source: Source, input: Project, options: { clean: boolean }): ExportResult {
  const project: Project = { ...input, autoloops: input.autoloops.map((l) => normaliseLoop(l, input.venue)), staticLooks: input.staticLooks.map((l) => normaliseLook(l, input.venue)) }
  const files = new Map(source.files), cleaned: ExportResult['cleaned'] = []
  const edited = editedVenue(source.venue, project.venue), { venue } = edited

  if (options.clean) {
    const listed = new Set(project.autoloops.map((l) => loopFile(l.slot))), loose = [...files.keys()].filter((n) => /^SSAutoLoop\d+\.ssfile$/.test(n) && !listed.has(n) && ![...source.loops.values()].some((l) => loopFile(l.readable.slot) === n))
    for (const n of loose) files.delete(n)
    if (loose.length) cleaned.push({ item: 'Autoloop files', removed: [`${loose.length} not in any bank`] })
  }
  // All of them first: a loop may have moved into the slot another one is leaving.
  for (const { readable } of source.loops.values()) files.delete(loopFile(readable.slot))
  for (const loop of project.autoloops) {
    const before = source.loops.get(loop.id)
    const file = readableToLoop(loop, venue, before)
    let dirty = !before || !same(content(loop), content(before.readable))
    if (options.clean) {
      const rowsBefore = JSON.stringify(file).length
      const removed = cleanLoop(file, venue)
      if (removed.length) cleaned.push({ item: `Autoloop "${loop.name}"`, removed })
      dirty ||= JSON.stringify(file).length !== rowsBefore
    }
    dirty = repairFooter(file, venue.name) || dirty
    files.set(loopFile(loop.slot), dirty ? writeAutoloop(file) : source.files.get(loopFile(before!.readable.slot))!)
  }

  const changes = new Map<number, Look>()
  for (let i = 0; i < venue.looks.length; i++) {
    const { start: _s, end: _e, ...original } = venue.looks[i]!
    const look = project.staticLooks.find((l) => l.slot === i + 1), before = source.looks.get(lookId(i + 1))
    let raw: Look = original
    if (look) raw = readableToLook(look, venue, before && look.id === before.readable.id ? before : undefined)
    else if (before) raw = { name: String(i + 1), intensity: [], strobe: [], colour: [], position: [], attributes: [] }
    if (options.clean && look) {
      raw = structuredClone(raw)
      const removed = cleanLook(raw, venue)
      if (removed.length) cleaned.push({ item: `Static look "${look.name}"`, removed })
    }
    if (!same(raw, original)) changes.set(i, raw)
  }
  const broken = (l: { items: unknown[]; folders: { items: number[] }[] | undefined } | undefined) => !!l?.folders?.some((f) => f.items.some((i) => i >= l.items.length))
  const positions = edited.positions || broken(source.venue.positionList), cues = edited.cues || broken(source.venue.cueList)
  const rows = new Set(venue.fixtures.map((f) => f.row))
  const stale = (l: { items: { body: { venue: string; values: { row: number }[] }[] }[] } | undefined) => (l?.items ?? []).filter((e) => e.body.some((s) => s.venue !== venue.guid || s.values.some((v) => !rows.has(v.row)))).length
  const old = [[stale(source.venue.positionList), 'Positions'], [stale(source.venue.cueList), 'Attribute cues']] as const, prune = options.clean && venue.venueCount === 1 && old.some(([n]) => n > 0)
  if (prune) for (const [n, item] of old) if (n) cleaned.push({ item, removed: [`values for removed fixtures in ${n} of them`] })
  if (changes.size || hiddenLooks(source.venue).length || positions || cues || prune) files.set(VENUES, writeVenue(source.files.get(VENUES)!, source.venue, {
    looks: changes, prune, ...(positions || prune ? { positions: venue.positions } : {}), ...(cues || prune ? { attributeCues: venue.attributeCues } : {}),
  }))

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
  const source = readSource(files)
  const folders = [source.venue.positionList, source.venue.cueList].some((l) => l?.folders?.some((f) => f.items.some((i) => i >= l.items.length)))
  const what = mismatch(source.project, project) ?? (hiddenLooks(source.venue).length ? 'whether SoundSwitch shows every static look' : undefined) ?? (folders ? 'a folder of positions or attribute cues' : undefined)
  if (what) throw new Error(`Export stopped: ${what} did not survive translation. Nothing was exported.`)
}

/** The first thing SoundSwitch files (`back`) say differently from the readable project. Notes and ids are ours alone, so they do not count. */
export function mismatch(back: Project, project: Project): string | undefined {
  if (!sameVenue(back.venue, project.venue)) return 'the venue'
  const banks = (p: Project) => p.banks.banks.map((b) => ({ name: b.name, slots: b.loops.map((id) => p.autoloops.find((l) => l.id === id)?.slot) }))
  if (!same(banks(back), banks(project))) return 'the bank order'
  const view = (l: Autoloop | StaticLook) => { const { id: _i, about: _a, ...rest } = l; return rest }
  for (const l of project.autoloops) { const b = back.autoloops.find((x) => x.slot === l.slot); if (!b || !same(view(b), view(l))) return `autoloop "${l.name}"` }
  if (back.autoloops.length !== project.autoloops.length) return 'the number of autoloops'
  for (const l of project.staticLooks) { const b = back.staticLooks.find((x) => x.slot === l.slot); if (l.fixtures.length && (!b || !same(view(b), view(l)))) return `static look "${l.name}"` }
  const extra = back.staticLooks.find((b) => b.fixtures.length && !project.staticLooks.some((l) => l.slot === b.slot))
  return extra && `static look "${extra.name}"`
}
