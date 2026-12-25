import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { move } from './platform.ts'

/** Inside a project's own folder: pictures and PDFs of fixture manuals. A file never changes once stored, so undo can always bring its place in the AI Context back. */
export const MANUALS = 'manuals'

const starts = (b: Uint8Array, text: string, at = 0) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0))
/** Decided by content, not by name, so what is stored is something the app can show and an agent can open. */
function kindOf(b: Uint8Array): string | undefined {
  if (starts(b, '\x89PNG')) return 'png'
  if (starts(b, '\xff\xd8\xff')) return 'jpg'
  if (starts(b, 'GIF8')) return 'gif'
  if (starts(b, 'RIFF') && starts(b, 'WEBP', 8)) return 'webp'
  return starts(b, '%PDF-') ? 'pdf' : undefined
}

/** Returns the name it is kept under. The same file twice is kept once. */
export function storeManual(dir: string, name: string, bytes: Uint8Array): string {
  const kind = kindOf(bytes)
  if (!kind) throw new Error('This is not a PNG, JPEG, WebP or GIF picture or a PDF. Save it as one of those first.')
  const base = name.replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'manual'
  const file = `${base}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.${kind}`, at = join(dir, MANUALS, file)
  if (!existsSync(at)) { mkdirSync(join(dir, MANUALS), { recursive: true }); writeFileSync(`${at}.new`, bytes); move(`${at}.new`, at) }
  return file
}
