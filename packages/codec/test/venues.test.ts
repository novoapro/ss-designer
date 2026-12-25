import { describe, expect, it } from 'vitest'
import { attributesOf, readAutoloop, readVenue, readVenues, sameBytes, writeAutoloop, writeVenues } from '../src/index.ts'
import { BAR, CLUB, EMPTY_VENUE, showFiles, tourFiles } from '../../../testkit/show.ts'

const raw = tourFiles().get('SoundSwitchVenues.bin')!, all = readVenues(raw), [blank, club, bar] = all as [typeof all[0], typeof all[0], typeof all[0]]
const colours = (l: { colour: unknown }) => l.colour

describe('a file with several venues', () => {
  it('gives each venue its own lights, looks and values', () => {
    expect(all.map((v) => [v.guid, v.name, v.fixtures.length, v.complete, v.problems])).toEqual([[EMPTY_VENUE, 'Blank Venue', 0, true, []], [CLUB, 'Club', 4, true, []], [BAR, 'Bar', 3, true, []]])
    expect(all.map((v) => [v.looks.length, v.looks[0]!.name, v.looks[39]!.name])).toEqual([[128, '1', '40'], [128, 'Club red', 'Club late'], [128, 'Bar UV', '40']])
    expect(all.map((v) => v.positions.map((p) => [p.name, p.aim.length]))).toEqual([[['Centre', 0], ['Wall', 0]], [['Centre', 1], ['Wall', 1]], [['Centre', 1], ['Wall', 0]]])
    expect(all.map((v) => v.attributeCues.map((c) => c.settings.length))).toEqual([[0, 0], [1, 0], [1, 1]])
  })
  it('works with the first venue that has lights when only one is asked for', () => expect(readVenue(raw).guid).toBe(CLUB))
  it('reads groups, also inside groups, and the control groups', () => {
    expect(club.groups).toEqual([{ row: 2, name: 'Pars', members: [10, 3] }, { row: 3, name: 'Back', members: [11, 12] }])
    expect([blank.groups, bar.groups]).toEqual([[], [{ row: 2, name: 'Party Bar', members: [11, 12, 13] }]])
    expect(club.fixtures.map((f) => f.controlGroup)).toEqual([1, 2, 0, 0])
  })
  it('knows the mode of a light and the part of a light with several', () => {
    const channels = (v: typeof club, row: number) => attributesOf(v, v.fixtures.find((f) => f.row === row)!).map((a) => `${a.channel} ${a.name}`)
    expect([channels(club, 10).length, channels(club, 11)]).toEqual([6, ['0 Red', '1 Green', '2 Blue']])
    expect([channels(bar, 11), channels(bar, 12), channels(bar, 13)]).toEqual([['0 Pan', '1 Tilt', '2 Dimmer'], ['3 Red', '4 Green', '5 Blue', '6 UV'], ['11 Strobe', '10 Laser']])
  })
  it('changes one venue and leaves the others as they are', () => {
    const everything = all.map((venue) => ({ venue, positions: venue.positions, attributeCues: venue.attributeCues, looks: new Map(venue.looks.map((l, i) => [i, l])) }))
    expect(sameBytes(writeVenues(raw, everything), raw)).toBe(true)
    const look = { ...club.looks[0]!, name: 'Only in the bar' }, after = readVenues(writeVenues(raw, [{ venue: bar, looks: new Map([[1, look], [90, look]]) }]))
    expect(after.map((v) => v.looks.filter((l) => l.name === look.name).length)).toEqual([0, 0, 2])
    expect([colours(after[1]!.looks[0]!), colours(after[2]!.looks[0]!), after.map((v) => v.fixtures)]).toEqual([colours(club.looks[0]!), colours(bar.looks[0]!), all.map((v) => v.fixtures)])
    const moved = all.map((venue) => ({ venue, positions: venue.positions.map((p) => ({ ...p, aim: venue === bar ? p.aim.map((a) => ({ ...a, pan: 0.5 })) : p.aim })) })), next = readVenues(writeVenues(raw, moved))
    expect([next[1]!.positions, next[2]!.positions[0]!.aim[0]!.pan]).toEqual([club.positions, expect.closeTo(0.5, 4)])
  })
  it('keeps the second colour of a light with UV', () => {
    expect(bar.looks[0]!.colour[0]).toMatchObject({ extra: 0x0000ff00 })
    const loop = tourFiles().get('SSAutoLoop1.ssfile')!
    expect(sameBytes(writeAutoloop(readAutoloop(loop)), loop)).toBe(true)
  })
})
it('one venue without groups has none', () => {
  const [v, ...rest] = readVenues(showFiles().get('SoundSwitchVenues.bin')!)
  expect([rest, v!.groups, v!.complete, v!.fixtures.length]).toEqual([[], [], true, 7])
})
