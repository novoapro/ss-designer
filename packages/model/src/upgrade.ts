import { attributeNames, fixtureId, normaliseLook, normaliseLoop } from './convert.ts'
import type { Project, VenueInfo } from './schema.ts'
import type { Source } from './translate.ts'

/**
 * Projects opened before this app knew of groups and several venues have a `venue/v1`. They lack what could not be read then, and exporting
 * them as they are would delete it in SoundSwitch. This adds it from the SoundSwitch files they were made from. Work done since stays.
 */
export function upgraded(p: Project, source: Source): Project {
  const schema = p.venue.schema as string
  if (schema === 'venue/v4') return p
  return withOwn(schema === 'venue/v3' ? p : withExtras(schema === 'venue/v1' ? fromFirst(p, source) : p, source), source)
}

/**
 * Projects opened before this app knew of positions and strobes on the track of a light have a `venue/v3`. What SoundSwitch had there is added,
 * or exporting would delete it. A project from before could not hold any, so there is nothing of the user's to weigh it against.
 */
function withOwn(p: Project, source: Source): Project {
  const known = new Set([...p.venue.fixtures, ...(p.venue.groups ?? [])].map((x) => x.id)), places = new Set(p.venue.positions.map((x) => x.id))
  return {
    ...p, venue: { ...p.venue, schema: 'venue/v4' },
    autoloops: p.autoloops.map((l) => {
      const own = (source.loops.get(l.id)?.readable.tracks ?? []).flatMap(({ fixture, strobe, positions }) => {
        const mine = positions && { active: positions.active, points: positions.points.filter((q) => places.has(q.position)) }
        return known.has(fixture) && (strobe || mine) ? [{ fixture, ...(strobe ? { strobe } : {}), ...(mine ? { positions: mine } : {}) }] : []
      })
      if (!own.length) return l
      const add = new Map(own.map((t) => [t.fixture, t])), has = new Set(l.tracks.map((t) => t.fixture))
      return normaliseLoop({ ...l, tracks: [...l.tracks.map((t) => ({ ...t, ...add.get(t.fixture) })), ...own.filter((t) => !has.has(t.fixture))] }, p.venue)
    }),
  }
}

/**
 * Projects opened before this app knew of white, amber and UV have a `venue/v2`. What SoundSwitch had of them is added to every colour that is
 * still the same, or exporting would switch it off there.
 */
function withExtras(p: Project, source: Source): Project {
  const { fixtures } = source.project.venue
  type Blocks = Project['autoloops'][number]['main']['colour']
  const blocks = (now: Blocks, was: Blocks): Blocks => now?.map((c) => { const o = was?.find((x) => x.from === c.from && x.to === c.to && x.start === c.start && x.end === c.end); return o ? { ...o, ...c } : c })
  return {
    ...p,
    venue: { ...p.venue, fixtures: p.venue.fixtures.map((f) => { const x = fixtures.find((o) => o.id === f.id); return x ? { ...f, capabilities: x.capabilities, ...(x.colourExtras ? { colourExtras: x.colourExtras } : {}), ...(x.parts ? { parts: x.parts } : {}) } : f }) },
    autoloops: p.autoloops.map((l) => {
      const was = source.loops.get(l.id)?.readable
      if (!was) return l
      return { ...l, main: l.main.colour ? { ...l.main, colour: blocks(l.main.colour, was.main.colour) } : l.main, tracks: l.tracks.map((t) => (t.colour ? { ...t, colour: blocks(t.colour, was.tracks.find((x) => x.fixture === t.fixture)?.colour) } : t)) }
    }),
    staticLooks: p.staticLooks.map((l) => {
      const was = source.looks.get(l.id)?.readable
      return was ? { ...l, fixtures: l.fixtures.map((f) => { const o = was.fixtures.find((x) => x.fixture === f.fixture); return o?.colourExtra && o.colour === f.colour ? { ...f, colourExtra: o.colourExtra } : f }) } : l
    }),
  }
}

function fromFirst(p: Project, source: Source): Project {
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
