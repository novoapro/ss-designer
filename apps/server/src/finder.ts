import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { folderWindow, isSoundSwitchProject } from '@ssd/model'

const usual = () => process.env.SSD_SOUNDSWITCH_DIR ?? join(homedir(), 'Music/SoundSwitch')

/** SoundSwitch projects in the folder where SoundSwitch keeps them. */
export function findProjects(folder = usual()): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter((n) => n.endsWith('.ssproj') && isSoundSwitchProject(join(folder, n))).sort().map((n) => join(folder, n))
}

let current: AbortController | undefined
/** The computer's own folder window: a browser never tells a page where a folder is. Undefined when cancelled. Only one is open at a time. */
export async function chooseFolder(prompt: string, signal: AbortSignal): Promise<string | undefined> {
  current?.abort()
  const mine = current = new AbortController(), folder = usual()
  try { return await folderWindow(prompt, existsSync(folder) ? folder : '', AbortSignal.any([signal, mine.signal])) } finally { if (current === mine) current = undefined }
}
