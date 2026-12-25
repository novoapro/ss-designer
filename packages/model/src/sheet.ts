import { forAgent, memoryOf } from './context.ts'
import { guessType } from './fixture-type.ts'
import { lightAt, placesFor, smokeAt, tracksFor } from './playback.ts'
import { groupsOf, membersOf, venueOf } from './rig.ts'
import { BEATS_PER_BAR, type Autoloop, type Fixture, type Project } from './schema.ts'

const STEPS = 16 // per bar

/** A loop as a score: what every fixture does, bar by bar, so a designer can see whether the parts fit together. */
export function cueSheet(p: Project, loop: Autoloop): string {
  const bars = loop.lengthBeats / BEATS_PER_BAR, m = loop.main, said = forAgent(p, loop.id), out = [`${loop.name}  ${bars} bars (${loop.lengthBeats} beats)`, ...(said ? [`AI Context${memoryOf(p, loop.id) ? ' (memory)' : ''}: ${said.replaceAll('\n', '; ')}`] : [])]
  const named = (list: { id: string; name: string }[], id?: string) => list.find((x) => x.id === id)?.name
  const parts = new Map<string, string[]>()
  let shown: string | undefined
  for (const f of p.venue.fixtures) {
    if (p.venue.venues && f.venue !== shown) { shown = f.venue; out.push('', `VENUE ${venueOf(p.venue, f).name}`) }
    const c = f.capabilities, rows: string[] = []
    for (let bar = 0; bar < bars; bar++) {
      const at = Array.from({ length: STEPS }, (_, i) => bar * BEATS_PER_BAR + (i * BEATS_PER_BAR) / STEPS + 0.001), light = at.map((b) => lightAt(p.venue, loop, f, b)), levels = light.map((l) => Math.round(l.level))
      const low = Math.min(...levels), high = Math.max(...levels), middle = (low + high) / 2, say: string[] = []
      if (c.dimmer) {
        const hits = levels.filter((l, i) => l > middle && (levels[i - 1] ?? low) <= middle).length
        if (high === 0) say.push('dark')
        else {
          const colours = [...new Set(light.map((l) => l.said))], a = light[0]!.said, z = light.at(-1)!.said
          say.push(a === undefined && z === undefined ? 'no colour set' : colours.length === 1 ? a! : colours.length > 2 && !f.wheelColours ? `fade ${a ?? 'none'} to ${z ?? 'none'}` : colours.map((x) => x ?? 'none').join(' then '))
          say.push(high - low < 3 ? `${high}%` : hits > 1 ? `${hits} pulses ${low}-${high}%` : `${levels[0]}% to ${levels.at(-1)}% (${low}-${high})`)
        }
        if (high && light.some((l) => l.strobe)) say.push('STROBE')
      }
      if (c.position && high) {
        const places = [...new Set(light.map((l) => named(p.venue.positions, l.position) ?? 'no position'))]
        say.push(places.join(' then '))
        const move = [...tracksFor(p.venue, loop, f.id).flatMap((t) => t.movements ?? []), ...(m.movements ?? [])].find((x) => x.from < (bar + 1) * BEATS_PER_BAR && x.to > bar * BEATS_PER_BAR)
        if (move) say.push(`${move.shape} speed ${move.speed.start}, size ${move.size.start}`)
      }
      if (at.some((b) => smokeAt(p, loop, f.id, b))) say.push('SMOKE')
      const force = inForce(p, loop, f, at.at(-1)!)
      if (force.length) say.push(`[${force.join(', ')}]`)
      rows.push(say.join(', ') || 'nothing')
    }
    parts.set(f.id, rows)
    out.push('', `${f.id}  ${p.context.fixtures[f.id]?.label ?? f.name}  (${p.context.fixtures[f.id]?.type ?? guessType(f)})${groupsOf(p.venue, f.id).map((g) => `, in ${g.id} ${g.name}`).join('')}`)
    for (let i = 0; i < bars;) { let j = i; while (rows[j + 1] === rows[i]) j++; out.push(`  ${(i === j ? `bar ${i + 1}` : `bars ${i + 1}-${j + 1}`).padEnd(12)}${rows[i]}`); i = j + 1 }
  }

  const programmed = (p.venue.groups ?? []).filter((g) => loop.tracks.some((t) => t.fixture === g.id))
  if (programmed.length) out.push('', `Groups with a track here: ${programmed.map((g) => `${g.id} ${g.name} (${membersOf(p.venue, g).map((f) => f.id).join(', ')})`).join('; ')}`)
  const look: string[] = [], name = (f: Fixture) => `${f.id} ${p.context.fixtures[f.id]?.label ?? f.name}`
  const all = p.venue.fixtures.filter((f) => f.capabilities.dimmer)
  for (const f of all) if (parts.get(f.id)!.every((r) => r.startsWith('dark'))) look.push(`${name(f)} is dark for the whole loop.`)
  for (const [i, f] of all.entries()) for (const o of all.slice(i + 1)) {
    if (f.venue === o.venue && f.profile === o.profile && parts.get(f.id)!.join() === parts.get(o.id)!.join()) look.push(`${f.id} and ${o.id} do exactly the same throughout. Fine for unison; otherwise let them answer each other.`)
  }
  for (const f of p.venue.fixtures) {
    const start = inForce(p, loop, f, 0), end = inForce(p, loop, f, loop.lengthBeats)
    const left = end.filter((x) => !start.some((y) => y.split(' = ')[0] === x.split(' = ')[0]))
    if (left.length) look.push(`${name(f)}: ${left.join(', ')} is never set at beat 0, so it is still on when the loop repeats.`)
    const places = f.capabilities.position ? placesFor(p.venue, loop, f.id) : []
    if (f.capabilities.position && !places.some((q) => q.beat <= 0) && parts.get(f.id)!.some((r) => !r.startsWith('dark'))) look.push(`${name(f)} has no position at beat 0, so it starts wherever the last loop left it.`)
    for (const id of new Set(places.map((q) => q.position))) { const q = p.venue.positions.find((x) => x.id === id); if (q && !q.aim.some((a) => a.fixture === f.id)) look.push(`${name(f)} is not in position "${q.name}", so it stays where it was.`) }
  }
  const changes = parts.size ? Array.from({ length: bars }, (_, i) => i).filter((i) => i > 0 && [...parts.values()].some((r) => r[i] !== r[i - 1])) : []
  out.push('', `Something changes at bar: ${changes.map((i) => i + 1).join(', ') || 'none; the loop looks the same from start to end'}`)
  if (look.length) out.push('', 'LOOK AT', ...look.map((l) => `  ${l}`))
  return out.join('\n')
}

/** Attribute values set by the cues up to a beat, such as "Gobo = 86". */
function inForce(p: Project, loop: Autoloop, f: Fixture, beat: number): string[] {
  const now = new Map<string, number>()
  for (const c of loop.main.cues ?? []) if (c.beat <= beat) for (const s of p.venue.attributeCues.find((x) => x.id === c.cue)?.settings ?? []) if (s.fixture === f.id) now.set(s.attribute, s.value)
  return [...now].map(([k, v]) => `${k} = ${v}`)
}
