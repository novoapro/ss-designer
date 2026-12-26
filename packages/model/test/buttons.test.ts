import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { BUTTON_FILES, readButtons, readVenueButtons, writeButtons, writeVenueButtons, type Button } from '@ssd/codec'
import { paintButtons, forgetButtons, planButtons, shownButtons, wantedButtons } from '../src/buttons.ts'
import { applyChanges, diffProjects } from '../src/changes.ts'
import type { Project } from '../src/schema.ts'

const root = mkdtempSync(join(tmpdir(), 'ssd-buttons-')), VENUE = '7623869E-143C-440C-B450-61FA72EDAC80'
afterAll(() => rmSync(root, { recursive: true, force: true }))
const LOOP = 'SoundSwitch.Controls.AutoLoopsPlayAutoloop', LOOK = 'SoundSwitch.Controls.StaticOverride'
const grey = (name: string, flag = 0): Button => ({ name, colour: '#808080', flag }), sorted = (l: Button[]) => l.sort((a, b) => (a.name < b.name ? -1 : 1))
let n = 0
const setup = (looks = true) => {
  const dir = join(root, String(++n)), at = (f: keyof typeof BUTTON_FILES) => join(dir, 'recordable', BUTTON_FILES[f]), range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i)
  mkdirSync(join(dir, 'recordable'), { recursive: true })
  writeFileSync(at('first'), writeButtons(sorted([...range(0, 32).flatMap((i) => [grey(LOOP + i), grey(LOOK + i, 1)]), grey('SoundSwitch.Controls.TapBPM')])))
  writeFileSync(at('rest'), writeButtons(sorted([0, 1, 2, 3].flatMap((b) => range(b * 32 + 8, b * 32 + 32)).map((i) => grey(LOOP + i)))))
  if (looks) writeFileSync(at('looks'), writeVenueButtons([{ venue: '{OTHER}', buttons: [grey(LOOK + 0)] }, { venue: `{${VENUE}}`, buttons: [grey(LOOK + 0, 1)] }]))
  const bytes = (f: keyof typeof BUTTON_FILES) => new Uint8Array(readFileSync(at(f)))
  return { dir, at, bytes, list: () => [...readButtons(bytes('first')), ...readButtons(bytes('rest'))].filter((b) => b.colour !== '#808080').map((b) => `${b.name.split('.')[2]} ${b.colour}`), looks: () => readVenueButtons(bytes('looks')) }
}
const loop = (id: string, slot: number, buttonColour?: string) => ({ schema: 'autoloop/v1', id, slot, name: id, lengthBeats: 32, ...(buttonColour ? { about: { buttonColour } } : {}), main: {}, tracks: [] })
const look = (id: string, slot: number, buttonColour?: string) => ({ schema: 'static-look/v1', id, slot, name: id, ...(buttonColour ? { about: { buttonColour } } : {}), fixtures: [] })
const project = (banks: string[][], autoloops: unknown[], staticLooks: unknown[] = []) => ({
  venue: { fixtures: [], positions: [], attributeCues: [], lookSlots: 128 }, context: { fixtures: {}, models: {}, positions: {}, attributeCues: {} },
  banks: { banks: banks.map((loops, i) => ({ number: i + 1, name: `Bank ${i + 1}`, loops })) }, autoloops, staticLooks,
}) as unknown as Project

it('reads back what it writes, and refuses anything else', () => {
  const list = [{ name: 'a', colour: '#0A1B2C', flag: 1 }, { name: 'b', colour: '#FF0000', flag: 0 }], bytes = writeButtons(list)
  expect(readButtons(bytes)).toEqual(list)
  // As SoundSwitch wrote it: blue first, then green, red, opaque and the flag.
  expect(Buffer.from(writeButtons([{ name: 'X', colour: '#FB1010', flag: 0 }])).toString('hex')).toBe('efbeadde0100080338010100000000000000050338015800' + '1010fbff00' + 'efbeadde')
  expect(() => readButtons(bytes.slice(0, -1))).toThrow(/button colours/)
  expect(() => readButtons(Uint8Array.from([...bytes, 0]))).toThrow(/button colours/)
})
it('keeps a see-through button as it is, and still sets the others', () => {
  // SoundSwitch wrote this one with an opacity of 106.
  const s = setup(), repeat: Button = { name: 'SoundSwitch.Controls.RepeatAutoLoop', colour: '#FFFFFF', alpha: 106, flag: 1 }
  writeFileSync(s.at('first'), writeButtons(sorted([...readButtons(s.bytes('first')), repeat])))
  const plan = planButtons(s.dir, VENUE, { 'look 0': '#FF0000' })
  expect(plan).toMatchObject({ changed: 1 })
  expect(plan.problem).toBeUndefined()
  paintButtons(s.dir, plan, join(s.dir, 'backup'))
  expect(readButtons(s.bytes('first'))).toContainEqual(repeat)
  expect(s.looks()[1]!.buttons[0]!.colour).toBe('#FF0000')
  // A colour chosen here is always opaque.
  writeFileSync(s.at('first'), writeButtons([{ ...grey(LOOP + 0), colour: '#FF0000', alpha: 106 }]))
  paintButtons(s.dir, planButtons(s.dir, VENUE, { 'loop 0': '#FF0000' }), join(s.dir, 'backup'))
  expect(readButtons(s.bytes('first'))).toEqual([{ name: LOOP + 0, colour: '#FF0000', flag: 0 }])
})
it('goes by the place in the bank, not the slot, and by the slot of a look', () => {
  const nine = Array.from({ length: 9 }, (_, i) => `b${i}`)
  const p = project([['a'], nine], [loop('a', 77, '#ff0000'), ...nine.map((id, i) => loop(id, i + 1, i === 1 ? '#00FF00' : i === 8 ? '#0000FF' : undefined))], [look('l', 4, '#FFFFFF'), look('m', 50, '#FF00FF')])
  expect(wantedButtons(p)).toEqual({ 'loop 0': '#FF0000', 'loop 33': '#00FF00', 'loop 40': '#0000FF', 'look 3': '#FFFFFF', 'look 49': '#FF00FF' })
  const s = setup(), other = s.looks()[0], plan = planButtons(s.dir, VENUE, wantedButtons(p))
  expect(plan.changed).toBe(5)
  const was = s.bytes('first')
  paintButtons(s.dir, plan, join(s.dir, 'backup'))
  // Pad 2 of bank 2 is number 9 in the file with the first 8 pads of every bank.
  expect(s.list().sort()).toEqual(['AutoLoopsPlayAutoloop0 #FF0000', 'AutoLoopsPlayAutoloop40 #0000FF', 'AutoLoopsPlayAutoloop9 #00FF00', 'StaticOverride3 #FFFFFF'])
  expect(s.looks()[0]).toEqual(other)
  expect(s.looks()[1]!.buttons.map((b) => [b.name.replace(LOOK, ''), b.colour, b.flag])).toEqual([['0', '#808080', 1], ['3', '#FFFFFF', 0], ['49', '#FF00FF', 0]])
  expect(new Uint8Array(readFileSync(join(s.dir, 'backup/recordable', BUTTON_FILES.first)))).toEqual(was)
  expect(planButtons(s.dir, VENUE, wantedButtons(p))).toMatchObject({ changed: 0, files: new Map() })
})
it('leaves alone what nobody chose here, and what the user picked in SoundSwitch since', () => {
  const s = setup(), want = { 'look 0': '#FF0000' }
  expect(planButtons(s.dir, VENUE, {}).files.size).toBe(0)
  expect(planButtons(s.dir, VENUE, want, want).changed).toBe(0)
  expect(planButtons(s.dir, VENUE, { 'look 0': '#00FF00' }, want).changed).toBe(1)
})
it('shows the colour a button will have, and takes choosing the same one again as new', () => {
  const s = setup(), nine = Array.from({ length: 9 }, (_, i) => `b${i}`)
  const p = project([['a'], nine], [loop('a', 1, '#FF0000'), ...nine.map((id, i) => loop(id, i + 2))], [look('l', 1), look('m', 2), look('k', 3, '#00FF00')])
  const only = (o: Record<string, string>) => ({ a: o.a, b1: o.b1, b8: o.b8, l: o.l, m: o.m, k: o.k })
  expect(only(shownButtons(p, s.dir, VENUE).colours)).toEqual({ a: '#FF0000', b1: '#808080', b8: '#808080', l: '#808080', m: undefined, k: '#00FF00' })
  // Exported as red, grey in SoundSwitch now: the user changed it there.
  const last = { 'loop 0': '#FF0000' }
  expect(shownButtons(p, s.dir, VENUE, last).colours.a).toBe('#808080')
  expect(planButtons(s.dir, VENUE, wantedButtons(p), forgetButtons(p, ['a'], last)).changed).toBe(2)
  expect(shownButtons(p, undefined, VENUE).colours).toEqual({ a: '#FF0000', k: '#00FF00' })
})
it('starts the list of looks when there is none, and says so when it cannot set colours', () => {
  const s = setup(false)
  paintButtons(s.dir, planButtons(s.dir, VENUE, { 'look 40': '#FF0000' }), join(s.dir, 'backup'))
  expect(s.looks()).toEqual([{ venue: `{${VENUE}}`, buttons: [{ name: `${LOOK}40`, colour: '#FF0000', flag: 0 }] }])
  writeFileSync(s.at('rest'), 'something else')
  expect(planButtons(s.dir, VENUE, { 'look 40': '#00FF00' })).toMatchObject({ changed: 0, files: new Map(), problem: expect.stringContaining('could not be read') })
  expect(planButtons(join(root, 'nowhere'), VENUE, { 'loop 0': '#00FF00' }).problem).toContain('Open it once in SoundSwitch')
  expect(existsSync(join(root, 'nowhere'))).toBe(false)
})
it('agents set them one by one, never black, and the rest of the description stays', () => {
  const p = project([['a']], [{ ...loop('a', 1), about: { request: 'calm' } }], [look('l', 1, '#FF0000')])
  const q = applyChanges(p, { buttonColours: { a: '#00ff00', l: null } })
  expect([q.autoloops[0]!.about, q.staticLooks[0]!.about]).toEqual([{ request: 'calm', buttonColour: '#00FF00' }, undefined])
  expect(diffProjects(p, q).map((d) => d.details)).toEqual([['button colour #00FF00'], ['button colour no longer set']])
  const wrong: Record<string, string>[] = [{ a: '#000000' }, { a: 'red' }, { nothing: '#FF0000' }]
  for (const bad of wrong) expect(() => applyChanges(p, { buttonColours: bad })).toThrow()
})
it('sets the mode of a look without touching its colour, and the colour without touching the mode', () => {
  const s = setup(), p = applyChanges(project([], [], [look('a', 1), look('b', 2), look('c', 40), look('d', 41, '#FF0000')]), { buttonModes: { a: 'press', b: 'press', c: 'toggle', d: 'toggle' } })
  expect(shownButtons(project([], [], [look('a', 1), look('b', 2)]), s.dir, VENUE).modes).toEqual({ a: 'toggle', b: 'press' })
  const plan = planButtons(s.dir, VENUE, wantedButtons(p))
  // The second look's older copy, among the first 32, was still in toggle mode.
  expect(plan.changed).toBe(4)
  paintButtons(s.dir, plan, join(s.dir, 'backup'))
  expect(s.looks()[1]!.buttons.map((b) => [b.name.replace(LOOK, ''), b.colour, b.flag])).toEqual([['0', '#808080', 0], ['39', '#000000', 1], ['40', '#FF0000', 1]])
  expect(readButtons(s.bytes('first')).filter((b) => b.name === `${LOOK}0` || b.name === `${LOOK}2`).map((b) => [b.colour, b.flag])).toEqual([['#808080', 0], ['#808080', 1]])
  expect(shownButtons(p, s.dir, VENUE, wantedButtons(p))).toEqual({ colours: { a: '#808080', d: '#FF0000' }, modes: { a: 'press', b: 'press', c: 'toggle', d: 'toggle' } })
  // Switched in SoundSwitch since: shown as it is there, and left alone until chosen again.
  const last = { ...wantedButtons(p), 'mode 0': 'toggle' }, q = applyChanges(p, { buttonModes: { a: 'toggle' } })
  expect(shownButtons(q, s.dir, VENUE, last).modes.a).toBe('press')
  expect(planButtons(s.dir, VENUE, wantedButtons(q), last).changed).toBe(0)
  expect(planButtons(s.dir, VENUE, wantedButtons(q), forgetButtons(q, [], last, ['a'])).changed).toBe(1)
  expect(diffProjects(p, q).map((d) => d.details)).toEqual([['button mode toggle']])
  expect(() => applyChanges(project([['l']], [loop('l', 1)]), { buttonModes: { l: 'press' } })).toThrow()
})
