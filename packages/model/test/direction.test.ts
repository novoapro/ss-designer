import { describe, expect, it } from 'vitest'
import { directionText, headSetup, motorSigns, poseOf, readSource, type HeadSetup } from '../src/index.ts'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const HOME = join(import.meta.dirname, '../../../../Home.ssproj')
const files = new Map((readdirSync(HOME, { recursive: true }) as string[]).filter((f) => statSync(join(HOME, f)).isFile()).map((f) => [f, new Uint8Array(readFileSync(join(HOME, f)))]))
const { venue, notes } = readSource(files).project
const base: HeadSetup = { mount: 'standing', panRange: 540, tiltRange: 270, frontPan: 50, panReversed: false }
const near = (p: { x: number; y: number; z: number }, x: number, y: number, z: number) => { expect(p.x).toBeCloseTo(x, 5); expect(p.y).toBeCloseTo(y, 5); expect(p.z).toBeCloseTo(z, 5) }

describe('where a head points', () => {
  const level = 50 + 100 / 3, quarter = 100 / 6
  it('standing: middle is up, tilting leans to the front, panning turns to the right', () => {
    near(poseOf(base, { pan: 50, tilt: 50 }), 0, 0, 1)
    near(poseOf(base, { pan: 50, tilt: level }), 0, 1, 0)
    near(poseOf(base, { pan: 50 + quarter, tilt: level }), 1, 0, 0)
    near(poseOf(base, { pan: 50, tilt: 50 - 100 / 3 }), 0, -1, 0)
  })
  it('hanging: the same head turned over, so up is down and left is right', () => {
    const s = { ...base, mount: 'hanging' as const }
    near(poseOf(s, { pan: 50, tilt: 50 }), 0, 0, -1)
    near(poseOf(s, { pan: 50, tilt: level }), 0, 1, 0)
    near(poseOf(s, { pan: 50 + quarter, tilt: level }), -1, 0, 0)
    for (const aim of [{ pan: 12, tilt: 70 }, { pan: 61, tilt: 33 }]) { const a = poseOf(base, aim), b = poseOf(s, aim); near(b, -a.x, a.y, -a.z) }
  })
  it('the ranges matter, and swapping the pan direction mirrors it', () => {
    near(poseOf({ ...base, tiltRange: 180 }, { pan: 50, tilt: 100 }), 0, 1, 0)
    near(poseOf({ ...base, panReversed: true }, { pan: 50 + quarter, tilt: level }), -1, 0, 0)
  })
  it("agrees with the names of the user's positions, hung upside down", () => {
    const at = (name: string, fixture: string) => poseOf(headSetup(venue, notes, fixture), venue.positions.find((p) => p.name === name)!.aim.find((a) => a.fixture === fixture)!)
    for (const f of ['fx-31', 'fx-34']) {
      expect(at('Up', f).z).toBeGreaterThan(at('Dance Floor Center', f).z)
      expect(at('Dance Floor Center', f).z).toBeGreaterThan(at('Down', f).z - 0.001)
      // Stage left is the performer's left: the right-hand side as seen from the room.
      expect(at('Stage Left', f).x).toBeGreaterThan(0)
      expect(at('Stage Right', f).x).toBeLessThan(0)
      for (const p of venue.positions) expect(at(p.name, f).y).toBeGreaterThan(0)
    }
    expect(at('Out', 'fx-31').x).toBeGreaterThan(0); expect(at('Out', 'fx-34').x).toBeLessThan(0)
    expect(at('Crossed Over', 'fx-31').x).toBeLessThan(0); expect(at('Crossed Over', 'fx-34').x).toBeGreaterThan(0)
  })
  it.each(['hanging', 'standing'] as const)('%s: moving a dot right or up on the pad moves the beam right or up', (mount) => {
    const n = { fixtures: { 'fx-31': { mount } } }, s = headSetup(venue, n, 'fx-31'), sign = motorSigns(s, venue, 'fx-31'), a = venue.positions[2]!.aim.find((x) => x.fixture === 'fx-31')!
    expect(poseOf(s, { ...a, pan: a.pan + sign.pan }).x).toBeGreaterThan(poseOf(s, a).x)
    expect(poseOf(s, { ...a, tilt: a.tilt + sign.tilt }).z).toBeGreaterThan(poseOf(s, a).z)
  })
  it('says it in words', () => {
    expect(directionText(poseOf(base, { pan: 50, tilt: 50 }))).toBe('Straight up')
    expect(directionText(poseOf(base, { pan: 50 + quarter, tilt: level }))).toBe('Level, to the right')
  })
})
