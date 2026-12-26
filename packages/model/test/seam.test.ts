import { describe, expect, it } from 'vitest'
import { closeSeam, colourSeam, levelSeam } from '../src/seam.ts'
import type { Autoloop } from '../src/schema.ts'

const loop = (points: [number, number][], colour?: [number, number, string, string][]): Autoloop => ({ schema: 'autoloop/v1', id: 'x', slot: 1, name: 'X', lengthBeats: 32, main: { intensity: points.map(([beat, percent]) => ({ beat, percent })), ...(colour ? { colour: colour.map(([from, to, start, end]) => ({ from, to, start, end })) } : {}) }, tracks: [] })
const pulse = Array.from({ length: 16 }, (_, i): [number, number][] => [[i * 2, 100], [i * 2 + 2, 20]]).flat()

describe('where a loop repeats', () => {
  it('leaves hits on the beat, a blink and small steps alone', () => {
    for (const l of [loop(pulse), loop([[0, 90], [31, 90], [31, 0], [32, 0]]), loop([[0, 60], [32, 20]]), loop([])]) { expect(levelSeam(l)).toBeUndefined(); expect(closeSeam(l, 'intensity')).toBe(l) }
  })
  it('finds a build that falls back, a slow fade to dark, and a cut that comes long before the end', () => {
    expect(levelSeam(loop([[0, 10], [32, 100]]))).toEqual({ end: 100, start: 10 })
    expect(levelSeam(loop([[0, 100], [16, 100], [32, 0]]))).toEqual({ end: 0, start: 100 })
    expect(levelSeam(loop([[0, 100], [16, 100], [16, 0], [32, 0]]))).toEqual({ end: 0, start: 100 })
  })
  it('leads back over the last bar, and keeps what is before it', () => {
    const fixed = closeSeam(loop([[0, 10], [32, 100]]), 'intensity')
    expect(fixed.main.intensity).toEqual([{ beat: 0, percent: 10 }, { beat: 28, percent: 88.75 }, { beat: 32, percent: 10 }])
    expect(closeSeam(loop([[0, 100], [8, 100], [28, 5], [30, 5], [32, 0]]), 'intensity').main.intensity).toEqual([[0, 100], [8, 100], [28, 5], [32, 100]].map(([beat, percent]) => ({ beat, percent })))
    expect(levelSeam(fixed)).toBeUndefined()
  })
  it('ends the last fade on the first colour', () => {
    const l = loop([], [[0, 16, '#FF0000', '#0000FF'], [16, 32, '#0000FF', '#00FF00']])
    expect(colourSeam(l)).toBe(true)
    expect(closeSeam(l, 'colour').main.colour!.at(-1)).toEqual({ from: 16, to: 32, start: '#0000FF', end: '#FF0000' })
    expect(colourSeam(closeSeam(l, 'colour'))).toBe(false)
  })
})
