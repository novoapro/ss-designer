import { attributeNames, fixtureId, normaliseLook, normaliseLoop } from './convert.ts'
import type { Project, VenueInfo } from './schema.ts'
import type { Source } from './translate.ts'

/**
 * Projects opened before this app knew of groups and several venues have a `venue/v1`. They lack what could not be read then, and exporting
 * them as they are would delete it in SoundSwitch. This adds it from the SoundSwitch files they were made from. Work done since stays.
 */
export function upgraded(p: Project, source: Source): Project {
  if ((p.venue.schema as string) !== 'venue/v1') {
    const parts = new Map(source.project.venue.fixtures.flatMap((f) => (f.parts ? [[f.id, f.parts] as const] : [])))
    return p.venue.fixtures.some((f) => !f.parts && parts.has(f.id)) ? { ...p, venue: { ...p.venue, fixtures: p.venue.fixtures.map((f) => (parts.has(f.id) ? { ...f, parts: parts.get(f.id)! } : f)) } } : p
  }
  const now = source.project.venue, had = new Set(p.venue.fixtures.map((f) => f.id))
  if (p.venue.fixtures.some((f) => { const x = now.fixtures.find((o) => o.id === f.id); return !x || x.dmx.start !== f.dmx.start }) || (now.venues && p.venue.id !== now.id))
    throw new Error('This project has several venues and was opened with an earlier version of this app, which mixed them up. Its SoundSwitch files are fine. Remove it here and open it again.')
  const fresh = <T extends { fixture: string }>(list: T[] | undefined) => (list ?? []).filter((x) => !had.has(x.fixture))
  /** Attributes without a name of their own were called by their number. */
  const names = new Map(source.venues.flatMap((v) => v.fixtures.map((f) => [fixtureId(v, f.row), new Map([...attributeNames(v, f.row)].map(([type, name]) => [`attribute ${type}`, name]))] as const)))
  const nameOf = (fixture: string, attribute: string) => names.get(fixture)?.get(attribute) ?? attribute
  const venue: VenueInfo = {
    ...now,
    positions: p.venue.positions.map((x) => ({ ...x, aim: [...x.aim, ...fresh(now.positions.find((o) => o.id === x.id)?.aim)] })),
    attributeCues: p.venue.attributeCues.map((x) => ({ ...x, settings: [...x.settings.map((s) => ({ ...s, attribute: nameOf(s.fixture, s.attribute) })), ...fresh(now.attributeCues.find((o) => o.id === x.id)?.settings)] })),
  }
  const looks = p.staticLooks.map((l) => ({
    ...l, ...(now.venues ? { venue: now.id } : {}),
    fixtures: [...l.fixtures.map((f) => (f.attributes ? { ...f, attributes: Object.fromEntries(Object.entries(f.attributes).map(([k, v]) => [nameOf(f.fixture, k), v])) } : f)), ...fresh(source.looks.get(l.id)?.readable.fixtures)],
  }))
  return {
    ...p, venue,
    autoloops: p.autoloops.map((l) => normaliseLoop({ ...l, tracks: [...l.tracks, ...fresh(source.loops.get(l.id)?.readable.tracks)] }, venue)),
    staticLooks: [...looks, ...source.project.staticLooks.filter((l) => l.venue && l.venue !== now.id)].map((l) => normaliseLook(l, venue)),
  }
}
