import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { contextOf, planText, SHOW, toolsIn, toolsOf, Workspace, type Changes } from '@ssd/model'
import { showFiles, writeFiles } from '../../../testkit/show.ts'

const root = mkdtempSync(join(tmpdir(), 'ssd-plan-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const open = (name: string) => { const at = join(root, `${name}.ssproj`); writeFiles(at, showFiles()); const ws = new Workspace(join(root, name)), id = ws.open(at); ws.begin(id, 'x'); return { ws, id } }
const loop = (more: object = {}, main: object = {}) => ({ schema: 'autoloop/v1', id: 'new-loop', name: 'New loop', bank: 1, lengthBeats: 32, tracks: [], about: { context: 'The first drop', energy: 'peak' }, main: { intensity: [{ beat: 0, percent: 50 }], ...main }, ...more })
const as = (c: object) => c as unknown as Changes
const GOAL = { [SHOW]: 'A wedding that peaks at midnight' }

describe('everything an agent makes has a goal towards the show', () => {
  const { ws, id } = open('goal'), p = ws.load(id), left = p.venue.positions.find((x) => x.name === 'Stage Left')!, cue = (name: string) => p.venue.attributeCues.find((x) => x.name === name)!
  const agent = (c: object) => ws.apply(id, as(c), { purpose: true }), refused = (c: object) => { try { agent(c) } catch (e) { return `${(e as Error).message}\n${JSON.stringify((e as { issues?: unknown }).issues)}` } return 'not refused' }
  it('asks for the goal of the show, and of the loop with its energy', () => {
    expect(refused({ autoloops: [loop()] })).toContain('the show has no goal yet')
    const why = refused({ contextOn: GOAL, autoloops: [loop({ about: {} })] })
    expect(why).toContain('has no goal: say in about.context'); expect(why).toContain('needs about.energy'); expect(why).not.toContain('the show has no goal')
    expect(ws.load(id).autoloops.some((l) => l.id === 'new-loop')).toBe(false)
  })
  it('asks for the purpose and role of a new position, and the purpose of an old one before it is used', () => {
    const why = refused({ positions: [{ name: 'Balcony', aim: left.aim }] })
    expect(why).toContain('has no purpose'); expect(why).toContain('has no role')
    const use = { autoloops: [loop({}, { positions: [{ beat: 0, position: left.id }] })] }
    expect(refused({ contextOn: GOAL, ...use })).toContain('nothing says what it is for')
    expect(refused({ contextOn: { ...GOAL, [left.id]: 'Where the band stands' }, ...use })).toBe('not refused')
    expect(contextOf(ws.load(id), SHOW)).toBe(GOAL[SHOW])
    expect(ws.diff(id).some((d) => JSON.stringify(d).includes('the goal of the show'))).toBe(true)
  })
  it('says when a loop leaves out what its energy calls for, and not when it is there', () => {
    expect(toolsOf(ws.load(id))).toEqual(['movement', 'strobe', 'smoke'])
    const said = (l: object, more: object = {}) => agent({ ...more, autoloops: [l] }).filter((i) => i.file === 'purpose').map((i) => i.message).join('\n')
    const bare = said(loop({ id: 'bare', name: 'Bare' })); for (const t of ['never draw a movement', 'nothing strobes', 'smoke machine is not used']) expect(bare).toContain(t)
    expect(said(loop({ id: 'calm', name: 'Calm', about: { context: 'Dinner', energy: 'low' } }))).toBe('')
    const on = cue('Smoke ON'), off = cue('Smoke OFF')
    const full = loop({ id: 'full', name: 'Full' }, { positions: [{ beat: 0, position: left.id }], movements: [{ from: 4, to: 16, shape: 'circle', speed: { start: 40, end: 40 }, size: { start: 30, end: 30 } }], strobe: [{ from: 28, to: 30, start: 50, end: 50 }], cues: [{ beat: 16, cue: on.id }, { beat: 20, cue: off.id }] })
    expect(said(full, { contextOn: { [on.id]: 'Before the beams', [off.id]: 'Ends the smoke' } })).toBe('')
    const now = ws.load(id); expect(toolsIn(now, now.autoloops.find((l) => l.id === 'full')!)).toEqual(['movement', 'strobe', 'smoke'])
  })
  it('leaves the user free, and shows the show as one thing', () => {
    expect(() => ws.apply(id, as({ autoloops: [loop({ id: 'mine', name: 'Mine', about: undefined })] }))).not.toThrow()
    const text = planText(ws.load(id))
    expect(text).toContain(GOAL[SHOW]); expect(text).toContain('Full (full): The first drop'); expect(text).toMatch(/Stage Left: Where the band stands {2}\(5\d\)/); expect(text).toMatch(/loops and looks without a goal: .*/); expect(text).not.toContain('no loop uses')
  })
})
