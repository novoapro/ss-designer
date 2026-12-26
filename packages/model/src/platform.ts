import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** Everything that differs between a Mac and Windows. The functions that take `windows` can be tested on either. */
export const WINDOWS = process.platform === 'win32'
export const TRASH = WINDOWS ? 'Recycle Bin' : 'Trash'
/** Where the desktop app keeps its list of opened projects. An installed app must not write in its own folder. */
export const APP_DATA = join(WINDOWS ? process.env.APPDATA ?? join(homedir(), 'AppData/Roaming') : join(homedir(), 'Library/Application Support'), 'SS Designer', 'data')

/* ---- PowerShell ---- */

/** The one that comes with every Windows, by its full path so nothing else named powershell is started. */
const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
/** Values go in as environment variables, never as part of the script, so no path can be read as code. */
export const encoded = (script: string) => Buffer.from(`$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false\n${script}`, 'utf16le').toString('base64')
const shellArgs = (script: string) => ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded(script)]
const powershell = (script: string, env: Record<string, string> = {}, timeout = 20_000) =>
  execFileSync(POWERSHELL, shellArgs(script), { encoding: 'utf8', env: { ...process.env, ...env }, stdio: 'pipe', windowsHide: true, timeout })

/* ---- Is SoundSwitch open? ---- */

export type Running = 'open' | 'closed' | 'unknown'

/** Asks `tasklist` for programs whose name starts with SoundSwitch. The message for "none" is translated, so only the quoted rows count. */
export const taskIds = (csv: string): string[] => csv.split(/\r?\n/).flatMap((l) => { const m = /^"SoundSwitch[^"]*","(\d+)"/i.exec(l.trim()); return m ? [m[1]!] : [] })
/** An unrelated program that switches audio devices has the same name, and usually runs all day. Anything not clearly that one counts as SoundSwitch. */
export const isAudioSwitcher = (about: string) => /Antoine Aflalo|Manage the default audio device/i.test(about)

export const ABOUT = `
foreach ($id in $env:SSD_IDS -split ',') {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if (-not $p) { continue }
  $about = ''
  try { $v = $p.MainModule.FileVersionInfo; $about = "$($v.LegalCopyright) $($v.FileDescription) $($v.Comments)" -replace '\\s+', ' ' } catch { }
  "program: $about"
}`

/** Asking PowerShell takes about a second and the app asks often, so the answer is kept for as long as the same programs run. */
let asked: { ids: string; is: Running } | undefined
function runningOnWindows(): Running {
  let ids: string[]
  try { ids = taskIds(execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe'), ['/FI', 'IMAGENAME eq SoundSwitch*', '/FO', 'CSV', '/NH'], { encoding: 'utf8', stdio: 'pipe', windowsHide: true, timeout: 20_000 })) } catch { return 'unknown' }
  if (!ids.length) return 'closed'
  const now = ids.join(',')
  if (asked?.ids === now) return asked.is
  try { asked = { ids: now, is: powershell(ABOUT, { SSD_IDS: now }).split(/\r?\n/).some((l) => l.startsWith('program:') && !isAudioSwitcher(l)) ? 'open' : 'closed' }; return asked.is } catch { return 'open' }
}

/** SoundSwitch keeps an open project in memory and would write its own version back over ours. */
export function soundSwitchState(): Running {
  if (process.env.SSD_SOUNDSWITCH_CLOSED) return 'closed'
  if (WINDOWS) return runningOnWindows()
  // pgrep says 1 for "none". Any other failure tells nothing.
  try { execFileSync('pgrep', ['-x', 'SoundSwitch'], { stdio: 'ignore' }); return 'open' } catch (e) { return (e as { status?: number | null }).status === 1 ? 'closed' : 'unknown' }
}

/* ---- Trash ---- */

/**
 * .NET's own "send to recycle bin" quietly deletes for good where there is no bin, such as a USB or network drive. This asks Windows
 * itself, only on a fixed drive, and with FOF_WANTNUKEWARNING, so Windows asks the user before anything is deleted for good.
 * Flags: ALLOWUNDO 0x40, NOCONFIRMATION 0x10, SILENT 0x4, NOERRORUI 0x400, WANTNUKEWARNING 0x4000.
 */
export const RECYCLE = `
$path = $env:SSD_PATH
if ((New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($path))).DriveType -ne 'Fixed') { throw 'This drive has no Recycle Bin.' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SsdBin {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; [MarshalAs(UnmanagedType.Bool)] public bool aborted; public IntPtr map; public string title; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref Op op);
  public static int Send(string path) {
    Op op = new Op(); op.func = 3; op.from = path + "\\0"; op.flags = 0x40 | 0x10 | 0x4 | 0x400 | 0x4000;
    int r = SHFileOperationW(ref op);
    return r != 0 ? r : op.aborted ? -1 : 0;
  }
}
'@
$r = [SsdBin]::Send($path)
if ($r -ne 0) { throw "Windows answered $r" }`

/** Moves a folder to the Trash or Recycle Bin. Never deletes: when it cannot, the folder is still there and this fails. */
export function moveToTrash(dir: string) {
  // Windows may ask the user something first, so it gets time.
  try { if (WINDOWS) powershell(RECYCLE, { SSD_PATH: dir }, 120_000); else execFileSync('/usr/bin/trash', ['-s', dir], { stdio: 'pipe' }) } catch { /* checked below */ }
  if (existsSync(dir)) throw new Error(`${dir} could not be moved to the ${TRASH}. ${WINDOWS ? 'Close programs that have it open and try again, or move it there yourself in File Explorer.' : 'Nothing was removed; you can move it there yourself in Finder.'}`)
}

/* ---- Folder window ---- */

/** AppleScript's "activate" waits two seconds every time, so the window is made directly. */
export const CHOOSE_MAC = `
ObjC.import('AppKit')
function run([message, start]) {
  const app = $.NSApplication.sharedApplication, panel = $.NSOpenPanel.openPanel
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  panel.canChooseFiles = false
  panel.canChooseDirectories = true
  panel.canCreateDirectories = true
  panel.message = $(message)
  panel.prompt = $('Choose')
  panel.level = $.NSModalPanelWindowLevel
  if (start) panel.directoryURL = $.NSURL.fileURLWithPath($(start))
  app.activateIgnoringOtherApps(true)
  return panel.runModal == 1 ? ObjC.unwrap(panel.URL.path) : ''
}`
/** The invisible owner keeps the window in front of the browser. */
export const CHOOSE_WINDOWS = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }
$owner.Show(); $owner.Activate()
$window = New-Object System.Windows.Forms.FolderBrowserDialog -Property @{ Description = $env:SSD_PROMPT; ShowNewFolderButton = $true }
if ($env:SSD_START) { $window.SelectedPath = $env:SSD_START }
if ($window.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($window.SelectedPath) }
$owner.Dispose()`

/** The computer's own folder window. Undefined when cancelled or stopped with `signal`. */
export function folderWindow(prompt: string, start: string, signal: AbortSignal): Promise<string | undefined> {
  if (!WINDOWS && process.platform !== 'darwin') throw new Error('Type or paste the folder path instead.')
  return new Promise((done, fail) => {
    const answer = (e: Error | null, out: string) => {
      if (e && e.name !== 'AbortError') return fail(new Error('The folder window could not be opened. Paste the folder path instead.'))
      done(e ? undefined : out.replace(/\r?\n$/, '') || undefined)
    }
    // Without windowsHide, which would hide the folder window as well.
    if (WINDOWS) execFile(POWERSHELL, shellArgs(CHOOSE_WINDOWS), { signal, encoding: 'utf8', env: { ...process.env, SSD_PROMPT: prompt, SSD_START: start } }, answer)
    else execFile('osascript', ['-l', 'JavaScript', '-e', CHOOSE_MAC, '--', prompt, start], { signal }, answer)
  })
}

/* ---- Paths and names ---- */

/** A path as someone typed or pasted it. Windows' "Copy as path" puts quotes around it. */
export function typedPath(path: string, windows = WINDOWS, home = homedir()): string {
  const p = path.trim()
  return windows ? p.replace(/^"(.*)"$/, '$1').trim().replace(/^~(?=[\\/]|$)/, () => home) : p.replace(/^~(?=\/|$)/, () => home)
}
export const folderAt = (path: string) => resolve(typedPath(path))

/** For comparing only: the same folder always gives the same text. Windows ignores case and has short names such as RUNNER~1. */
export const canonical = (path: string): string => (WINDOWS ? realpathSync.native(path).toLowerCase() : realpathSync(path))

/** Turns what someone called a project into a file name. */
export function fileName(name: string, windows = WINDOWS): string {
  const n = name.trim()
  if (!windows) return n.replace(/[/:]/g, '-')
  const safe = n.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '')
  if (!safe || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(safe)) throw new Error(`Windows does not allow the name "${n}". Choose another one.`)
  return safe
}

/* ---- Files that another program has open ---- */

const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY'])
/** On Windows a virus scanner, an indexer or an editor can hold a file for a moment. */
export const isBusy = (e: unknown, windows = WINDOWS) => windows && BUSY.has((e as NodeJS.ErrnoException).code ?? '')
export const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
/** Tries again for a short while when a file is held. Elsewhere the first error counts. */
export function patiently<T>(work: () => T, windows = WINDOWS, limit = 3000): T {
  for (const until = Date.now() + limit; ;) {
    try { return work() } catch (e) { if (!isBusy(e, windows) || Date.now() > until) throw e }
    pause(50)
  }
}
export const move = (from: string, to: string) => patiently(() => renameSync(from, to))
/** Clears up after the work is done. What cannot be removed right now is only a hidden leftover, and no reason to say the work failed. */
export function discard(dir: string) { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* left behind */ } }
/** Puts `next` in the place of `live`, which goes to `old`. If that fails, `live` is back where it was. */
export function exchange(live: string, next: string, old: string, rename = move) {
  const had = existsSync(live)
  if (had) rename(live, old)
  try { rename(next, live) } catch (e) {
    if (had) try { rename(old, live) } catch { throw new Error(`Saving failed half way. Your work is safe in ${old}: rename that folder to ${live}.`) }
    throw e
  }
}

/** Reads text written by any program: older PowerShell writes UTF-16 with ">". `0` is what was piped in. */
export function readText(from: string | 0): string {
  const b = readFileSync(from)
  return (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8')).replace(/^\ufeff/, '')
}
