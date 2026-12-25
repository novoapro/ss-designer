import { describe, expect, it } from 'vitest'
import { attributesAt, bodyOf, channelUses, DARK, effectsOf, guessUse, holderOf, loopSignal, modelKey, newObject, AiContext, nearHolder, placesOf, programColour, PROGRAMS, putLight, rangeText, readChannel, readSource, Room, roomOf, spotsOf, stackLight, strobeOn, USES, USUAL_RANGES, withLook, type Autoloop, type Project } from './helpers.ts'
import { festivalFiles, showFiles, tourFiles } from '../../../testkit/show.ts'

const show = readSource(showFiles()).project, light = (p: Project, id: string) => p.venue.fixtures.find((f) => f.id === id)!
const head = light(show, 'fx-31'), panel = light(show, 'fx-51'), laser = light(show, 'fx-83')
const cue = (id: string, attribute: string, value: number) => ({ id, name: id, settings: [{ fixture: head.id, attribute, value }] })
const p: Project = { ...show, venue: { ...show.venue, attributeCues: [cue('star', 'Gobo', 40), cue('open', 'Gobo', 0), cue('prism', 'Prism', 100)] } }
const loop: Autoloop = { schema: 'autoloop/v1', id: 'x', name: 'X', slot: 1, lengthBeats: 16, main: { intensity: [{ beat: 0, percent: 80 }, { beat: 16, percent: 80 }], colour: [{ from: 0, to: 16, start: '#FF0000', end: '#FF0000' }], strobe: [{ from: 4, to: 8, start: 20, end: 60 }], cues: [{ beat: 2, cue: 'star' }, { beat: 8, cue: 'open' }, { beat: 12, cue: 'prism' }] }, tracks: [] }

describe('what a light gets from a loop', () => {
  it('has its level, colour and strobe, and nothing it cannot do', () => {
    expect(loopSignal(p, loop, panel, 1)).toMatchObject({ level: 80, colour: '#FF0000', strobe: 0, aim: undefined })
    expect(loopSignal(p, loop, panel, 6).strobe).toBeCloseTo(40)
    expect(loopSignal(p, loop, light(p, 'fx-27'), 1).level).toBe(0) // smoke only
  })
  it('holds a cue until the next one for the same attribute, and into the next round', () => {
    const at = (beat: number) => attributesAt(p, loop, head.id, beat)
    expect([at(0), at(2), at(7.9), at(8), at(13)]).toEqual([{ Gobo: 0, Prism: 100 }, { Gobo: 40, Prism: 100 }, { Gobo: 40, Prism: 100 }, { Gobo: 0, Prism: 100 }, { Gobo: 0, Prism: 100 }])
  })
  it('gives way to a static look only in what the look sets', () => {
    const under = loopSignal(p, loop, head, 3), over = withLook(p, under, { fixture: head.id, intensity: 10, attributes: { Prism: 0 } })
    expect(over).toMatchObject({ level: 10, colour: under.colour, values: { Gobo: 40, Prism: 0 } })
    expect(withLook(p, under, undefined)).toBe(under)
    expect(withLook(p, DARK, { fixture: panel.id, colour: '#00FF00' })).toMatchObject({ level: 100, colour: '#00FF00' })
  })
})

describe('what a channel does', () => {
  it('is known by its name, until the user says otherwise', () => {
    expect(['Gobo', 'Gobo Rotation', 'Prism', 'Inner White Strobe', 'Laser Colors', 'Motor Speed', 'Shoot', 'Reset'].map(guessUse)).toEqual(['gobo', 'gobo-turn', 'prism', 'white-strobe', 'laser', 'none', 'smoke', 'none'])
    expect(effectsOf(head, show.context, { Gobo: 40, Prism: 100 })).toMatchObject({ gobo: 'star', prism: { spin: 0 } })
    expect(effectsOf(laser, show.context, { 'Laser Colors': 0 }).laser).toBeUndefined()
    const context = { ...show.context, models: { [modelKey(head)]: { channels: { Gobo: { does: 'gobo' as const, ranges: [{ from: 0, to: 99, picture: 'rings' as const, name: 'Tunnel' }] } } } } }
    expect(effectsOf(head, context, { Gobo: 40 }).gobo).toBe('rings')
    expect(channelUses(head, context).filter((x) => !x.guessed).map((x) => x.name)).toEqual(['Gobo'])
    expect(rangeText(context.models[modelKey(head)]!.channels.Gobo.ranges[0]!)).toBe('0-99 Tunnel, gobo rings')
  })
  it('runs evenly over a range, and every usual kind covers its values without overlap', () => {
    const use = { does: 'white' as const, ranges: [{ from: 100, to: 200, level: { start: 0, end: 50 } }] }
    expect([readChannel(use, 150).level, readChannel(use, 200).level, readChannel(use, 50).off]).toEqual([0.25, 0.5, true])
    for (const does of USES) if (does !== 'none') for (let v = 0; v < 256; v++) expect(USUAL_RANGES[does].filter((r) => r.from <= v && r.to >= v), `${does} ${v}`).toHaveLength(1)
  })
  it('never makes a built-in program change its brightness faster than 3 times a second', () => {
    for (const kind of PROGRAMS) {
      const levels = Array.from({ length: 1000 }, (_, i) => programColour({ kind, colours: ['#FF0000', '#0000FF'], speed: 1, name: undefined }, 0.3, i / 200).level), rises = levels.filter((l, i) => i > 0 && l > 0.5 && levels[i - 1]! <= 0.5).length
      expect(rises, kind).toBeLessThanOrEqual(15) // in 5 seconds
    }
    const flashes = Array.from({ length: 4000 }, (_, i) => strobeOn(100, i / 4000)); expect(flashes.filter((on, i) => on && !flashes[i - 1]).length).toBeLessThanOrEqual(21)
    expect(strobeOn(0, 1.234)).toBe(true)
  })
})

describe('the room', () => {
  it('has a place for every light inside it, in rigs of any size', () => {
    for (const files of [showFiles(), tourFiles(), festivalFiles()]) {
      const { venue, context } = readSource(files).project, room = roomOf(context, venue.id, venue.fixtures), places = placesOf(venue.fixtures, context, room)
      expect(places.size).toBe(venue.fixtures.length); expect(Room.safeParse(room).success).toBe(true)
      for (const at of places.values()) { expect(Math.abs(at.x)).toBeLessThan(room.width / 2); expect(at.y).toBeGreaterThan(0); expect(at.z).toBeGreaterThan(0); expect(at.z).toBeLessThan(room.height) }
    }
  })
  it('keeps what the user placed and described, and refuses nonsense', () => {
    const context = AiContext.parse({ ...show.context, fixtures: { [head.id]: { place: { x: 2, y: 3, z: 1 } } }, models: { [modelKey(panel)]: { body: { rows: 1, whiteRows: 3, beamAngle: 60 } } } })
    expect(placesOf(show.venue.fixtures, context, roomOf(context, show.venue.id)).get(head.id)).toMatchObject({ x: 2, y: 3, z: 1 })
    expect(bodyOf(panel, context)).toMatchObject({ rows: 1, whiteRows: 1, beamAngle: 60, wideAngle: 170 })
    expect(AiContext.safeParse({ ...show.context, models: { a: { body: { beamAngle: 500 } } } }).success).toBe(false)
    expect(AiContext.safeParse({ ...show.context, fixtures: { a: { place: { x: 0, y: 0, z: -1 } } } }).success).toBe(false)
  })
  it('moves lights with the truss or T-stand they are on, in their order', () => {
    const f = show.venue.fixtures, context = { ...show.context, fixtures: {}, rooms: {} }, first = roomOf(context, show.venue.id, f)
    expect(first.objects.find((o) => o.kind === 'truss')!.holds).toEqual(['fx-31', 'fx-83', 'fx-34'])
    let room: Room = { ...first, objects: [...first.objects, { ...newObject('t-stand', 't', 2, 1) }] }
    for (const id of ['fx-51', 'fx-31', 'fx-52']) room = putLight(room, id, 't', f, context)
    room = putLight(room, 'fx-52', 't', f, context, 0)
    const xs = (r: Room) => ['fx-52', 'fx-51', 'fx-31'].map((id) => placesOf(f, context, r).get(id)!)
    expect(holderOf(room, 'fx-31')!.id).toBe('t'); expect(room.objects.find((o) => o.kind === 'truss')!.holds).toEqual(['fx-83', 'fx-34'])
    const [a, b, c] = xs(room); expect(a!.x < b!.x && b!.x < c!.x).toBe(true); expect(b!.x).toBeCloseTo(2); expect(a!.z).toBeLessThan(2.5)
    // A quarter turn to the right: what was left is now nearer to the audience.
    const turned = xs({ ...room, objects: room.objects.map((o) => (o.id === 't' ? { ...o, x: -1, turn: 90 } : o)) })
    expect(turned.every((p) => Math.abs(p.x + 1) < 0.02)).toBe(true); expect(turned[0]!.y).toBeGreaterThan(turned[2]!.y); expect(turned[0]!.turn).toBe(90)
    expect(nearHolder(room, { x: a!.x, y: 1.1, z: a!.z })).toMatchObject({ id: 't' }); expect(nearHolder(room, { x: 2, y: 1, z: 0.2 })).toBeUndefined()
    expect(holderOf(putLight(room, 'fx-31', undefined, f, context), 'fx-31')).toBeUndefined()
  })
  it('puts one light on top of another on a bar, and keeps the two together', () => {
    const f = show.venue.fixtures, top = 'fx-31', low = 'fx-51', context = { ...show.context, rooms: {}, fixtures: { [top]: { mount: 'standing' as const } } }
    const at = (r: Room) => { const p = placesOf(f, context, r); return (id: string) => p.get(id)! }, bar = (r: Room) => r.objects.find((o) => o.id === 't')!
    let room: Room = { width: 8, depth: 8, height: 4, objects: [newObject('t-stand', 't', 0, 1), newObject('t-stand', 'u', 0, 4)] }
    for (const id of [low, 'fx-52', top]) room = putLight(room, id, 't', f, context)
    room = stackLight(room, top, low, f, context)
    expect(spotsOf(bar(room))).toEqual([[low, top], ['fx-52']]); expect(Room.safeParse(room).success).toBe(true)
    expect(at(room)(top).x).toBe(at(room)(low).x); expect(at(room)(top).z).toBeGreaterThan(2.5); expect(at(room)(low).z).toBeLessThan(2.5)
    // Moving the first takes the other along, by its order and by hand.
    const moved = putLight(room, low, 't', f, context, 1); expect(spotsOf(bar(moved))).toEqual([['fx-52'], [low, top]])
    const shifted = { ...room, objects: room.objects.map((o) => (o.id === 't' ? { ...o, shifts: { [low]: { along: 0.2, out: 0.05 }, [top]: { along: 0.1, up: 0.03 } } } : o)) }
    expect(at(shifted)(low).x - at(room)(low).x).toBeCloseTo(0.2); expect(at(shifted)(top).x - at(room)(top).x).toBeCloseTo(0.3)
    expect(at(shifted)(top).y).toBeCloseTo(1.05); expect(at(shifted)(top).z - at(room)(top).z).toBeCloseTo(0.03); expect(at(shifted)(low).z).toBe(at(room)(low).z)
    // Apart again: by a spot of its own, by leaving, or when the other leaves. A spot takes two at most.
    expect(spotsOf(bar(putLight(room, top, 't', f, context, 0)))).toEqual([[top], [low], ['fx-52']])
    const left = putLight(room, low, 'u', f, context); expect(spotsOf(bar(left))).toEqual([[top], ['fx-52']]); expect(bar(left).shares).toBeUndefined()
    expect(spotsOf(bar(stackLight(room, 'fx-52', low, f, context))).flat()).not.toContain(undefined)
    expect(spotsOf({ ...bar(room), shares: { [low]: top, [top]: low } }).flat().sort()).toEqual([low, top, 'fx-52'].sort())
  })
})
