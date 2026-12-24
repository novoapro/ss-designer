import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readSource, writeProject, type Files, type Project, type Workspace } from '../src/index.ts'
export * from '../src/index.ts'
export const translateFor = (files: Files, edit: (p: Project) => void): Files => { const s = readSource(files), p = structuredClone(s.project); edit(p); return writeProject(s, p, { clean: false }).files }
/** Opens these files as a SoundSwitch project in a folder of its own. */
export const openFiles = (ws: Workspace, files: Files, name = 'Show.ssproj'): string => {
  mkdirSync(ws.root, { recursive: true })
  const dir = join(mkdtempSync(join(ws.root, '.shows-')), name)
  mkdirSync(dir)
  for (const [n, b] of files) if (!n.includes('/')) writeFileSync(join(dir, n), b)
  return ws.open(dir)
}
