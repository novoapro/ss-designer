import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { contextOf, findTarget, fingerprint, forAgent, headSetup, InvalidError, landing, landsOn, memoryOf, modelContext, modelKey, modelled, newObject, aimInRoom, poseOf, roomContext, roomText, targetPoint, wayTo, Workspace, type Project, type Room } from '../src/index.ts'
import { showFiles, writeFiles } from '../../../testkit/show.ts'

const root = mkdtempSync(join(tmpdir(), 'ssd-context-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const open = (name: string) => { const at = join(root, `${name}.ssproj`); writeFiles(at, showFiles()); const ws = new Workspace(join(root, name)); return { ws, id: ws.open(at) } }
const read = (ws: Workspace, id: string, f: string) => JSON.parse(readFileSync(join(ws.path(id), 'project', f), 'utf8'))

describe('the memory an agent makes of AI Context', () => {
  const { ws, id } = open('memory'), start = ws.load(id), loop = start.autoloops[0]!, position = start.venue.positions[0]!, model = modelContext(modelKey(start.venue.fixtures.find((f) => f.id === 'fx-31')!)), venue = start.venue.id
  ws.begin(id, 'memory')
  it('is read instead of the text, which stays as the user wrote it', () => {
    ws.apply(id, { contextOn: { [loop.id]: 'A long story about dinner' }, memory: { [loop.id]: 'Dinner. Slow.' } })
    const p = ws.load(id)
    expect([contextOf(p, loop.id), memoryOf(p, loop.id), forAgent(p, loop.id)]).toEqual(['A long story about dinner', 'Dinner. Slow.', 'Dinner. Slow.'])
    expect(ws.diff(id).find((d) => d.type === 'memory')!.details).toEqual([`${loop.name}: made`])
    expect(ws.validate(id).filter((i) => i.level === 'error')).toEqual([])
  })
  it('ends when the text changes, whoever changes it, and does not come back with the old text', () => {
    ws.apply(id, { contextOn: { [loop.id]: 'Now for the party' } })
    expect(memoryOf(ws.load(id), loop.id)).toBeUndefined()
    expect(existsSync(join(ws.path(id), 'project/memory.json'))).toBe(false)
    ws.apply(id, { contextOn: { [loop.id]: 'A long story about dinner' } })
    expect(memoryOf(ws.load(id), loop.id)).toBeUndefined()
    // Also when a file is edited by hand.
    ws.apply(id, { contextOn: { [position.id]: 'Over the bar' }, memory: { [position.id]: 'Bar' } })
    const at = join(ws.path(id), 'project/context.json'), was = readFileSync(at, 'utf8')
    writeFileSync(at, was.replace('Over the bar', 'Over the door'))
    expect(forAgent(ws.load(id), position.id)).toBe('Over the door')
    writeFileSync(at, was)
  })
  it('stays through changes of anything else', () => {
    ws.apply(id, { memory: { [loop.id]: 'Dinner.' }, rename: { [loop.id]: 'Other name' } })
    ws.apply(id, { context: { ...ws.load(id).context, general: 'Weddings' } })
    expect(memoryOf(ws.load(id), loop.id)).toBe('Dinner.')
  })
  it('of a model ends when an agent adds a fact, unless it is renewed in the same step', () => {
    ws.apply(id, { learned: { 'fx-31': { model: 'Gobo: 86 star' } }, memory: { [model]: '86 star' } })
    expect(memoryOf(ws.load(id), model)).toBe('86 star')
    ws.apply(id, { learned: { 'fx-31': { model: 'Prism: 100 still' } } })
    expect(forAgent(ws.load(id), model)).toBe('Gobo: 86 star\nPrism: 100 still')
  })
  it('is taken away with null, goes with what it is about, and needs a text', () => {
    ws.apply(id, { memory: { [loop.id]: null } })
    expect(forAgent(ws.load(id), loop.id)).toBe('A long story about dinner')
    ws.apply(id, { memory: { [loop.id]: 'Dinner.' } }); ws.apply(id, { delete: [loop.id] })
    expect(ws.load(id).memory?.[loop.id]).toBeUndefined()
    expect(() => ws.apply(id, { memory: { 'fx-34': 'x' } })).toThrow(InvalidError)
    expect(() => ws.apply(id, { memory: { nothing: 'x' } })).toThrow(InvalidError)
  })
  it('of a room covers the text on its things, and is not lost when they are moved', () => {
    const room = (text: string, x: number): Room => ({ width: 8, depth: 10, height: 4, context: 'White walls', objects: [{ ...newObject('bar', 'bar-1', x), context: text }] })
    const set = (r: Room, memory?: string) => ws.apply(id, { context: { ...ws.load(id).context, rooms: { [venue]: r } }, ...(memory ? { memory: { [roomContext(venue)]: memory } } : {}) })
    set(room('People wait here', 2), 'White walls; bar: people')
    set(room('People wait here', 3)); expect(memoryOf(ws.load(id), roomContext(venue))).toBe('White walls; bar: people')
    set(room('Closed', 3)); expect(memoryOf(ws.load(id), roomContext(venue))).toBeUndefined()
  })
  it('comes back with undo', () => {
    ws.begin(id, 'one'); ws.apply(id, { contextOn: { [position.id]: 'Again' }, memory: { [position.id]: 'A' } })
    ws.begin(id, 'two'); ws.apply(id, { contextOn: { [position.id]: 'Changed' } })
    ws.undo(id)
    expect(memoryOf(ws.load(id), position.id)).toBe('A')
  })
  it('tells texts apart', () => { expect(new Set(['', 'a', 'b', 'ab', 'ba', 'a ', 'Ab'].map(fingerprint)).size).toBe(7) })
})

describe('projects from when it was called notes', () => {
  it('open as before, with their history, and are written in the new form', () => {
    const { ws, id } = open('old'), p = ws.load(id), loop = p.autoloops[0]!, look = p.staticLooks[0]!, model = modelKey(p.venue.fixtures[0]!)
    ws.begin(id, 'first')
    ws.apply(id, { contextOn: { [loop.id]: 'L', [look.id]: 'S' }, context: { ...p.context, general: 'G', models: { [model]: { context: 'M', brand: 'B' } }, fixtures: { [p.venue.fixtures[0]!.id]: { context: 'F', noStrobe: true } } } })
    ws.begin(id, 'second'); ws.apply(id, { rename: { [loop.id]: 'Renamed' } })
    const now = ws.load(id), history = join(ws.path(id), 'history')
    for (const dir of [join(ws.path(id), 'project'), ...readdirSync(history).map((h) => join(history, h, 'project'))]) {
      const c = JSON.parse(readFileSync(join(dir, 'context.json'), 'utf8')), old = (all: Record<string, { context?: string }>) => Object.fromEntries(Object.entries(all).map(([k, { context, ...v }]) => [k, { ...v, ...(context ? { notes: context } : {}) }]))
      writeFileSync(join(dir, 'context.json'), JSON.stringify({ ...c, schema: 'notes/v1', models: old(c.models), fixtures: old(c.fixtures) })); renameSync(join(dir, 'context.json'), join(dir, 'notes.json'))
      for (const folder of ['autoloops', 'static-looks']) for (const f of readdirSync(join(dir, folder))) { const at = join(dir, folder, f); writeFileSync(at, readFileSync(at, 'utf8').replace('"context":', '"note":')) }
    }
    expect(ws.load(id)).toEqual(now)
    expect(ws.diff(id).map((d) => d.name)).toEqual(['Renamed'])
    ws.undo(id)
    expect([contextOf(ws.load(id), loop.id), ws.load(id).autoloops[0]!.name]).toEqual(['L', loop.name])
    ws.begin(id, 'third'); ws.apply(id, { rename: { [loop.id]: 'New' } })
    expect([existsSync(join(ws.path(id), 'project/notes.json')), read(ws, id, 'context.json').schema, read(ws, id, `autoloops/${loop.id}.json`).about]).toEqual([false, 'context/v1', { context: 'L' }])
  })
})

describe('the room in words', () => {
  const { ws, id } = open('room'), base = ws.load(id), venue = base.venue.id
  const room: Room = { width: 8, depth: 10, height: 4, context: 'Mirror behind the bar', objects: [{ ...newObject('truss', 'truss', 0, 1), z: 3.5, holds: ['fx-31', 'fx-34'] }, { ...newObject('crowd', 'crowd', 0, 6), context: 'Seated until ten' }, { ...newObject('bar', 'bar-1', 3, 8), name: 'Long bar', turn: -90, colour: '#884422' }, newObject('pillar', 'pillar', 0, 3)] }
  const p: Project = { ...base, context: { ...base.context, rooms: { [venue]: room } } }
  it('says where everything is, what is written on it, and the way from every head', () => {
    const text = roomText(p, venue).join('\n')
    expect(text).toContain('8 wide, 10 deep, 4 high')
    expect(text).toContain('Mirror behind the bar')
    expect(text).toMatch(/On truss, back centre, at 0,1, left to right:\n {6}1\. fx-31 .*under the bar\n {6}2\. fx-34/)
    expect(text).toMatch(/On their own, left to right:\n {6}fx-/)
    for (const o of room.objects) expect(text.split('THINGS')[1]!.split('RELATIVE')[0]).toMatch(new RegExp(`^ {4}${o.id}\\b.* wide, .* deep, .*up to `, 'm'))
    expect(text).toMatch(/crowd {2}at 0,6 {2}middle centre .*Seated until ten/)
    expect(text).toMatch(/bar-1 \(Long bar, bar\) {2}at 3,8 {2}front right .*turned -90°/)
    expect(text).toContain('bar-1: 2 in front of, 3 right of crowd; 7 in front of, 3 right of truss')
    expect(text).toMatch(/fx-31: crowd -?\d+\/-\d+ [\d.]+m/)
    expect(roomText(base, venue).join()).toContain('Not modelled yet')
  })
  it('lists the lights of a turned stand as the audience sees them, and says which is above which', () => {
    const say = (o: object, mount = {}) => roomText({ ...p, context: { ...p.context, fixtures: mount, rooms: { [venue]: { ...room, objects: [{ ...room.objects[0]!, ...o }] } } } }, venue).join('\n')
    expect(say({ turn: 180 })).toMatch(/left to right:\n {6}1\. fx-34 .*\n {6}2\. fx-31/)
    expect(say({ turn: 90 })).toMatch(/front to back:\n {6}1\. fx-31/)
    expect(say({ shares: { 'fx-34': 'fx-31' } }, { 'fx-34': { mount: 'standing' } })).toMatch(/1\. fx-34 .*on top\n {9}fx-31 .*under the bar, below fx-34/)
    // The same when they were moved there by hand.
    expect(say({ shifts: { 'fx-34': { along: -2, up: -0.5 } } })).toMatch(/1\. fx-31 .*\n {9}fx-34 .*below fx-31/)
    expect(say({ holds: [] })).toMatch(/On truss, .*, empty$/m)
  })
  it('aims every head at the same thing from where it stands', () => {
    const open = { ...p, context: { ...p.context, rooms: { [venue]: { ...room, objects: [room.objects[0]!, room.objects[2]!] } } } }, { places } = modelled(open, venue)!, goal = findTarget(room, 'Long bar')
    for (const f of ['fx-31', 'fx-34']) {
      const setup = headSetup(p.venue, p.context, f), from = places.get(f)!, got = aimInRoom(setup, room, from, goal)!, d = poseOf(setup, got.aim), far = Math.hypot(goal.x - from.x, goal.y - from.y, goal.z - from.z)
      // Within a few centimetres of the target, however far it is.
      expect(Math.hypot(from.x + d.x * far - goal.x, from.y + d.y * far - goal.y, from.z + d.z * far - goal.z)).toBeLessThan(0.05)
      expect(landsOn(open, f, got.aim)).toBe('Long bar')
    }
  })
  it('knows what is in the way, and what a beam that misses meets', () => {
    const setup = headSetup(p.venue, p.context, 'fx-31'), from = { x: 0, y: 1, z: 1 }
    expect(aimInRoom(setup, room, from, targetPoint(room.objects[1]!))!.blocked).toBe('pillar')
    expect(aimInRoom(setup, { ...room, objects: room.objects.slice(0, 3) }, from, targetPoint(room.objects[1]!))!.blocked).toBeUndefined()
    expect(landing(room, { x: -3, y: 1, z: 3 }, { x: 0, y: 0, z: -1 })).toMatchObject({ on: 'the floor' })
    expect(landing(room, { x: -3, y: 1, z: 3 }, { x: 0, y: 1, z: 0 })).toMatchObject({ on: 'the wall behind the audience' })
    expect(landing({ ...room, open: true }, { x: -3, y: 1, z: 3 }, { x: 0, y: 1, z: 0 })).toBeUndefined()
  })
  it('takes parts of things as the audience sees them, however they are turned, and points', () => {
    for (const turn of [0, 90, 180, -90, 30]) { const o = { ...room.objects[1]!, turn }, r = { ...room, objects: [o] }; expect(findTarget(r, 'crowd:left').x).toBeLessThan(0); expect(findTarget(r, 'crowd:right').x).toBeGreaterThan(0); expect(findTarget(r, 'crowd:front').y).toBeGreaterThan(6) }
    expect(findTarget(room, '1.5,4')).toEqual({ x: 1.5, y: 4, z: 0 })
    expect(() => findTarget(room, 'stage')).toThrow(/There is no "stage" in the room.*bar-1 \(Long bar\)/)
    expect(wayTo({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 })).toEqual({ turn: 45, height: 0 })
  })
  it('keeps the colour of a thing, and refuses what is no colour', () => {
    ws.begin(id, 'room'); ws.apply(id, { context: p.context })
    expect(ws.load(id).context.rooms![venue]!.objects[2]!.colour).toBe('#884422')
    expect(() => ws.apply(id, { context: { ...p.context, rooms: { [venue]: { ...room, objects: [{ ...room.objects[0]!, colour: 'red' }] } } } })).toThrow(InvalidError)
  })
})
