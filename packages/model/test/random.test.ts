import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { showFiles } from '../../../testkit/show.ts'
import { openFiles, Workspace } from './helpers.ts'
import { randomColours, randomLevels, randomStrobes, said, type ColourBlock } from '../src/index.ts'
import { replaceIn, toItems, toLoop, type Ev } from '../../../apps/web/src/editor/model.ts'
import type { Autoloop } from '../src/index.ts'

const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919), colours = [{ colour: '#FF0000' }, { colour: '#0000FF' }, { colour: '#000000', extra: { uv: 255 } }, { colour: '#FFFFFF' }]
const a = (b: ColourBlock) => said(b.start, b.startExtra), z = (b: ColourBlock) => said(b.end, b.endExtra)
const covers = (list: { from: number; to: number }[], from: number, to: number) => { expect([list[0]!.from, list.at(-1)!.to]).toEqual([from, to]); list.slice(1).forEach((b, i) => expect(b.from).toBe(list[i]!.to)) }

describe('random colours', () => {
  it('fills the stretch without gaps, in steps of the chosen lengths, each on its own grid', () => {
    const seen = new Set<number>()
    for (const seed of SEEDS) {
      const list = randomColours({ from: 8, to: 32, sizes: [4, 0.5, 1], colours, shuffle: true, blend: 'solid' }, seed)
      covers(list, 8, 32)
      for (const b of list) { seen.add(b.to - b.from); expect([4, 1, 0.5]).toContain(b.to - b.from); expect((b.from - 8) % (b.to - b.from)).toBe(0) }
    }
    expect(seen.size).toBe(3)
    expect(randomColours({ from: 0, to: 12, sizes: [32], colours, shuffle: true, blend: 'solid' }, 1)).toMatchObject([{ from: 0, to: 12 }])
  })
  it('uses every colour before one comes back, never the same twice in a row, and the same seed gives the same', () => {
    const o = { from: 0, to: 64, sizes: [1], colours, shuffle: true, blend: 'solid' as const }
    for (const seed of SEEDS) {
      const list = randomColours(o, seed).map(a)
      for (let i = 0; i < list.length; i += 4) expect(new Set(list.slice(i, i + 4)).size).toBe(4)
      list.slice(1).forEach((c, i) => expect(c).not.toBe(list[i]))
    }
    expect(randomColours(o, 5)).toEqual(randomColours(o, 5)); expect(randomColours(o, 5)).not.toEqual(randomColours(o, 6))
    expect(randomColours({ ...o, shuffle: false }, 5).slice(0, 5).map(a)).toEqual(['#FF0000', '#0000FF', 'UV 255', '#FFFFFF', '#FF0000'])
  })
  it('joins fades, and ends where a whole loop began', () => {
    for (const seed of SEEDS) {
      const o = { from: 0, to: 20, sizes: [4], colours, shuffle: true, close: true }, joined = randomColours({ ...o, blend: 'joined' }, seed)
      joined.slice(1).forEach((b, i) => expect(a(b)).toBe(z(joined[i]!)))
      for (const b of [...joined, ...randomColours({ ...o, blend: 'separate' }, seed)]) expect(a(b)).not.toBe(z(b))
      expect(z(joined.at(-1)!)).toBe(a(joined[0]!))
    }
    const mixed = SEEDS.flatMap((seed) => randomColours({ from: 0, to: 32, sizes: [4], colours, shuffle: true, blend: 'mixed' }, seed))
    expect(mixed.some((b) => a(b) === z(b)) && mixed.some((b) => a(b) !== z(b))).toBe(true)
  })
})

describe('random intensity and strobes', () => {
  it('keeps levels in range, and draws steps, ramps and pulses', () => {
    for (const seed of SEEDS) {
      const o = { from: 4, to: 12, sizes: [1], min: 20, max: 90 }, steps = randomLevels({ ...o, curve: 'steps' }, seed), ramps = randomLevels({ ...o, curve: 'ramps', close: true }, seed), pulses = randomLevels({ ...o, curve: 'pulses' }, seed)
      for (const p of [...steps, ...ramps, ...pulses]) { expect(p.percent).toBeGreaterThanOrEqual(20); expect(p.percent).toBeLessThanOrEqual(90) }
      expect([steps.length, ramps.length, pulses.length]).toEqual([16, 9, 16])
      expect(steps[0]!.percent).toBe(steps[1]!.percent); expect(steps[2]!.percent).not.toBe(steps[1]!.percent)
      expect(ramps.at(-1)).toEqual({ beat: 12, percent: ramps[0]!.percent })
      pulses.forEach((p, i) => (i % 2 ? expect(p.percent).toBe(20) : expect(p.percent).toBeGreaterThanOrEqual(55)))
    }
  })
  it('strobes in some of the steps, at least one, no longer than asked', () => {
    let n = 0
    for (const seed of SEEDS) {
      const o = { from: 0, to: 64, sizes: [4], min: 40, max: 80, burst: 1, ramp: false }, some = randomStrobes({ ...o, share: 50 }, seed)
      n += some.length
      for (const s of some) { expect(s.to - s.from).toBe(1); expect(s.from % 4).toBe(0); expect(s.start).toBe(s.end); expect(s.start).toBeGreaterThanOrEqual(40); expect(s.start).toBeLessThanOrEqual(80) }
      expect(randomStrobes({ ...o, share: 0 }, seed)).toHaveLength(1); expect(randomStrobes({ ...o, share: 100 }, seed)).toHaveLength(16)
    }
    expect(n / SEEDS.length).toBeGreaterThan(6); expect(n / SEEDS.length).toBeLessThan(10)
  })
})

describe('putting them in a loop', () => {
  const loop = { id: 'x', slot: 0, name: 'X', lengthBeats: 16, main: { intensity: [{ beat: 0, percent: 0 }, { beat: 16, percent: 80 }], colour: [{ from: 0, to: 16, start: '#000000', end: '#F0F0F0', endExtra: { uv: 160 } }] }, tracks: [] } as unknown as Autoloop
  const put = (owner: string, kind: 'colour' | 'intensity', from: number, to: number, events: Ev[], base = loop) => toLoop(base, replaceIn(toItems(base), 16, owner, kind, from, to, events).items)
  it('leaves what is before and after as it was', () => {
    expect(put('main', 'colour', 4, 8, [{ from: 4, to: 8, start: '#FF0000', end: '#FF0000' }]).main.colour).toEqual([
      { from: 0, to: 4, start: '#000000', end: '#3C3C3C', endExtra: { uv: 40 } }, { from: 4, to: 8, start: '#FF0000', end: '#FF0000' }, { from: 8, to: 16, start: '#787878', end: '#F0F0F0', startExtra: { uv: 80 }, endExtra: { uv: 160 } }])
    expect(put('main', 'intensity', 4, 8, [{ beat: 4, percent: 100 }, { beat: 8, percent: 10 }]).main.intensity).toEqual([[0, 0], [4, 20], [4, 100], [8, 10], [8, 40], [16, 80]].map(([beat, percent]) => ({ beat, percent })))
  })
  it('holds full level around it on an empty main track, and gives a light an override range for just these bars', () => {
    const empty = { ...loop, main: {} } as Autoloop, events = [{ beat: 4, percent: 50 }, { beat: 8, percent: 10 }]
    expect(put('main', 'intensity', 4, 8, events, empty).main.intensity).toEqual([{ beat: 4, percent: 100 }, ...events, { beat: 8, percent: 100 }])
    const one = put('fx-1', 'intensity', 4, 8, events, empty)
    expect(one.tracks).toEqual([{ fixture: 'fx-1', intensity: { active: [{ from: 4, to: 8 }], points: events } }])
    expect(put('fx-1', 'intensity', 8, 12, [{ beat: 8, percent: 10 }, { beat: 12, percent: 30 }], one).tracks[0]!.intensity!.active).toEqual([{ from: 4, to: 12 }])
  })
})

describe('what the light-designer skill teaches', () => {
  it('has a script that runs, and that a project accepts without warnings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ssd-random-'))
    try {
      const text = readFileSync(join(import.meta.dirname, '../../../skills/light-designer/references/random.md'), 'utf8'), code = /```js\n([\s\S]*?)```/.exec(text)![1]!, at = join(dir, 'random.mjs')
      expect(code).toContain("['fx-1', 'fx-2']")
      writeFileSync(at, code.replace("['fx-1', 'fx-2']", "['fx-51', 'fx-52']"))
      const changes = JSON.parse(execFileSync(process.execPath, [at], { encoding: 'utf8' })), [loop] = changes.autoloops
      covers(loop.main.colour, 0, 64); expect(loop.main.colour.at(-1).end).toBe(loop.main.colour[0].start)
      const ws = new Workspace(join(dir, 'data')), id = openFiles(ws, showFiles())
      ws.begin(id, 'random')
      expect(ws.apply(id, changes).filter((i) => JSON.stringify(i).includes('dealt-hits'))).toEqual([])
      const made = ws.load(id).autoloops.find((l) => l.id === 'dealt-hits')!
      for (let b = 0; b < 64; b++) expect(made.tracks.filter((t) => t.intensity!.points.some((p) => p.beat === b && p.percent > 0))).toHaveLength(1)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
