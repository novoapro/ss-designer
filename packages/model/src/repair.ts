import { footerNeedsRepair, readAutoloop, readLoopIndex, repairFooter, sameBytes, writeAutoloop, type AutoloopFile, type MovementBlock } from '@ssd/codec'
import { sameFiles } from './linked.ts'
import type { Project } from './schema.ts'
import type { Files } from './translate.ts'

/** SoundSwitch shows the first loops of each bank on its pads, and keeps exactly those in the first 32 slots. */
const PADS = 8, FIRST = 32, LAST = 128
const LISTS = ['SoundSwitchAutoLoops.bin', 'SoundSwitchAutoLoopsEx.bin'] as const
const fileOf = (slot: number) => `SSAutoLoop${slot}.ssfile`

/**
 * Which loops are in the wrong part of the slots, as old slot to new slot (counted from 1).
 * SoundSwitch does this itself on opening a project, by renaming files, and updates its lists only later. Done here first, there is nothing for it to move.
 */
export function misplaced(banks: number[][]): Map<number, number> {
  const used = new Set(banks.flat()), pads = new Set(banks.flatMap((b) => b.slice(0, PADS))), up = (a: number, b: number) => a - b
  const inwards = [...pads].filter((s) => s > FIRST).sort(up), outwards = [...used].filter((s) => s <= FIRST && !pads.has(s)).sort(up)
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((s) => !used.has(s))
  const low = [...outwards, ...range(1, FIRST)], high = [...inwards, ...range(FIRST + 1, LAST)]
  return new Map([...inwards.map((s, i) => [s, low[i]!] as const), ...outwards.map((s, i) => [s, high[i]!] as const)])
}

/** The project with every loop in a slot SoundSwitch agrees with. */
export function arrangeSlots(p: Project): Project {
  const slot = new Map(p.autoloops.map((l) => [l.id, l.slot])), moves = misplaced(p.banks.banks.map((b) => b.loops.map((id) => slot.get(id)!)))
  return moves.size ? { ...p, autoloops: p.autoloops.map((l) => ({ ...l, slot: moves.get(l.slot) ?? l.slot })).sort((a, b) => a.slot - b.slot) } : p
}

/** Takes back the renaming when SoundSwitch has moved the files but not written its lists yet, which would put names on the wrong loops. */
function untangle(files: Files, last: Files): Files {
  if (!LISTS.every((n) => files.has(n) && last.has(n) && sameBytes(files.get(n)!, last.get(n)!))) return files
  const moves = [...misplaced(readLoopIndex(last.get(LISTS[1])!).order.map((o) => o.map((s) => s + 1)))]
  const is = (at: number, was: number) => { const a = files.get(fileOf(at)), b = last.get(fileOf(was)); return !!a && !!b && sameBytes(a, b) }
  if (moves.filter(([from, to]) => is(to, from)).length <= moves.filter(([from]) => is(from, from)).length) return files
  const out = new Map(files)
  for (const [from, to] of moves) { out.delete(fileOf(from)); out.delete(fileOf(to)) }
  for (const [from, to] of moves) { const f = files.get(fileOf(to)); if (f) out.set(fileOf(from), f) }
  return out
}

const movementsOf = (f: AutoloopFile): MovementBlock[][] => [f.main.movements, ...f.sections.flatMap((s) => s.tracks.map((t) => t.movements))]
const alike = (a: MovementBlock[], b: MovementBlock[]) => a.length === b.length && a.every((m, i) => { const o = b[i]!; return m.start === o.start && m.end === o.end && m.params.every((v, k) => v === o.params[k]) })

/** Exports before December 24, 2026 named the movement shapes wrongly, so SoundSwitch dropped them when it saved such a loop. The last export still has them. */
function restoreShapes(files: Files, last: Files): Files {
  const out = new Map(files)
  let known: MovementBlock[][] | undefined
  for (const [name, bytes] of files) {
    if (!name.endsWith('.ssfile') || (last.has(name) && sameBytes(bytes, last.get(name)!))) continue
    let file: AutoloopFile
    try { file = readAutoloop(bytes) } catch { continue } // reported when the project is read
    const lost = movementsOf(file).filter((l) => l.some((m) => m.shape < 0))
    if (!lost.length) continue
    known ??= [...last].filter(([n]) => n.endsWith('.ssfile')).sort(([a], [b]) => Number(b === name) - Number(a === name)).flatMap(([, b]) => movementsOf(readAutoloop(b)).filter((l) => l.length))
    const here = last.has(name) ? movementsOf(readAutoloop(last.get(name)!)) : []
    for (const list of lost) {
      const from = [...here, ...known].find((l) => alike(list, l))
      list.forEach((m, i) => { if (m.shape < 0 && from) m.shape = from[i]!.shape })
    }
    repairFooter(file, 'Default')
    out.set(name, writeAutoloop(file))
  }
  return out
}

/** A loop that is still listed as it was but whose file is gone was not deleted there: the folder is only partly saved or synced. */
function restoreMissing(files: Files, last: Files): Files {
  const out = new Map(files)
  for (const n of LISTS) {
    if (!files.has(n) || !last.has(n)) continue
    const before = readLoopIndex(last.get(n)!).entries
    for (const e of readLoopIndex(files.get(n)!).entries) {
      const f = fileOf(e.slot + 1)
      if (!files.has(f) && last.has(f) && before.some((b) => b.slot === e.slot && b.name === e.name)) out.set(f, last.get(f)!)
    }
  }
  return out
}

/** What the user has in SoundSwitch, without the damage older exports led to. */
export const repaired = (files: Files, last: Files): Files => restoreShapes(restoreMissing(untangle(files, last), last), last)
/** Whether the files in SoundSwitch's folder need another export to be right. */
export const damaged = (raw: Files, fixed: Files) => !sameFiles(raw, fixed) || [...raw].some(([n, b]) => n.endsWith('.ssfile') && footerNeedsRepair(b))
