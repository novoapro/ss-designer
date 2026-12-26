import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { move, WINDOWS } from './platform.ts'

/** What was copied into a project: the version, and each file's fingerprint so later edits by hand can be recognised. */
interface Installed { version: string; updated: string; files: Record<string, string> }
export interface KitVersion { version: string; updated: string }
/** `edited`: copied files that were changed or removed in the project since; an update replaces them. */
export interface KitStatus { outdated: boolean; latest: KitVersion; installed: KitVersion | undefined; edited: string[] }

const RECORD = 'ai-version.json', SHARED = 'rules/shared.md'
const md5 = (b: string | Uint8Array) => createHash('md5').update(b).digest('hex')
const present = (at: string) => lstatSync(at, { throwIfNoEntry: false })
const isLink = (at: string) => !!present(at)?.isSymbolicLink()

/** The recommended skills and rules, by the path they get inside `.claude`. The version follows from the content, so it can never be forgotten. */
function recommended(kit: string): { files: Map<string, Uint8Array> } & KitVersion {
  const files = new Map<string, Uint8Array>()
  let newest = 0
  const add = (from: string, to: string) => { files.set(to, new Uint8Array(readFileSync(from))); newest = Math.max(newest, statSync(from).mtimeMs) }
  const walk = (from: string, to: string) => { for (const n of readdirSync(from).sort()) if (!n.startsWith('.')) { if (statSync(join(from, n)).isDirectory()) walk(join(from, n), `${to}/${n}`); else add(join(from, n), `${to}/${n}`) } }
  for (const s of readdirSync(join(kit, 'skills')).sort()) if (existsSync(join(kit, 'skills', s, 'SKILL.md'))) walk(join(kit, 'skills', s), `skills/${s}`)
  add(join(kit, 'rules/shared-rules.md'), SHARED)
  return { files, version: md5([...files].map(([n, b]) => `${n} ${md5(b)}`).join('\n')).slice(0, 7), updated: new Date(newest).toISOString() }
}
/** The only places this app ever writes in `.claude`. The record comes with the project, maybe from someone else, and what it names gets deleted: a path like `../..` must never count. */
const OURS = /^(skills\/[\w-]+(\/[\w-][\w.-]*)+|rules\/shared\.md)$/
function record(dir: string): Installed | undefined {
  const at = join(dir, '.claude', RECORD)
  if (!existsSync(at)) return undefined
  try { const r = JSON.parse(readFileSync(at, 'utf8')) as Installed; return { ...r, files: Object.fromEntries(Object.entries(r.files).filter(([f]) => OURS.test(f))) } } catch { return undefined }
}
/** `skills/light-designer/SKILL.md` belongs to `skills/light-designer`. */
const unit = (file: string) => file.split('/').slice(0, 2).join('/')

export function kitStatus(kit: string, dir: string): KitStatus {
  const { files, version, updated } = recommended(kit), was = record(dir), claude = join(dir, '.claude')
  const linked = [...files.keys()].some((f) => isLink(join(claude, unit(f))))
  const same = (f: string, hash: string) => existsSync(join(claude, f)) && md5(readFileSync(join(claude, f))) === hash
  const edited = linked ? [] : was ? Object.entries(was.files).filter(([f, hash]) => !same(f, hash)).map(([f]) => f) : [...files].filter(([f, b]) => existsSync(join(claude, f)) && !same(f, md5(b))).map(([f]) => f)
  return { outdated: linked || was?.version !== version, latest: { version, updated }, installed: was && !linked ? { version: was.version, updated: was.updated } : undefined, edited }
}

/** Takes out the skills and rules this app put in, and copies the recommended ones. Anything the user added next to them stays. */
export function installKit(kit: string, dir: string): void {
  const { files, version, updated } = recommended(kit), claude = join(dir, '.claude'), all = new Set([...files.keys(), ...Object.keys(record(dir)?.files ?? {})])
  mkdirSync(claude, { recursive: true })
  const tmp = mkdtempSync(join(claude, '.new-'))
  try {
    for (const [f, b] of files) { mkdirSync(dirname(join(tmp, f)), { recursive: true }); writeFileSync(join(tmp, f), b) }
    for (const u of new Set([...all].map(unit))) if (isLink(join(claude, u))) rmSync(join(claude, u)) // the link, never what it points to
    // File by file: what the user put next to ours stays.
    for (const f of all) {
      const at = join(claude, f)
      if (files.has(f)) { if (present(at)) rmSync(at, { recursive: true }); mkdirSync(dirname(at), { recursive: true }); move(join(tmp, f), at) }
      else { rmSync(at, { force: true }); for (let d = dirname(at); d !== claude && existsSync(d) && !readdirSync(d).length; d = dirname(d)) rmdirSync(d) }
    }
    writeFileSync(join(claude, RECORD), JSON.stringify({ version, updated, files: Object.fromEntries([...files].map(([f, b]) => [f, md5(b)])) } satisfies Installed, null, 2) + '\n')
  } finally { rmSync(tmp, { recursive: true, force: true }) }
  if (isLink(join(dir, 'ssd'))) rmSync(join(dir, 'ssd'))
  provide(kit, dir)
}

/** In the desktop app the command is one file in the kit, and the app itself runs it. Otherwise it is started from the source with Node.js. */
export const isPackaged = (kit: string) => existsSync(join(kit, 'cli.mjs'))

const MARK = 'Runs the SoundSwitch Designer command on this project. Made by the app.'
/** For a Mac, and for Git Bash on Windows. */
export const shellScript = (kit: string, windows = WINDOWS) => `#!/bin/sh\n# ${MARK}\nSSD_HERE=$(cd "$(dirname "$0")" && pwd) exec '${(windows ? `${kit.replaceAll('\\', '/')}/ssd` : join(kit, 'ssd')).replaceAll("'", "'\\''")}' "$@"\n`
/**
 * For PowerShell and the Command Prompt. It starts the command itself, not the app's own ssd.cmd: "call" would read percent signs in a request twice.
 * The dot keeps the last backslash from ending up in front of a quote. A batch file is read in an old character set unless told otherwise.
 */
export const batchFile = (kit: string, packaged = isPackaged(kit)) => {
  const at = kit.replaceAll('%', '%%'), run = packaged ? ['set "ELECTRON_RUN_AS_NODE=1"', `"${at}\\..\\..\\SS Designer.exe" "${at}\\cli.mjs" %*`] : [`node "${at}\\node_modules\\tsx\\dist\\cli.mjs" "${at}\\packages\\cli\\src\\main.ts" %*`]
  const text = ['@echo off', `rem ${MARK}`, 'setlocal', ...(/[^\x20-\x7e]/.test(kit) ? ['chcp 65001 >nul'] : []), 'set "SSD_HERE=%~dp0."', 'set "INIT_CWD=%CD%"', ...run]
  return `${text.join('\r\n')}\r\n`
}
/** Replaced when the app moved; a file of the user's own with this name stays. */
function command(at: string, script: string) {
  const now = existsSync(at) ? readFileSync(at, 'utf8') : undefined
  if (now === undefined || (!isLink(at) && now.includes(MARK) && now !== script)) { writeFileSync(`${at}.new`, script); chmodSync(`${at}.new`, 0o755); move(`${at}.new`, at) }
}
/** A CLAUDE.md of the project's own, never replaced, and a small `ssd` file that starts the app's command. Windows needs one more, `ssd.cmd`. */
export function provide(kit: string, dir: string, windows = WINDOWS): void {
  const app = realpathSync(kit)
  command(join(dir, 'ssd'), shellScript(app, windows))
  if (windows) command(join(dir, 'ssd.cmd'), batchFile(app))
  if (!present(join(dir, 'CLAUDE.md'))) {
    const { name } = JSON.parse(readFileSync(join(dir, 'info.json'), 'utf8')) as { name: string }
    writeFileSync(join(dir, 'CLAUDE.md'), readFileSync(join(kit, 'rules/project-template.md'), 'utf8').replace('{{name}}', () => name))
  }
}
