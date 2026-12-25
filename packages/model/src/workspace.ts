import { createHash } from 'node:crypto'
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import type { z } from 'zod'
import { forgetButtons, paintButtons, planButtons, shownButtons, wantedButtons, type ButtonColours } from './buttons.ts'
import { liveMemory } from './context.ts'
import { purposeIssues } from './plan.ts'
import { applyChanges, diffProjects, InvalidError, pathOf, type Difference } from './changes.ts'
import { arranged, fixtureId, same, type Known } from './convert.ts'
import { parentOf } from './rig.ts'
import { headSetup } from './direction.ts'
import { INSIDE, isSoundSwitchProject, overwrite, readTranslated, sameFiles, stamp, toTrash, translatedOnly } from './linked.ts'
import { arrangeSlots, damaged, repaired } from './repair.ts'
import { modelKey } from './fixture-type.ts'
import { aligned, fixtureChanges, mergeProjects, sameShow, type Choice, type MergeConflict } from './merge.ts'
import { MANUALS, storeManual } from './manuals.ts'
import { canonical, discard, exchange, folderAt, isBusy, move, patiently, pause, soundSwitchState } from './platform.ts'
import { installKit, kitStatus, provide, type KitStatus } from './kit.ts'
import { MOVEMENT_SHAPES, Autoloop, Banks, jsonSchemas, AiContext, MemoryFile, StaticLook, VenueLists, type Changes, type Project, type VenueInfo } from './schema.ts'
import { dropEmpty, readSource, mismatch, writeProject, type ExportResult, type Files, type Source, summarise } from './translate.ts'
import { upgraded } from './upgrade.ts'
import { validateProject, type Issue } from './validate.ts'

export interface ChangeSet { id: string; request: string; source: 'agent' | 'app'; startedAt: string }
export interface ProjectSummary { id: string; name: string; importedAt: string; changedAt: string; changeSets: number; autoloops: number; staticLooks: number; path: string; soundSwitch: string | undefined; /** Why it cannot be opened, if so. */ problem?: string }
/** What the first page shows about a SoundSwitch project before it is opened. `openAs` is its id when it is in the list already. */
export interface Glance {
  name: string; path: string; parent: string; copyName: string; changedAt: string; openAs: string | undefined; hasWork: boolean
  venue?: string; /** Only when there are several. */ venues?: string[]; fixtures?: { name: string; count: number }[]; autoloops?: number; staticLooks?: number; problem?: string
}
/** How a project compares with the SoundSwitch project it lives in. `changed`: edited in SoundSwitch since the last save here. */
export interface SoundSwitchStatus { path: string; running: boolean; changed: boolean; unsaved: boolean; /** Written by an older version of this app in a way SoundSwitch does not fully accept; exporting again puts it right. */ repair: boolean; savedAt: string | undefined }
/** What was changed in SoundSwitch since both sides were last the same. `mark` names this exact state of its files. */
export interface Incoming { mark: string; running: boolean; fixtures: string[]; changes: Difference[]; conflicts: MergeConflict[]; notes: string[] }
export class ConflictError extends Error {}
export class NotFoundError extends Error {}
/** Saving over the SoundSwitch project needs a decision from the user first. */
export class BlockedError extends Error {
  readonly code: 'running' | 'changed'
  constructor(code: 'running' | 'changed', message: string) { super(message); this.code = code }
}

const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n'
/** On a Mac this shares unchanged data between snapshots, so keeping one per save costs almost no space. */
const COPY = { recursive: true, mode: constants.COPYFILE_FICLONE }

/** Reads a folder from disk, skipping links so an import cannot pull in outside files. */
export function readFolder(dir: string, skip?: string): Files {
  const files: Files = new Map()
  const walk = (at: string, prefix: string) => {
    for (const name of readdirSync(at).sort()) {
      const full = join(at, name), st = lstatSync(full)
      if (st.isDirectory()) { if (prefix + name !== skip) walk(full, `${prefix}${name}/`) }
      else if (st.isFile() && name !== '.DS_Store') files.set(prefix + name, new Uint8Array(readFileSync(full)))
    }
  }
  walk(dir, '')
  return files
}

function writeFolder(dir: string, files: Files) {
  for (const [name, bytes] of files) {
    const at = join(dir, name)
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, bytes)
  }
}

export class Workspace {
  readonly root: string
  private readonly kit: string | undefined
  /** With the files each was read from: ssd and the app can both import or undo while the other keeps running. */
  private sources = new Map<string, { stamp: string; source: Source }>()
  /** `kit` is the folder holding the recommended skills and rules, which each project gets its own copy of, and the ssd command. */
  constructor(root: string, kit?: string) {
    this.root = resolve(root)
    this.kit = kit
    if (kit) for (const p of this.ids()) provide(kit, this.place(p))
  }

  /** Whether the AI skills and rules copied into a project are the recommended ones. */
  skills(id: string): KitStatus | undefined { return this.kit ? kitStatus(this.kit, this.dir(id)) : undefined }
  /** Replaces them with the recommended ones. The project's own CLAUDE.md and anything the user added stay. */
  updateSkills(id: string): void { if (this.kit) installKit(this.kit, this.dir(id)) }

  /** The list of opened projects: id to the ss-designer folder inside the SoundSwitch project. */
  private elsewhere(): Record<string, string> {
    const at = join(this.root, 'projects.json')
    return existsSync(at) ? JSON.parse(readFileSync(at, 'utf8')) as Record<string, string> : {}
  }
  private remember(id: string, dir: string | undefined) {
    mkdirSync(this.root, { recursive: true })
    const at = join(this.root, 'projects.json'), tmp = `${at}.new`, { [id]: _old, ...rest } = this.elsewhere()
    writeFileSync(tmp, json(dir === undefined ? rest : { ...rest, [id]: dir }))
    move(tmp, at)
  }

  /**
   * Moves this app's own folder, `ss-designer` inside the SoundSwitch project, to the Trash.
   * With `keepFiles`, the project only leaves the list and can be opened again. SoundSwitch's own files are never touched.
   */
  remove(id: string, { keepFiles = false } = {}): { path: string; soundSwitch: string | undefined } {
    // Also one that is too damaged to open.
    if (!this.ids().includes(id)) throw new NotFoundError(`There is no project "${id}".`)
    const path = this.place(id), soundSwitch = basename(path) === INSIDE && isSoundSwitchProject(dirname(path)) ? dirname(path) : undefined
    if (!keepFiles) toTrash(path)
    this.remember(id, undefined)
    this.sources.delete(id)
    this.readings.delete(id); this.readings.delete(`${id} saved`); this.marks.delete(id)
    return { path, soundSwitch }
  }
  private place(id: string): string { return this.elsewhere()[id] ?? join(this.root, id) }

  private ids(): string[] {
    const here = existsSync(this.root) ? readdirSync(this.root).filter((n) => !n.startsWith('.') && existsSync(join(this.root, n, 'info.json'))) : []
    return [...new Set([...here, ...Object.entries(this.elsewhere()).filter(([, dir]) => existsSync(join(dir, 'info.json'))).map(([id]) => id)])]
  }

  private dir(id: string, ...rest: string[]) {
    if (!/^[a-z0-9-]+$/.test(id) || !existsSync(join(this.place(id), 'original'))) throw new NotFoundError(`There is no project "${id}".`)
    return join(this.place(id), ...rest)
  }
  /** Where a project's readable files are. */
  path(id: string): string { return this.dir(id) }

  private freeId(name: string): string {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project', taken = this.ids()
    let id = base
    for (let n = 2; existsSync(join(this.root, id)) || taken.includes(id); n++) id = `${base}-${n}`
    return id
  }

  /** Every imported project, most recently changed first. */
  list(): ProjectSummary[] {
    const count = (id: string, folder: string) => readdirSync(this.dir(id, 'project', folder)).filter((f) => f.endsWith('.json')).length
    return this.ids().map((id): ProjectSummary => {
      try {
        return {
          id, ...this.info(id),
          changedAt: statSync(this.dir(id, 'project/banks.json')).mtime.toISOString(),
          changeSets: this.changeSets(id).length, autoloops: count(id, 'autoloops'), staticLooks: count(id, 'static-looks'), path: this.dir(id), soundSwitch: this.target(id),
        }
      } catch (e) { // one damaged project must not hide the others
        const path = this.place(id), never = new Date(0).toISOString()
        return { id, name: id, importedAt: never, changedAt: never, changeSets: 0, autoloops: 0, staticLooks: 0, path, soundSwitch: undefined, problem: (e as Error).message }
      }
    }).sort((a, b) => b.changedAt.localeCompare(a.changedAt))
  }

  private create(id: string, dir: string, name: string, files: Files) {
    const source = readSource(files)
    storable(source.project)
    const tmp = mkdtempSync(join(dirname(dir), '.import-'))
    try {
      writeFolder(join(tmp, 'original'), files)
      writeFolder(join(tmp, 'saved'), files)
      this.writeProjectDir(join(tmp, 'project'), source.project)
      mkdirSync(join(tmp, 'history'))
      writeFileSync(join(tmp, 'info.json'), json({ name, importedAt: new Date().toISOString() }))
      move(tmp, dir)
    } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e }
    this.remember(id, dir)
    this.updateSkills(id)
  }

  private info(id: string) { return JSON.parse(readFileSync(this.dir(id, 'info.json'), 'utf8')) as { name: string; importedAt: string; savedAt?: string; buttons?: ButtonColours } }

  /** Under which id a SoundSwitch project is on the list. */
  private opened(dir: string): string | undefined {
    const ours = join(canonical(dir), INSIDE)
    return this.ids().find((id) => canonical(this.place(id)) === ours)
  }

  /** Works on a SoundSwitch project where it is: our files go in a folder inside it. Opens that folder when it is already there. */
  open(path: string): string {
    const dir = this.soundSwitchFolder(path)
    const ours = join(dir, INSIDE), known = this.opened(dir)
    if (known) return known
    const name = basename(dir).replace(/\.ssproj$/i, '')
    if (existsSync(join(ours, 'info.json'))) {
      const id = this.freeId(name)
      this.remember(id, ours)
      if (this.kit) provide(this.kit, ours)
      return id
    }
    if (existsSync(ours)) throw new Error(`${ours} already exists but is not a project of this app. Move it away first.`)
    const id = this.freeId(name)
    this.create(id, ours, name, readTranslated(dir))
    return id
  }

  /** Makes a complete SoundSwitch project next to or away from the original, and opens that. Work done here on the original is not copied. */
  copy(path: string, to: string): string { return this.open(this.duplicate(this.soundSwitchFolder(path), to)) }

  /**
   * Makes a separate SoundSwitch project with everything as it is here now, also what was not exported yet. Tracks, videos and settings come
   * from the project this one lives in. That one, and what is known about its last export, stay as they are, so it is no more in sync than before.
   */
  exportCopy(id: string, to: string): { path: string; note?: string } {
    return this.alone(id, () => {
      const { files, project } = this.export(id)
      let note: string | undefined
      const path = this.duplicate(this.needTarget(id), to, (made, spare) => {
        const paint = planButtons(made, this.source(id).venue.guid, wantedButtons(project), this.info(id).buttons)
        overwrite(made, files, spare)
        paintButtons(made, paint, spare)
        note = paint.problem
      })
      return { path, ...(note ? { note } : {}) }
    })
  }

  /** Copies a SoundSwitch project without this app's folder. `change` may work on the copy before it appears under its name; `spare` is thrown away. */
  private duplicate(from: string, to: string, change?: (made: string, spare: string) => void): string {
    const wanted = folderAt(to), dest = /\.ssproj$/i.test(wanted) ? wanted : `${wanted}.ssproj`, parent = dirname(dest)
    if (!existsSync(parent)) throw new NotFoundError(`There is no folder ${parent}.`)
    if (existsSync(dest)) throw new Error(`${dest} already exists. Choose another name for the copy.`)
    if ((canonical(parent) + sep).startsWith(canonical(from) + sep)) throw new Error('A copy cannot be kept inside the original.')
    const tmp = mkdtempSync(join(parent, '.copying-')), made = join(tmp, basename(dest))
    try {
      cpSync(from, made, { ...COPY, filter: (at) => at !== join(from, INSIDE) })
      if (!sameFiles(readFolder(from, INSIDE), readFolder(made))) throw new Error('The copy does not match the original. SoundSwitch may be saving right now; try again.')
      change?.(made, join(tmp, 'spare'))
      move(made, dest)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
    return dest
  }

  /** What a SoundSwitch project is, for choosing one. Reads the venue and the lists only, so it is quick. */
  glance(path: string): Glance {
    const dir = this.soundSwitchFolder(path), name = basename(dir).replace(/\.ssproj$/i, ''), ours = join(dir, INSIDE)
    const parent = dirname(dir)
    let copyName = `${name} copy`
    for (let n = 2; existsSync(join(parent, `${copyName}.ssproj`)); n++) copyName = `${name} copy ${n}`
    const base = { name, path: dir, parent, copyName, changedAt: statSync(join(dir, 'SoundSwitchVenues.bin')).mtime.toISOString(), openAs: this.opened(dir), hasWork: existsSync(join(ours, 'info.json')) }
    try { return { ...base, ...summarise(dir) } } catch (e) { return { ...base, problem: (e as Error).message } }
  }

  private soundSwitchFolder(path: string): string {
    let dir = folderAt(path)
    if (basename(dir) === INSIDE && isSoundSwitchProject(dirname(dir))) dir = dirname(dir)
    if (!existsSync(dir)) throw new NotFoundError(`There is no folder ${dir}.`)
    if (!/\.ssproj$/i.test(dir) || !isSoundSwitchProject(dir)) throw new Error(`${dir} is not a SoundSwitch project. Choose a folder that ends in .ssproj.`)
    return realpathSync(dir)
  }

  /** The SoundSwitch project this one lives in, if any. */
  target(id: string): string | undefined {
    const dir = this.dir(id)
    return basename(dir) === INSIDE && isSoundSwitchProject(dirname(dir)) ? dirname(dir) : undefined
  }
  private needTarget(id: string): string {
    const t = this.target(id)
    if (!t) throw new Error('This folder is not inside a SoundSwitch project, so there is nothing to export to.')
    return t
  }
  /** Opening a project in SoundSwitch can rewrite its files without changing anything we show, so the content is compared too. */
  private readings = new Map<string, { files: Files; known: string; project: Project; source: Source }>()
  private reading(id: string, key: string, files: Files) {
    const last = this.readings.get(key), names = this.known(id), known = JSON.stringify(names)
    if (last && last.known === known && sameFiles(last.files, files)) return last
    const source = readSource(files, names), fresh = { files, known, source, project: source.project }
    this.readings.set(key, fresh)
    return fresh
  }
  /** What SoundSwitch had when both sides were last the same. */
  /**
   * The first number SoundSwitch has never given to a light or group of a venue. Files are always made from the ones first opened, so what
   * was used since is only in the last ones saved. Music tracks this app does not open may still use the number of a deleted group.
   */
  private nextRow(id: string) {
    const all = [this.source(id), this.readSaved(id).source].flatMap((s) => s.venues)
    return (venue: string) => Math.max(0, ...all.filter((v) => v.guid === venue).map((v) => v.trackList?.next ?? 0)) || undefined
  }
  private readSaved(id: string) { return this.reading(id, `${id} saved`, readFolder(this.dir(id, 'saved'))) }
  private readNow(id: string) { return this.reading(id, id, repaired(readTranslated(this.needTarget(id)), readFolder(this.dir(id, 'saved')))) }
  private outside(id: string): 'same' | 'rewritten' | 'changed' {
    const saved = readFolder(this.dir(id, 'saved'))
    if (sameFiles(readTranslated(this.needTarget(id)), saved)) return 'same'
    try { const now = this.readNow(id); return sameFiles(now.files, saved) ? 'same' : sameShow(this.readSaved(id).project, now.project) ? 'rewritten' : 'changed' } catch { return 'changed' }
  }

  private marks = new Map<string, { stamp: string; mark: string | undefined }>()
  /**
   * Which version SoundSwitch has that is not here yet. Undefined when it has nothing new.
   * The files are only read again after one of them was written, so this can be asked every few seconds.
   */
  incomingMark(id: string): string | undefined {
    const path = this.target(id)
    if (!path) return undefined
    // Taken before reading: a save in the meantime then shows as a new stamp next time.
    const now = `${stamp(path)}\n\n${stamp(this.dir(id, 'saved'))}`, last = this.marks.get(id)
    if (last?.stamp === now) return last.mark
    let mark: string | undefined
    if (this.outside(id) === 'changed') {
      const h = createHash('sha256')
      for (const [n, b] of readTranslated(path)) h.update(n).update('\0').update(b)
      mark = h.digest('hex').slice(0, 16)
    }
    this.marks.set(id, { stamp: now, mark })
    return mark
  }
  incoming(id: string): Incoming | undefined {
    const mark = this.incomingMark(id)
    if (!mark) return undefined
    const { project: now, source } = this.readNow(id), was = this.readSaved(id).project
    const about = { mark, running: soundSwitchState() === 'open', fixtures: fixtureChanges(was.venue, now.venue), changes: diffProjects(was, aligned(was, now)) }
    const { conflicts, notes } = mergeProjects(was, this.load(id), now, {}, (v) => source.venues.find((x) => x.guid === v)?.trackList?.next)
    return { ...about, conflicts, notes }
  }
  /**
   * Brings the changes made in SoundSwitch into this project and keeps the work done here. Undo reverts all of it.
   * Every conflict needs a choice, so nothing is decided that the user has not seen.
   */
  import(id: string, choices: Record<string, Choice> = {}): string[] { return this.alone(id, () => this.doImport(id, choices)) }
  private doImport(id: string, choices: Record<string, Choice>): string[] {
    return this.incomingMark(id) ? this.pull(id, choices, 'Imported the changes made in SoundSwitch') : []
  }
  private pull(id: string, choices: Record<string, Choice>, request: string): string[] {
    const now = this.readNow(id), mine = this.load(id), { project, conflicts, notes } = mergeProjects(this.readSaved(id).project, mine, now.project, choices, (v) => now.source.venues.find((x) => x.guid === v)?.trackList?.next)
    const open = conflicts.filter((c) => !choices[c.key] || !c.choices.includes(choices[c.key]!))
    if (open.length) throw new ConflictError(`Changed both here and in SoundSwitch: ${open.map((c) => `${c.type} "${c.name}"`).join(', ')}. Choose what to keep.${open.some((c) => !c.suggested) ? ' Every slot is used, so there is no room to keep both versions.' : ''}`)
    const next = withContextLeft(project, mine), errors = this.check(id, next, now.source).filter((i) => i.level === 'error')
    if (errors.length) throw new InvalidError('Nothing was imported, because the two versions do not fit together.', errors)
    storable(next)
    this.adopt(id, now.files, next, request)
    return notes
  }

  soundSwitch(id: string): SoundSwitchStatus | undefined {
    const path = this.target(id)
    if (!path) return undefined
    const changed = this.outside(id) === 'changed'
    let unsaved = true, repair = false
    try { const now = this.readNow(id), mine = this.load(id); unsaved = !!mismatch(now.project, mine); repair = arrangeSlots(mine) !== mine || damaged(readTranslated(path), now.files); unsaved ||= this.buttons(id, mine).changed > 0 } catch { /* unreadable: certainly not what is here */ }
    return { path, running: soundSwitchState() === 'open', changed, unsaved, repair, savedAt: this.info(id).savedAt }
  }

  /** Loops may move to other slots on export, but not to other places in their bank, so this holds for both. */
  private buttons(id: string, p: Project) { return planButtons(this.needTarget(id), this.source(id).venue.guid, wantedButtons(p), this.info(id).buttons) }

  /** The button colour of each loop and look and the button mode of each look, by id: as chosen here, else as in SoundSwitch. */
  shownButtons(id: string, p = this.load(id)) {
    let path: string | undefined
    try { path = this.needTarget(id) } catch { /* no SoundSwitch project beside it: only what was chosen here shows */ }
    return shownButtons(p, path, this.source(id).venue.guid, this.info(id).buttons)
  }

  /** Overwrites the SoundSwitch project with this one. The readable files stay, and the old SoundSwitch files go to backups/. */
  save(id: string, allow: { running?: boolean; changed?: boolean } = {}): { path: string; backup: string; written: number; deleted: number; buttons: number; note?: string } { return this.alone(id, () => this.doSave(id, allow)) }
  private doSave(id: string, allow: { running?: boolean; changed?: boolean }): { path: string; backup: string; written: number; deleted: number; buttons: number; note?: string } {
    const path = this.needTarget(id)
    const running = allow.running ? 'closed' : soundSwitchState()
    if (running === 'unknown') throw new BlockedError('running', 'This app could not find out whether SoundSwitch is running. If this project is open there, it can write its own version back over yours. Make sure SoundSwitch is closed before exporting.')
    if (running === 'open') throw new BlockedError('running', 'SoundSwitch is running. If this project is open there, it can write its own version back over yours. Quit SoundSwitch before exporting.')
    const state = this.outside(id)
    if (state === 'changed' && !allow.changed) throw new BlockedError('changed', 'The SoundSwitch project was changed since you opened it or last exported to it. Import those changes first, so they are not lost.')
    if (state === 'rewritten') this.pull(id, {}, 'SoundSwitch rewrote its files; nothing in them changed')
    const { files: next, project } = this.export(id), backup = this.dir(id, 'backups', new Date().toISOString().replace(/[:.]/g, '-'))
    const paint = this.buttons(id, project), done = overwrite(path, next, backup)
    paintButtons(path, paint, backup)
    this.replaceFolder(id, 'saved', next)
    // What was cleaned out of SoundSwitch goes here too, so both always show the same.
    const mine = this.load(id)
    if (diffProjects(mine, project).length) this.begin(id, 'Cleaned up on export', 'app')
    if (!same(mine, project)) this.swap(id, (dir) => this.writeProjectDir(dir, project)) // also when only slots moved
    writeFileSync(this.dir(id, 'info.json'), json({ ...this.info(id), savedAt: new Date().toISOString(), ...(paint.problem ? {} : { buttons: wantedButtons(project) }) }))
    return { path, backup, ...done, buttons: paint.changed, ...(paint.problem ? { note: paint.problem } : {}) }
  }

  private holding = new Set<string>()
  /**
   * ssd and the app are two programs on one project. Everything that writes to it goes through here, so one waits until the other
   * is done instead of writing over what it just saved. Left behind by a program that was stopped, it no longer counts.
   */
  private alone<T>(id: string, work: () => T): T {
    if (this.holding.has(id)) return work()
    const at = this.dir(id, '.lock'), until = Date.now() + 20_000
    const alive = () => {
      try {
        const pid = Number(readFileSync(at, 'utf8'))
        if (Date.now() - statSync(at).mtimeMs > 60_000) return false
        if (!pid) return true // being written right now
        if (pid === process.pid) return false
        process.kill(pid, 0)
        return true
      } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
    }
    for (;;) {
      try { writeFileSync(at, String(process.pid), { flag: 'wx' }); break } catch (e) {
        if (isBusy(e) && Date.now() < until) { pause(40); continue } // the other one is removing it right now
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
      if (!alive()) patiently(() => rmSync(at, { force: true }))
      else if (Date.now() > until) throw new ConflictError('Something else is still working on this project. Try again in a moment.')
      else pause(40)
    }
    this.holding.add(id)
    try { return work() } finally { this.holding.delete(id); patiently(() => rmSync(at, { force: true })) }
  }

  /** Makes these the SoundSwitch files this project is based on, and `next` its content. */
  private adopt(id: string, files: Files, next: Project, request: string) {
    const set = this.begin(id, request, 'app')
    for (const f of ['original', 'saved']) cpSync(this.dir(id, f), this.dir(id, 'history', set.id, f), COPY)
    this.replaceFolder(id, 'original', files)
    this.replaceFolder(id, 'saved', files)
    this.sources.delete(id)
    this.swap(id, (dir) => this.writeProjectDir(dir, next))
  }

  private replaceFolder(id: string, folder: string, files: Files) {
    const tmp = mkdtempSync(this.dir(id, '.files-')), live = join(this.place(id), folder)
    writeFolder(join(tmp, 'new'), files)
    exchange(live, join(tmp, 'new'), join(tmp, 'old'))
    discard(tmp)
  }

  /** What this project calls its venues. An earlier version may have written down the wrong one, so then it is worked out again. */
  private known(id: string): Known | undefined {
    try {
      const v = JSON.parse(readFileSync(this.dir(id, 'project/venue.json'), 'utf8')) as VenueInfo
      return (v.schema as string) !== 'venue/v1' ? { id: v.id, ...(v.venues ? { venues: v.venues } : {}) } : undefined
    } catch { return undefined } // damaged: reading the project itself says how
  }
  source(id: string): Source {
    const dir = this.dir(id, 'original'), names = this.known(id), now = `${stamp(dir)}\n${JSON.stringify(names)}`, last = this.sources.get(id)
    if (last?.stamp === now) return last.source
    const source = readSource(readFolder(dir), names)
    this.sources.set(id, { stamp: now, source })
    return source
  }

  private writeProjectDir(dir: string, p: Project) {
    mkdirSync(join(dir, 'autoloops'), { recursive: true })
    mkdirSync(join(dir, 'static-looks'))
    mkdirSync(join(dir, 'schema'))
    writeFileSync(join(dir, 'venue.json'), json(p.venue))
    writeFileSync(join(dir, 'context.json'), json(p.context))
    writeFileSync(join(dir, 'banks.json'), json(p.banks))
    const memory = liveMemory(p)
    if (memory) writeFileSync(join(dir, 'memory.json'), json({ schema: 'memory/v1', memory }))
    for (const l of p.autoloops) writeFileSync(join(dir, 'autoloops', `${l.id}.json`), json(l))
    for (const l of p.staticLooks) writeFileSync(join(dir, 'static-looks', `${l.id}.json`), json(l))
    for (const [n, s] of Object.entries(jsonSchemas())) writeFileSync(join(dir, 'schema', `${n}.json`), json(s))
  }

  private readProjectDir(dir: string): Project {
    const issues: Issue[] = []
    const load = <S extends z.ZodType>(file: string, schema: S): z.infer<S> | undefined => {
      const err = (path: string, message: string) => { issues.push({ level: 'error', file, path, message }); return undefined }
      let raw: unknown
      try { raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) } catch (e) { return err('', `cannot be read: ${(e as Error).message}`) }
      const r = schema.safeParse(renamed(file, raw))
      if (r.success) return r.data
      for (const i of r.error.issues) err(pathOf(i.path), i.message)
      return undefined
    }
    const all = <S extends typeof Autoloop | typeof StaticLook>(folder: string, schema: S) =>
      readdirSync(join(dir, folder)).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
        const v = load(`${folder}/${f}`, schema) as z.infer<S> | undefined
        if (v && `${v.id}.json` !== f) issues.push({ level: 'error', file: `${folder}/${f}`, path: 'id', message: `the file name must match the id "${v.id}"` })
        return v ? [v] : []
      }).sort((a, b) => a.slot - b.slot)
    const context = load(existsSync(join(dir, 'context.json')) ? 'context.json' : 'notes.json', AiContext), memory = existsSync(join(dir, 'memory.json')) ? load('memory.json', MemoryFile)?.memory : undefined, banks = load('banks.json', Banks)
    const autoloops = all('autoloops', Autoloop) as Autoloop[], staticLooks = all('static-looks', StaticLook) as StaticLook[]
    let venue: VenueInfo | undefined
    try {
      const { readOnly: _old, ...raw } = JSON.parse(readFileSync(join(dir, 'venue.json'), 'utf8')) as VenueInfo & { readOnly?: true }
      const lists = VenueLists.safeParse(raw)
      if (lists.success) venue = { ...raw, ...lists.data }
      else for (const i of lists.error.issues) issues.push({ level: 'error', file: 'venue.json', path: pathOf(i.path), message: i.message })
    } catch (e) { issues.push({ level: 'error', file: 'venue.json', path: '', message: `cannot be read: ${(e as Error).message}` }) }
    if (issues.length || !context || !banks || !venue) throw new InvalidError('The project files contain errors.', issues)
    return { venue, context, banks, autoloops, staticLooks, ...(memory ? { memory } : {}) }
  }

  /** Which way a head faces is worked out from its positions. When they are all deleted, the imported ones still tell. */
  load(id: string, ...at: string[]): Project {
    const source = this.source(id), p = arranged(upgraded(this.readProjectDir(this.dir(id, ...at, 'project')), source)), was = source.project.venue
    // Read from SoundSwitch's file, not the copy: projects opened before this app knew of banks 2 to 4 have 32 written down.
    p.venue.lookSlots = was.lookSlots
    for (const v of p.venue.venues ?? []) v.lookSlots = was.venues?.find((x) => x.id === v.id)?.lookSlots ?? v.lookSlots
    for (const f of p.venue.fixtures) {
      if (!f.capabilities.position || p.context.fixtures[f.id]?.frontPan !== undefined) continue
      const aimed = (v: VenueInfo) => v.positions.some((x) => x.aim.some((a) => a.fixture === f.id))
      if (!aimed(p.venue) && aimed(was)) p.context.fixtures[f.id] = { ...p.context.fixtures[f.id], frontPan: headSetup(was, p.context, f.id).frontPan }
    }
    return p
  }

  /** Changes whenever any project file changes, including edits made outside the app. */
  revision(id: string): string {
    const h = createHash('sha256')
    for (const [n, b] of readFolder(this.dir(id, 'project'))) h.update(n).update('\0').update(b).update('\0')
    return h.digest('hex').slice(0, 16)
  }

  private check(id: string, p: Project, s = this.source(id)): Issue[] {
    const issues = validateProject(p, s.baseline)
    const fixed = ({ positions: _p, attributeCues: _c, groups: _g, ...rest }: VenueInfo) => ({ ...rest, fixtures: [...rest.fixtures].sort((a, b) => (a.id < b.id ? -1 : 1)) })
    // SoundSwitch makes the group around a light with several parts. Taken apart, it would no longer know them as one light.
    for (const v of s.venues) for (const f of v.fixtures) {
      const id = fixtureId(v, f.row), was = parentOf(s.project.venue, id), now = parentOf(p.venue, id)
      if (f.cells > 1 && was?.id !== now?.id) issues.push({ level: 'error', file: 'venue.json', path: 'groups', message: `${f.name} is part of one light with ${f.cells} parts, so it has to stay ${was ? `in "${was.name}"` : 'outside other groups'}. The whole light can go into a group` })
    }
    if (!same(fixed(p.venue), fixed(s.project.venue))) issues.push({ level: 'error', file: 'venue.json', path: '', message: 'fixtures, DMX addresses and venues are read-only; change them in SoundSwitch and import again' })
    for (const [key, m] of Object.entries(p.context.models)) for (const f of m.dmxMapFiles ?? []) if (!existsSync(this.dir(id, MANUALS, f))) issues.push({ level: 'warning', file: 'context.json', path: `models.${key}.dmxMapFiles`, message: `the file ${f} is no longer in ${MANUALS}/; add it again` })
    if (!s.venue.positionList && p.venue.positions.length) issues.push({ level: 'error', file: 'venue.json', path: 'positions', message: 'the position list of this project could not be read, so none can be added' })
    if (!s.venue.cueList && p.venue.attributeCues.length) issues.push({ level: 'error', file: 'venue.json', path: 'attributeCues', message: 'the attribute cue list of this project could not be read, so none can be added' })
    return issues
  }

  /** Keeps a picture or PDF of a manual with the project. It counts once the AI Context of a model names it. */
  addManual(id: string, name: string, bytes: Uint8Array): string { return storeManual(this.dir(id), name, bytes) }
  manual(id: string, file: string): string {
    const at = /^[a-z0-9-]+\.(png|jpg|gif|webp|pdf)$/.test(file) ? this.dir(id, MANUALS, file) : undefined
    if (!at || !existsSync(at)) throw new NotFoundError(`There is no file "${file}".`)
    return at
  }

  validate(id: string): Issue[] {
    try { return this.check(id, this.load(id)) } catch (e) { if (e instanceof InvalidError) return e.issues; throw e }
  }

  changeSets(id: string): ChangeSet[] {
    return readdirSync(this.dir(id, 'history')).filter((n) => /^\d+$/.test(n)).sort()
      .map((n) => JSON.parse(readFileSync(this.dir(id, 'history', n, 'change-set.json'), 'utf8')) as ChangeSet)
  }

  begin(id: string, request: string, source: ChangeSet['source'] = 'agent'): ChangeSet { return this.alone(id, () => this.doBegin(id, request, source)) }
  private doBegin(id: string, request: string, source: ChangeSet['source']): ChangeSet {
    if (!request.trim()) throw new Error('Describe the request this change set is for.')
    const n = Number(this.changeSets(id).at(-1)?.id ?? 0) + 1
    const set: ChangeSet = { id: String(n).padStart(4, '0'), request: request.trim(), source, startedAt: new Date().toISOString() }
    const tmp = mkdtempSync(this.dir(id, 'history', '.new-'))
    cpSync(this.dir(id, 'project'), join(tmp, 'project'), COPY)
    writeFileSync(join(tmp, 'change-set.json'), json(set))
    move(tmp, this.dir(id, 'history', set.id))
    return set
  }

  /** Validates first and swaps the whole folder last, so a rejected or interrupted change leaves the project as it was. */
  apply(id: string, changes: Changes, options: { source?: ChangeSet['source']; revision?: string; /** Refuses what does not say what it is for; see `plan.ts`. */ purpose?: boolean } = {}): Issue[] { return this.alone(id, () => this.doApply(id, changes, options)) }
  private doApply(id: string, changes: Changes, options: { source?: ChangeSet['source']; revision?: string; purpose?: boolean }): Issue[] {
    const source = options.source ?? 'agent'
    if (options.revision !== undefined && options.revision !== this.revision(id)) throw new ConflictError('The project changed since you opened it. Reload and try again.')
    const last = this.changeSets(id).at(-1)
    if (source === 'agent' && last?.source !== 'agent') throw new Error('Start a change set first: ssd begin "<the request>"')
    const current = this.load(id), next = applyChanges(current, changes, this.nextRow(id)), carried = this.carryButtons(id, current, next, changes)
    const issues = [...(options.purpose ? purposeIssues(current, next) : []), ...this.check(id, next)]
    if (issues.some((i) => i.level === 'error')) throw new InvalidError('Nothing was changed because the result has errors.', issues)
    const info = this.info(id), again = [...Object.keys(changes.buttonColours ?? {}), ...carried.colours], modes = [...Object.keys(changes.buttonModes ?? {}), ...carried.modes]
    if (again.length + modes.length && info.buttons) writeFileSync(this.dir(id, 'info.json'), json({ ...info, buttons: forgetButtons(next, again, info.buttons, modes) }))
    if (source === 'app') {
      const [first, ...more] = diffProjects(current, next)
      if (!first) return issues
      const what = `${first.kind[0]!.toUpperCase()}${first.kind.slice(1)} ${first.type}${first.type === 'context' || first.type === 'memory' ? '' : ` "${first.name}"`}`
      this.begin(id, what + (more.length ? ` and ${more.length} more` : ''), 'app')
    }
    this.swap(id, (dir) => this.writeProjectDir(dir, next))
    return issues
  }

  /** SoundSwitch keeps a look's button by slot. A look that moves takes along the colour and mode it only had there, or a toggle could turn into a press unnoticed. */
  private carryButtons(id: string, from: Project, to: Project, changes: Changes) {
    const out = { colours: [] as string[], modes: [] as string[] }
    const moved = to.staticLooks.filter((l) => { const old = from.staticLooks.find((x) => x.id === l.id); return old && old.slot !== l.slot })
    if (!moved.length) return out
    const was = this.shownButtons(id, from), now = this.shownButtons(id, to), sent = (l: { id: string }) => changes.staticLooks?.some((x) => x.id === l.id)
    for (const l of moved) {
      const colour = was.colours[l.id], mode = was.modes[l.id]!
      if (colour && colour !== now.colours[l.id] && !sent(l) && changes.buttonColours?.[l.id] === undefined) { l.about = { ...l.about, buttonColour: colour.toUpperCase() }; out.colours.push(l.id) }
      if (mode !== now.modes[l.id] && !sent(l) && changes.buttonModes?.[l.id] === undefined) { l.about = { ...l.about, buttonMode: mode }; out.modes.push(l.id) }
    }
    return out
  }

  private swap(id: string, write: (dir: string) => void) {
    const tmp = mkdtempSync(this.dir(id, '.next-')), old = `${tmp}-old`, live = this.dir(id, 'project')
    try { write(join(tmp, 'project')) } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e }
    try { exchange(live, join(tmp, 'project'), old) } catch (e) { discard(tmp); throw e }
    discard(tmp)
    discard(old)
  }

  /** What a change set did. Without an id, the latest one. */
  diff(id: string, set?: string): Difference[] {
    const sets = this.changeSets(id), i = set === undefined ? sets.length - 1 : sets.findIndex((s) => s.id === set)
    if (i < 0) { if (set === undefined) return []; throw new NotFoundError(`There is no change set ${set}.`) }
    const after = sets[i + 1]
    return diffProjects(this.load(id, 'history', sets[i]!.id), after ? this.load(id, 'history', after.id) : this.load(id))
  }

  undo(id: string): ChangeSet { return this.alone(id, () => this.doUndo(id)) }
  private doUndo(id: string): ChangeSet {
    const last = this.changeSets(id).at(-1)
    if (!last) throw new Error('There is nothing to undo.')
    // Loading a version from SoundSwitch replaced these too.
    for (const f of ['original', 'saved']) { const was = this.dir(id, 'history', last.id, f); if (existsSync(was)) { this.replaceFolder(id, f, readFolder(was)); this.sources.delete(id) } }
    this.swap(id, (dir) => cpSync(this.dir(id, 'history', last.id, 'project'), dir, COPY))
    rmSync(this.dir(id, 'history', last.id), { recursive: true })
    return last
  }

  /** The SoundSwitch files this project would write, cleaned and checked, and what cleaning takes out of the files there now. */
  export(id: string): ExportResult & { project: Project } {
    const { project: full, cleaned } = dropEmpty(this.load(id)), project = arrangeSlots(full), errors = this.check(id, project).filter((i) => i.level === 'error')
    if (errors.length) throw new InvalidError('Fix these errors before exporting.', errors)
    const out = writeProject(this.source(id), project, { clean: true, next: this.nextRow(id) }), files = translatedOnly(out.files), target = this.target(id)
    const gone = new Set(cleaned.map((c) => c.item)), done = !!target && sameFiles(files, readTranslated(target))
    return { files, rewritten: out.rewritten, project, cleaned: done ? [] : [...cleaned, ...out.cleaned.filter((c) => !gone.has(c.item))] }
  }
}

/** What was called notes before it was AI Context, in projects and their history from then. */
function renamed(file: string, raw: unknown): unknown {
  type Any = Record<string, unknown>
  const thing = (x: unknown): x is Any => !!x && typeof x === 'object' && !Array.isArray(x), rename = (x: unknown, from: string) => { if (!thing(x) || !(from in x)) return x; const { [from]: text, ...rest } = x; return { ...rest, context: rest.context ?? text } }
  if (!thing(raw)) return raw
  if (file.startsWith('autoloops/') || file.startsWith('static-looks/')) return thing(raw.about) ? { ...raw, about: rename(raw.about, 'note') } : raw
  if (raw.schema !== 'notes/v1') return raw
  const each = (x: unknown) => (thing(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rename(v, 'notes')])) : x)
  return { ...raw, schema: 'context/v1', ...('models' in raw ? { models: each(raw.models) } : {}), fixtures: each(raw.fixtures) }
}

/** What cannot be read back must never be stored: after a first import there would be nothing to undo to. */
function storable(p: Project) {
  const issues: Issue[] = [], look = (file: string, schema: z.ZodType, value: unknown) => { const r = schema.safeParse(value); if (!r.success) for (const i of r.error.issues) issues.push({ level: 'error', file, path: pathOf(i.path), message: i.message }) }
  for (const l of p.autoloops) look(`autoloops/${l.id}.json ("${l.name}")`, Autoloop, l)
  for (const l of p.staticLooks) look(`static-looks/${l.id}.json ("${l.name}")`, StaticLook, l)
  look('banks.json', Banks, p.banks); look('context.json', AiContext, p.context); look('venue.json', VenueLists, p.venue)
  if (issues.length) throw new InvalidError('Nothing was imported, because the SoundSwitch project has something in it that this app cannot hold.', issues)
}

/** Context about things that are gone would be refused, so only those that still apply stay. Undo has the rest. */
function withContextLeft(p: Project, mine: Project): Project {
  const keep = <T>(context: Record<string, T>, items: { id: string }[]) => Object.fromEntries(Object.entries(context).filter(([id]) => items.some((x) => x.id === id)))
  const { venue, context: n } = p
  return { ...p, context: { ...n, models: keep(mine.context.models, venue.fixtures.map((f) => ({ id: modelKey(f) }))), fixtures: keep(n.fixtures, venue.fixtures), positions: keep(n.positions, venue.positions), attributeCues: keep(n.attributeCues, venue.attributeCues), ...(n.eventColours ? { eventColours: Object.fromEntries(Object.entries(n.eventColours).filter(([id]) => (MOVEMENT_SHAPES as readonly string[]).includes(id) || [...venue.positions, ...venue.attributeCues].some((x) => x.id === id))) } : {}) } }
}

export { writeFolder }
