import { execFileSync } from 'node:child_process'
import { copyFileSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { sameBytes } from '@ssd/codec'
import type { Files } from './translate.ts'

/** Our own folder inside a SoundSwitch project. SoundSwitch's files stay next to it. */
export const INSIDE = 'ss-designer'
const VENUES = 'SoundSwitchVenues.bin'
/** The only SoundSwitch files this app reads or writes. Everything else in a project (tracks, video, settings) is left alone. */
const TRANSLATED = /^(SoundSwitchVenues\.bin|SoundSwitchAutoLoops(Ex)?\.bin|SSAutoLoop\d+\.ssfile)$/

export const isSoundSwitchProject = (dir: string) => existsSync(join(dir, VENUES))
export const translatedOnly = (files: Files): Files => new Map([...files].filter(([n]) => TRANSLATED.test(n)))
export const readTranslated = (dir: string): Files => new Map(readdirSync(dir).filter((n) => TRANSLATED.test(n) && statSync(join(dir, n)).isFile()).sort().map((n) => [n, new Uint8Array(readFileSync(join(dir, n)))]))
/** Changes whenever SoundSwitch saves, and costs a look at the folder instead of reading every file. Not proof that the content differs. */
export const stamp = (dir: string): string => readdirSync(dir).filter((n) => TRANSLATED.test(n)).sort().map((n) => { const s = statSync(join(dir, n), { bigint: true }); return `${n} ${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}` }).join('\n')
export const sameFiles = (a: Files, b: Files) => a.size === b.size && [...a].every(([n, x]) => { const y = b.get(n); return !!y && sameBytes(x, y) })

/** SoundSwitch keeps an open project in memory and would write its own version back over ours. */
export function soundSwitchRunning(): boolean {
  if (process.env.SSD_SOUNDSWITCH_CLOSED) return false
  try { execFileSync('pgrep', ['-x', 'SoundSwitch'], { stdio: 'ignore' }); return true } catch { return false }
}

/** Replaces the translated files of a project, after copying the old ones to `backup`. Puts everything back if any step fails. */
export function overwrite(dir: string, next: Files, backup: string): { written: number; deleted: number } {
  const old = readTranslated(dir), failed = `${VENUES}.failed`
  mkdirSync(backup, { recursive: true })
  for (const n of [...old.keys(), ...(existsSync(join(dir, failed)) ? [failed] : [])]) copyFileSync(join(dir, n), join(backup, n), constants.COPYFILE_FICLONE)
  if (!sameFiles(old, readTranslated(backup))) throw new Error('The backup could not be verified, so nothing was overwritten.')
  const changed = [...next].filter(([n, b]) => { const o = old.get(n); return !o || !sameBytes(o, b) }), gone = [...old.keys()].filter((n) => !next.has(n))
  // Written next to the backup first, so SoundSwitch's folder only ever sees complete files.
  const staged = `${backup}.new`, placed: string[] = []
  try {
    mkdirSync(staged)
    for (const [n, b] of changed) writeFileSync(join(staged, n), b)
    for (const [n] of changed) { renameSync(join(staged, n), join(dir, n)); placed.push(n) }
    for (const n of gone) rmSync(join(dir, n))
    if (!sameFiles(readTranslated(dir), next)) throw new Error('The files on disk do not match what was written.')
  } catch (e) {
    const why = (e as Error).message
    try {
      for (const n of placed) if (!old.has(n)) rmSync(join(dir, n))
      for (const n of old.keys()) copyFileSync(join(backup, n), join(dir, n))
      if (!sameFiles(readTranslated(dir), old)) throw new Error('The restored files do not match the backup.')
    } catch (again) { throw new Error(`Saving failed (${why}) and the SoundSwitch project could not be fully put back (${(again as Error).message}). Copy the files from ${backup} into ${dir} before opening it.`) }
    throw new Error(`Saving failed and the SoundSwitch project was put back as it was. ${why}`)
  } finally { rmSync(staged, { recursive: true, force: true }) }
  // Left by SoundSwitch after a crash while loading; it is about the file just replaced. The backup has a copy.
  rmSync(join(dir, failed), { force: true })
  return { written: changed.length, deleted: gone.length }
}

/** Moves a folder to the Trash, so removing a project can be taken back. Never deletes: without a Trash it fails. */
export function toTrash(dir: string) {
  const instead = process.env.SSD_TRASH // tests must not fill the user's Trash
  if (instead) { mkdirSync(instead, { recursive: true }); renameSync(dir, join(instead, `${basename(dir)}-${Date.now()}`)); return }
  try { execFileSync('/usr/bin/trash', ['-s', dir], { stdio: 'pipe' }) } catch { /* checked below */ }
  if (existsSync(dir)) throw new Error(`${dir} could not be moved to the Trash. Nothing was removed; you can move it there yourself in Finder.`)
}
