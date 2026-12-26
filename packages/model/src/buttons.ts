import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { move } from './platform.ts'
import { BUTTON_FILES, readButtons, readVenueButtons, sameBytes, writeButtons, writeVenueButtons, type Button } from '@ssd/codec'
import type { Project } from './schema.ts'

const FOLDER = 'recordable', LOOP = 'SoundSwitch.Controls.AutoLoopsPlayAutoloop', LOOK = 'SoundSwitch.Controls.StaticOverride'
const BANK = 32, PADS = 8, BANKS = 4
/** Button to colour: "loop 40" is the 9th pad of the second bank, "look 3" the look in slot 4. "mode 3" is how that look's button works. Looks of another venue than the main one have its id behind the number. */
export type ButtonColours = Record<string, string>
export type ButtonMode = 'toggle' | 'press'
const NONE = '#000000'

/** The colours and modes this project asks for. SoundSwitch goes by a loop's place in its bank, and by a look's slot. */
export function wantedButtons(p: Project): ButtonColours {
  return Object.fromEntries([...places(p).flatMap(({ button, colour }) => (colour ? [[button, colour]] : [])), ...p.staticLooks.flatMap((l) => (l.about?.buttonMode ? [[modeOf(p, l), l.about.buttonMode]] : []))])
}
const spot = (p: Project, l: { slot: number; venue?: string | undefined }) => `${l.slot - 1}${l.venue && l.venue !== p.venue.id ? ` ${l.venue}` : ''}`
const modeOf = (p: Project, l: { slot: number; venue?: string | undefined }) => `mode ${spot(p, l)}`
function places(p: Project) {
  const out: { id: string; button: string; colour: string | undefined }[] = [], loops = new Map(p.autoloops.map((l) => [l.id, l]))
  p.banks.banks.slice(0, BANKS).forEach((b, bank) => b.loops.slice(0, BANK).forEach((id, pad) => out.push({ id, button: `loop ${bank * BANK + pad}`, colour: loops.get(id)?.about?.buttonColour?.toUpperCase() })))
  for (const l of p.staticLooks) out.push({ id: l.id, button: `look ${spot(p, l)}`, colour: l.about?.buttonColour?.toUpperCase() })
  return out
}
/** Choosing a colour or mode again counts as new, even the one exported last: the button may have been changed in SoundSwitch since. */
export function forgetButtons(p: Project, ids: string[], last: ButtonColours, modes: string[] = []): ButtonColours {
  const gone = new Set([...places(p).filter((x) => ids.includes(x.id)).map((x) => x.button), ...p.staticLooks.filter((l) => modes.includes(l.id)).map((l) => modeOf(p, l))])
  return Object.fromEntries(Object.entries(last).filter(([k]) => !gone.has(k)))
}
/** The colour of each loop and look and the mode of each look after an export, by id. No colour for a button SoundSwitch has none for. */
export function shownButtons(p: Project, dir: string | undefined, venue: string, last: ButtonColours = {}): { colours: Record<string, string>; modes: Record<string, ButtonMode> } {
  const now = new Map<string, string>(), read = (name: string) => new Uint8Array(readFileSync(join(dir!, FOLDER, name)))
  const attempt = (f: () => void) => { try { if (dir) f() } catch { /* not there yet, or not readable: only what was chosen here shows */ } }
  const number = (name: string, kind: string) => (name.startsWith(kind) ? Number(name.slice(kind.length)) : NaN)
  attempt(() => { for (const b of readButtons(read(BUTTON_FILES.first))) { const n = number(b.name, LOOP); if (n < PADS * BANKS) now.set(`loop ${Math.floor(n / PADS) * BANK + (n % PADS)}`, b.colour) } })
  attempt(() => { for (const b of readButtons(read(BUTTON_FILES.rest))) { const n = number(b.name, LOOP); if (n % BANK >= PADS) now.set(`loop ${n}`, b.colour) } })
  attempt(() => { for (const v of readVenueButtons(read(BUTTON_FILES.looks))) for (const b of v.buttons) { const n = number(b.name, LOOK), at = v.venue === `{${venue}}` ? `${n}` : `${n} ${v.venue.slice(1, -1)}`; if (n >= 0) now.set(`look ${at}`, b.colour).set(`mode ${at}`, b.flag ? 'toggle' : 'press') } })
  const after = (button: string, mine: string | undefined) => { const there = now.get(button); return mine && (last[button] !== mine || !there) ? mine : there }
  return {
    colours: Object.fromEntries(places(p).flatMap(({ id, button, colour }) => { const c = after(button, colour); return c && c !== NONE ? [[id, c]] : [] })),
    // SoundSwitch starts a look's button in press mode.
    modes: Object.fromEntries(p.staticLooks.map((l) => [l.id, after(modeOf(p, l), l.about?.buttonMode) === 'toggle' ? 'toggle' : 'press'])),
  }
}

export interface ButtonPlan { files: Map<string, Uint8Array>; changed: number; problem?: string }
/**
 * What to write so the buttons get these colours and modes. One that was exported before and has not changed here since is left alone,
 * so one the user picked in SoundSwitch afterwards stays.
 */
export function planButtons(dir: string, venue: string, want: ButtonColours, last: ButtonColours = {}): ButtonPlan {
  const todo = Object.entries(want).filter(([k, c]) => last[k] !== c), files: ButtonPlan['files'] = new Map(), none = { files, changed: 0 }
  if (!todo.length) return none
  const read = (name: string) => { const at = join(dir, FOLDER, name); return existsSync(at) ? new Uint8Array(readFileSync(at)) : undefined }
  const raw = { first: read(BUTTON_FILES.first), rest: read(BUTTON_FILES.rest), looks: read(BUTTON_FILES.looks) }
  if (!raw.first || !raw.rest) return { ...none, problem: 'This project has no button colours or modes yet. Open it once in SoundSwitch, quit, and export again.' }
  try {
    const first = readButtons(raw.first), rest = readButtons(raw.rest), venues = raw.looks ? readVenueButtons(raw.looks) : []
    const changed = new Set<string>()
    const put = (list: Button[], name: string, set: { colour: string; alpha: undefined } | { flag: number }, of = '') => {
      const b = list.find((x) => x.name === name), next = { name, colour: NONE, flag: 0, ...b, ...set }
      if (next.colour === (b?.colour ?? NONE) && next.flag === (b?.flag ?? 0) && next.alpha === b?.alpha) return
      if (b) Object.assign(b, next)
      else { list.push(next); list.sort((a, c) => (a.name < c.name ? -1 : 1)) }
      changed.add(`${of} ${name}`)
    }
    for (const [k, value] of todo) {
      const [kind, n, other] = k.split(' '), key = `{${other ?? venue}}`, at = Number(n), pad = at % BANK, set = kind === 'mode' ? { flag: value === 'toggle' ? 1 : 0 } : { colour: value, alpha: undefined }
      if (kind === 'loop') pad < PADS ? put(first, `${LOOP}${Math.floor(at / BANK) * PADS + pad}`, set) : put(rest, `${LOOP}${at}`, set)
      else {
        let mine = venues.find((v) => v.venue === key)
        if (!mine) { venues.push(mine = { venue: key, buttons: [] }); venues.sort((a, b) => (a.venue < b.venue ? -1 : 1)) }
        put(mine.buttons, `${LOOK}${at}`, set, other)
        // The older file knows of no venues.
        if (at < BANK && !other) put(first, `${LOOK}${at}`, set)
      }
    }
    for (const [name, was, now] of [[BUTTON_FILES.first, raw.first, writeButtons(first)], [BUTTON_FILES.rest, raw.rest, writeButtons(rest)], ...(venues.length ? [[BUTTON_FILES.looks, raw.looks, writeVenueButtons(venues)] as const] : [])] as const)
      if (!was || !sameBytes(was, now)) files.set(name, now)
    return { files, changed: changed.size }
  } catch (e) { return { ...none, problem: `The button colours and modes were left as they are, because their file could not be read (${(e as Error).message}).` } }
}

/** Keeps the old files in `backup`, then puts each new one in place whole. */
export function paintButtons(dir: string, plan: ButtonPlan, backup: string) {
  if (!plan.files.size) return
  const old = join(backup, FOLDER)
  mkdirSync(old, { recursive: true })
  for (const name of plan.files.keys()) if (existsSync(join(dir, FOLDER, name))) copyFileSync(join(dir, FOLDER, name), join(old, name))
  for (const [name, bytes] of plan.files) { writeFileSync(join(old, `${name}.new`), bytes); move(join(old, `${name}.new`), join(dir, FOLDER, name)) }
}
