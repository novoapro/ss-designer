import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isSoundSwitchProject } from '@ssd/model'

const usual = () => process.env.SSD_SOUNDSWITCH_DIR ?? join(homedir(), 'Music/SoundSwitch')

/** SoundSwitch projects in the folder where SoundSwitch keeps them. */
export function findProjects(folder = usual()): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter((n) => n.endsWith('.ssproj') && isSoundSwitchProject(join(folder, n))).sort().map((n) => join(folder, n))
}

/** AppleScript's "activate" waits two seconds every time, so the window is made directly. */
export const CHOOSE = `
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

let current: AbortController | undefined
/** The Mac's own folder window: a browser never tells a page where a folder is. Undefined when cancelled. Only one is open at a time. */
export function chooseFolder(prompt: string, signal: AbortSignal): Promise<string | undefined> {
  if (process.platform !== 'darwin') throw new Error('Type or paste the folder path instead.')
  current?.abort()
  const mine = current = new AbortController(), folder = usual()
  return new Promise((done, fail) => execFile('osascript', ['-l', 'JavaScript', '-e', CHOOSE, '--', prompt, existsSync(folder) ? folder : ''], { signal: AbortSignal.any([signal, mine.signal]) }, (e, out) => {
    if (current === mine) current = undefined
    if (e && e.name !== 'AbortError') return fail(new Error('The folder window could not be opened. Paste the folder path instead.'))
    done(e ? undefined : out.replace(/\n$/, '') || undefined)
  }))
}
