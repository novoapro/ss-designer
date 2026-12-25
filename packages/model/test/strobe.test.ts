import { describe, expect, it } from 'vitest'
import { flashesOf, flashesPerDash } from '../src/index.ts'

describe('the flashes of a strobe', () => {
  it('come evenly at one speed, twice as often at twice the speed, and not at all at 0', () => {
    const at = (percent: number) => flashesOf({ from: 8, to: 12, start: percent, end: percent }, 120) // 2 seconds
    expect([at(50).length, at(100).length, at(0).length]).toEqual([20, 40, 0])
    at(50).forEach((f, i) => { expect(f.at).toBeCloseTo(i * 0.2); expect(f.length).toBeGreaterThan(0); expect(f.length).toBeLessThan(0.2) })
  })
  it('get closer while the speed goes up, also from 0, and further apart while it goes down', () => {
    for (const [start, end] of [[10, 90], [0, 100], [90, 10], [100, 0]] as const) {
      const list = flashesOf({ from: 0, to: 8, start, end }, 120), gaps = list.slice(1).map((f, i) => f.at - list[i]!.at)
      expect(list).toHaveLength(40); expect(list[0]!.at).toBe(0)
      gaps.slice(1).forEach((g, i) => (start < end ? expect(g).toBeLessThan(gaps[i]!) : expect(g).toBeGreaterThan(gaps[i]!)))
      for (const [i, f] of list.entries()) expect(f.at + f.length).toBeLessThanOrEqual(list[i + 1]?.at ?? 8 + 1e-9)
    }
  })
  it('are thinned out by the same amount everywhere when there is no room for each', () => {
    expect([flashesPerDash(100, 120), flashesPerDash(11, 124), flashesPerDash(2, 124)]).toEqual([1, 4, 32])
    const all = flashesOf({ from: 0, to: 4, start: 20, end: 80 }, 120), some = flashesOf({ from: 0, to: 4, start: 20, end: 80 }, 120, 4)
    expect(some.map((f) => f.at)).toEqual(all.filter((_, i) => i % 4 === 0).map((f) => f.at))
  })
})
