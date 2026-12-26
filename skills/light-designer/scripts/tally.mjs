#!/usr/bin/env node
// Counts what the room sees in one or more loops, so "restraint" is a number and not an opinion.
//   ./ssd show <loop id> > /tmp/a.json
//   ./ssd run tally.mjs heads=fx-1,fx-2 washes=fx-3,fx-4 laser=fx-5 -- /tmp/a.json [/tmp/b.json ...]
// Name every light once. Add "@gr-1" to a group whose lights follow a group track: heads=fx-1,fx-2@gr-1
// Also finds movements that run during a change of position. The rest reads intensity only: it cannot see colour, movement, hits made by attribute cues, or a fixture that has no dimmer or whose program ignores it.
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2), cut = args.indexOf('--')
if (cut < 1 || cut === args.length - 1) { console.error('Usage: ./ssd run tally.mjs heads=fx-1,fx-2 washes=fx-3 -- loop.json [more.json]'); process.exit(1) }
const groups = args.slice(0, cut).map((a) => {
  const [name, rest = ''] = a.split('='), [ids, ...parents] = rest.split('@')
  if (!ids) { console.error(`"${a}" should look like heads=fx-1,fx-2`); process.exit(1) }
  return { name, ids: ids.split(','), parents }
})
const STEP = 1 / 8, LIT = 10, FULL = 85

function level(points, beat) {
  let before
  for (const p of points ?? []) {
    if (p.beat <= beat) before = p
    else return before ? before.percent + ((beat - before.beat) / (p.beat - before.beat)) * (p.percent - before.percent) : p.percent
  }
  return before?.percent ?? 0
}

function measure(file) {
  // Older PowerShell writes UTF-16 with ">".
  const bytes = readFileSync(file), text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8'), loop = JSON.parse(text.slice(text.indexOf('{')))
  const tracks = new Map((loop.tracks ?? []).map((t) => [t.fixture, t]))
  const at = (id, parents, beat) => {
    for (const key of [id, ...parents]) {
      const own = tracks.get(key)?.intensity
      if (own?.active?.some((a) => a.from <= beat && beat < a.to)) return level(own.points, beat)
    }
    return level(loop.main?.intensity, beat)
  }
  const n = Math.round(loop.lengthBeats / STEP), bars = loop.lengthBeats / 4, per = 4 / STEP
  const lights = groups.flatMap((g, i) => g.ids.map((id) => ({ group: i, line: Array.from({ length: n }, (_, k) => at(id, g.parents, k * STEP + 0.01)) })))
  const mine = (i) => lights.filter((l) => l.group === i)
  const tops = groups.map((_, i) => Array.from({ length: bars }, (_, b) => Math.max(...mine(i).map((l) => Math.max(...l.line.slice(b * per, (b + 1) * per))))))
  const dark = Array.from({ length: n }, (_, k) => lights.every((l) => l.line[k] <= LIT))
  const differ = groups.map((_, i) => { const m = mine(i); return m.length < 2 ? undefined : m[0].line.filter((_, k) => Math.max(...m.map((l) => l.line[k])) - Math.min(...m.map((l) => l.line[k])) > 15).length / n })
  // A flash is a jump of 40 points or more in any light; jumps at the same moment are one flash.
  const flash = Array.from({ length: n }, (_, k) => lights.some((l) => l.line[k] - l.line[(k - 1 + n) % n] >= 40))
  const flashes = Array.from({ length: bars }, (_, b) => flash.slice(b * per, (b + 1) * per).filter(Boolean).length / 4)
  const lines = []
  for (let b = 1; b < bars; b++) if (tops.some((t) => Math.abs(t[b] - t[b - 1]) > 15)) lines.push(b + 1)
  // A head must not draw a shape while it travels to a new position; travelling takes about a beat.
  // Where a head has positions of its own, those count and not the main ones; a light not named here is checked by its own track.
  const sorted = (l) => [...(l ?? [])].sort((a, b) => a.beat - b.beat), mainStops = sorted(loop.main?.positions), last = (l, beat) => l.filter((p) => p.beat <= beat).at(-1)?.position
  const clashOf = (keys) => {
    const chain = keys.map((k) => tracks.get(k)).filter(Boolean), own = chain.flatMap((t) => (t.positions ? [{ active: t.positions.active, points: sorted(t.positions.points) }] : []))
    const at = (beat) => { for (const t of own) if (t.active.some((r) => r.from <= beat && beat < r.to)) { const p = last(t.points, beat); if (p) return p } return last(mainStops, beat) }
    const beats = [...new Set([...mainStops.map((p) => p.beat), ...own.flatMap((t) => [...t.points.map((p) => p.beat), ...t.active.flatMap((r) => [r.from, r.to])])])].filter((b) => b < loop.lengthBeats).sort((a, b) => a - b)
    const shapes = [loop.main, ...chain].flatMap((t) => t?.movements ?? [])
    return beats.filter((b, i) => at(b) !== (i ? at(beats[i - 1]) : undefined) && shapes.some((m) => m.from < b + 1 && m.to > b))
  }
  const named = groups.flatMap((g) => g.ids.map((id) => [id, ...g.parents])), covered = new Set(named.flat())
  const clash = [...new Set([...named, ...[...tracks.keys()].filter((k) => !covered.has(k)).map((k) => [k])].flatMap(clashOf))].sort((a, b) => a - b)
  return { loop, clash, bars, tops, dark: dark.filter(Boolean).length * STEP, differ, flashes, lines }
}

const all = args.slice(cut + 1).map(measure), N = groups.length
for (const { loop, clash, bars, tops, dark, differ, flashes, lines } of all) {
  const energy = loop.about?.energy, lit = Array.from({ length: bars }, (_, b) => tops.filter((t) => t[b] > LIT).length), full = Array.from({ length: bars }, (_, b) => tops.filter((t) => t[b] >= FULL).length)
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, width = Math.max(...groups.map((g) => g.name.length))
  console.log(`\n${loop.name}  ${bars} bars, energy: ${energy ?? 'not set'}\n  highest level per bar: . dark, 1-9 tenths, # full`)
  groups.forEach((g, i) => {
    const rest = tops[i].filter((v) => v <= LIT).length
    console.log(`  ${g.name.padEnd(width)}  ${tops[i].map((v) => v <= LIT ? '.' : v >= 95 ? '#' : Math.min(9, Math.round(v / 10))).join('').replace(/(.{4})(?=.)/g, '$1 ')}  rests ${rest} of ${bars} bars${differ[i] === undefined ? '' : `, its lights differ in level ${Math.round(differ[i] * 100)}% of the time`}`)
  })
  console.log(`  groups lit: ${mean(lit).toFixed(1)} of ${N} on average; at full together: ${mean(full).toFixed(1)}`)
  console.log(`  whole room dark: ${dark} beats; level changes at bars: ${lines.join(', ') || 'none'}`)
  const most = Math.max(...flashes)
  console.log(`  flashes: up to ${most} per beat (strobe, cues and built-in effects not counted), over 3 a second above ${most ? Math.floor(180 / most) : '-'} BPM`)
  const look = [], limit = { low: 0.5, mid: 0.65, high: 0.75, peak: 0.9 }[energy]
  if (N > 2 && limit && mean(lit) > N * limit + 0.05) look.push(`too many groups lit for "${energy}": aim for ${(N * limit).toFixed(1)} or fewer on average`)
  const used = tops.filter((t) => t.some((v) => v > LIT)).length
  if (used > 2 && ['mid', 'high', 'peak'].includes(energy) && mean(lit) < used * 0.4) look.push(`thin for "${energy}": on average ${mean(lit).toFixed(1)} of the ${used} groups it uses are lit`)
  if (N > 1 && energy === 'low' && Math.max(...full) > 1) look.push('two groups at full in a low loop')
  if (N > 2 && energy !== 'low') for (const [i, g] of groups.entries()) if (!tops[i].some((v) => v <= LIT)) look.push(`${g.name} never rests for a whole bar`)
  if ((energy === 'high' || energy === 'peak') && !dark) look.push('the room is never dark: what makes the peak bright?')
  if (energy === 'low' && dark) look.push('a low loop should dim, not go black')
  if (clash.length) console.log(`  MUST FIX: a movement runs while the heads change position, at beat ${clash.join(', ')}`)
  console.log(look.length ? look.map((l) => `  LOOK: ${l}`).join('\n') : '  Within the usual ranges.')
}

if (all.length > 1) {
  const forms = new Map()
  for (const { loop, bars, lines } of all) { const k = `${bars} bars, changes at ${lines.join(', ') || 'none'}`; forms.set(k, [...(forms.get(k) ?? []), loop.name]) }
  console.log('\nThe set')
  for (const [form, names] of forms) if (names.length > 1) console.log(`  SAME FORM (${form}): ${names.join(', ')}`)
  const quarters = all.filter(({ lines, bars }) => bars === 16 && [5, 9, 13].every((b) => lines.includes(b))).length
  console.log(`  ${forms.size} different forms in ${all.length} loops; ${quarters} turn at bars 5, 9 and 13`)
}
