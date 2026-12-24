import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAutoloop, readLoopIndex, writeAutoloop } from '@ssd/codec'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { readTranslated, translatedOnly } from '../src/linked.ts'
import { damaged, repaired } from '../src/repair.ts'
import { arrangeSlots, misplaced, readSource, translateFor, Workspace, writeFolder, type Files, type Project } from './helpers.ts'
import { showFiles, writeFiles } from '../../../testkit/show.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'ssd-repair-')))
beforeAll(() => { process.env.SSD_SOUNDSWITCH_CLOSED = '1' })
afterAll(() => rmSync(root, { recursive: true, force: true }))
const files = translatedOnly(showFiles())
/** What a user sees: names and contents in bank order, wherever they are stored. */
const show = (p: Project) => p.banks.banks.map((b) => b.loops.map((id) => { const { id: _i, slot: _s, ...l } = p.autoloops.find((x) => x.id === id)!; return l }))
const reversed = (p: Project) => { for (const b of p.banks.banks) b.loops.reverse() }
/** SoundSwitch on opening a project: renames the files and leaves its lists for later. */
const asSoundSwitchMoves = (from: Files): Files => {
  const moves = misplaced(readLoopIndex(from.get('SoundSwitchAutoLoopsEx.bin')!).order.map((o) => o.map((s) => s + 1))), out = new Map(from)
  for (const a of moves.keys()) out.delete(`SSAutoLoop${a}.ssfile`)
  for (const [a, b] of moves) out.set(`SSAutoLoop${b}.ssfile`, from.get(`SSAutoLoop${a}.ssfile`)!)
  return out
}

it('knows the slots SoundSwitch wants: the first 8 of each bank in 1 to 32, the rest after', () => {
  const p = readSource(files).project
  expect(arrangeSlots(p)).toBe(p) // SoundSwitch's own project already is
  const r = structuredClone(p); reversed(r)
  const fixed = arrangeSlots(r), slot = (id: string) => fixed.autoloops.find((l) => l.id === id)!.slot
  for (const b of fixed.banks.banks) b.loops.forEach((id, i) => expect(slot(id) <= 32).toBe(i < 8))
  expect(new Set(fixed.autoloops.map((l) => l.slot)).size).toBe(p.autoloops.length)
  expect([show(fixed), arrangeSlots(fixed)]).toEqual([show(r), fixed])
})
it('takes back a renaming whose lists were never written, and nothing else', () => {
  const last = translateFor(files, reversed), moved = asSoundSwitchMoves(last)
  expect(show(readSource(moved).project)).not.toEqual(show(readSource(last).project))
  expect(show(readSource(repaired(moved, last)).project)).toEqual(show(readSource(last).project))
  expect([repaired(last, last), damaged(last, last), damaged(moved, repaired(moved, last))]).toEqual([last, false, true])
})
it('brings back movement shapes that were dropped, from the last export', () => {
  const name = 'SSAutoLoop1.ssfile', file = readAutoloop(files.get(name)!), now = new Map(files)
  for (const m of file.main.movements) m.shape = -1
  file.masterIntensity = 0.5
  now.set(name, writeAutoloop(file))
  const back = readAutoloop(repaired(now, files).get(name)!)
  expect([back.main.movements, back.masterIntensity]).toEqual([readAutoloop(files.get(name)!).main.movements, 0.5])
})
it('keeps every loop itself through reordering, exporting, changes in SoundSwitch and importing', () => {
  const dir = join(root, 'Show.ssproj'); writeFiles(dir, showFiles())
  const ws = new Workspace(join(root, 'data')), id = ws.open(dir)
  for (let round = 0; round < 2; round++) {
    ws.begin(id, 'reorder'); ws.apply(id, { move: ws.load(id).banks.banks.map((b) => ({ loop: b.loops.at(-1)!, bank: b.number, position: 1 })) })
    ws.save(id)
    const mine = ws.load(id), out = readTranslated(dir)
    expect([ws.incoming(id), show(readSource(out).project)]).toEqual([undefined, show(mine).map((b) => b.map(({ about: _a, ...l }) => l))])
    writeFolder(dir, translateFor(out, (p) => { p.autoloops[5]!.name = `Theirs ${round}` }))
    ws.begin(id, 'edit'); ws.apply(id, { rename: { [mine.autoloops[9]!.id]: `Mine ${round}` } })
    const want = show(ws.load(id)).map((b) => b.map((l) => (l.name === mine.autoloops[5]!.name ? { ...l, name: `Theirs ${round}` } : l)))
    const found = ws.incoming(id)!
    expect([found.conflicts, found.changes.length]).toEqual([[], 1])
    ws.import(id, {}); expect(show(ws.load(id))).toEqual(want)
    ws.save(id); expect(show(readSource(readTranslated(dir)).project)).toEqual(want.map((b) => b.map(({ about: _a, ...l }) => l)))
  }
})
