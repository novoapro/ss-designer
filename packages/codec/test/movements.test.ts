import { expect, it } from 'vitest'
import { footerNeedsRepair, readAutoloop, repairFooter, SHAPES_GUID, writeAutoloop } from '../src/index.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const raw = new Uint8Array(readFileSync(join(import.meta.dirname, '../../../../Home.ssproj/SSAutoLoop1.ssfile')))
it('reads and writes movements that SoundSwitch saved without a shape, next to ones that have it', () => {
  const file = readAutoloop(raw), all = [...file.main.movements, ...file.sections.flatMap((s) => s.tracks.flatMap((t) => t.movements))]
  expect(all.length).toBeGreaterThan(2)
  all[0]!.shape = -1; all[2]!.shape = -1
  const bytes = writeAutoloop(file), back = readAutoloop(bytes)
  expect(back).toEqual(file)
  expect(writeAutoloop(back)).toEqual(bytes)
})
it('marks the shapes the way SoundSwitch does, and repairs files that do not', () => {
  const file = readAutoloop(raw)
  expect([file.footer!.guid, footerNeedsRepair(raw), repairFooter(file, 'Default')]).toEqual([SHAPES_GUID, false, false])
  file.footer!.guid = '2979B4E8-CE7C-4151-8BBE-716A8DD523FD'
  expect([footerNeedsRepair(writeAutoloop(file)), repairFooter(file, 'Default')]).toEqual([true, true])
  expect(writeAutoloop(file)).toEqual(raw)
  file.footer = null
  expect([repairFooter(file, 'Default'), file.footer]).toEqual([true, { guid: SHAPES_GUID, venueName: 'Default' }])
})
