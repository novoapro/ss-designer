import { readChannel, channelUses, type Gobo, type Program } from './body.ts'
import type { MotorAim } from './direction.ts'
import { seen } from './extra.ts'
import { headAt, lightAt, mix, strobeAt } from './playback.ts'
import type { Autoloop, Fixture, LookFixture, AiContext, Project } from './schema.ts'
import { flashRate } from './strobe.ts'

/** What reaches a light at one moment, from a loop and the static looks over it. For the pictures and the 3D view. */
export interface Signal {
  /** As the eye gets it; undefined when nothing sets one. */
  colour: string | undefined
  /** Percent, before strobe. */
  level: number
  /** Speed in percent; 0 is no strobe. */
  strobe: number
  aim: MotorAim | undefined
  position: string | undefined
  /** The attributes that something has set, as DMX values. */
  values: Record<string, number>
}
export const DARK: Signal = { colour: undefined, level: 0, strobe: 0, aim: undefined, position: undefined, values: {} }
/** What a light that is hidden on the screen shows: nothing, with its head where it would be. */
export const blackout = (s: Signal): Signal => ({ ...DARK, aim: s.aim })

type Step = { beat: number; attribute: string; value: number }
const steps = new WeakMap<Autoloop, { cues: unknown; by: Map<string, Step[]> }>()
/** Every value the attribute cues of a loop send, by light. Worked out once, since playing asks for it many times a second. */
function stepsOf(p: Pick<Project, 'venue'>, loop: Autoloop): Map<string, Step[]> {
  const old = steps.get(loop)
  if (old?.cues === p.venue.attributeCues) return old.by
  const by = new Map<string, Step[]>(), all = new Map(p.venue.attributeCues.map((c) => [c.id, c]))
  for (const { beat, cue } of [...(loop.main.cues ?? [])].sort((a, b) => a.beat - b.beat)) for (const s of all.get(cue)?.settings ?? []) by.set(s.fixture, [...(by.get(s.fixture) ?? []), { beat, attribute: s.attribute, value: s.value }])
  steps.set(loop, { cues: p.venue.attributeCues, by })
  return by
}
/** The attributes in force at a beat. A cue holds until another changes the same attribute, and the loop repeats, so before its first cue a value is what the round before left. */
export function attributesAt(p: Pick<Project, 'venue'>, loop: Autoloop, fixture: string, beat: number): Record<string, number> {
  const list = stepsOf(p, loop).get(fixture) ?? [], out: Record<string, number> = {}
  for (const s of list) if (s.beat > beat) out[s.attribute] = s.value
  for (const s of list) if (s.beat <= beat) out[s.attribute] = s.value
  return out
}
export function loopSignal(p: Project, loop: Autoloop, f: Fixture, beat: number): Signal {
  const l = lightAt(p.venue, loop, f, beat)
  return { colour: l.colour, level: f.capabilities.dimmer ? l.level : 0, strobe: strobeAt(p.venue, loop, f, beat), position: l.position, aim: f.capabilities.position ? headAt(p, loop, f.id, beat) : undefined, values: attributesAt(p, loop, f.id, beat) }
}
/** A static look over what is running: it takes over only what it sets. */
export function withLook(p: Project, under: Signal, look: LookFixture | undefined): Signal {
  if (!look) return under
  const aim = look.position && p.venue.positions.find((x) => x.id === look.position)?.aim.find((a) => a.fixture === look.fixture)
  return {
    colour: look.colour ? seen(look.colour, look.colourExtra) : under.colour, level: look.intensity ?? (under === DARK && look.colour ? 100 : under.level), strobe: look.strobe ?? under.strobe,
    aim: aim || under.aim, position: aim ? look.position : under.position, values: look.attributes ? { ...under.values, ...look.attributes } : under.values,
  }
}

/** What the attributes make the light do. Levels are 0 to 1, spins -1 to 1 of the fastest turning. */
export interface Effects {
  gobo: Gobo; /** The gobo wheel steps through its pictures. */ goboCycle: number; goboSpin: number; goboTurn: number
  prism: { spin: number } | undefined; zoom: number | undefined; white: number; whiteStrobe: number; flash: number; smoke: number
  motor: { spin: number; at: number } | undefined; laser: { colours: string[]; spin: number; strobe: number } | undefined
  program: { kind: Program; colours: string[]; speed: number; name: string | undefined } | undefined
}
const RAINBOW = ['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF']
export function effectsOf(f: Fixture, context: Pick<AiContext, 'models'>, values: Record<string, number>): Effects {
  const e: Effects = { gobo: 'open', goboCycle: 0, goboSpin: 0, goboTurn: 0, prism: undefined, zoom: undefined, white: 0, whiteStrobe: 0, flash: 0, smoke: 0, motor: undefined, laser: undefined, program: undefined }
  let laserSpin = 0, laserStrobe = 0, speed: number | undefined
  for (const { name, use } of channelUses(f, context)) {
    const v = values[name]
    if (v === undefined || use.does === 'none') continue
    const r = readChannel(use, v)
    if (r.off) continue
    switch (use.does) {
      case 'gobo': if (r.range?.picture) { e.gobo = r.range.picture; e.goboSpin = r.spin } else if (r.spin) e.goboCycle = r.spin; break
      case 'gobo-turn': if (r.spin) e.goboSpin = r.spin; else e.goboTurn = r.level; break
      case 'prism': e.prism = { spin: r.spin }; break
      case 'zoom': e.zoom = r.level; break
      case 'white': e.white = Math.max(e.white, r.level); break
      case 'white-strobe': e.whiteStrobe = r.level * 100; break
      case 'flash': e.flash = r.level * 100; break
      case 'smoke': e.smoke = r.level; break
      case 'motor': e.motor = { spin: r.spin, at: r.spin ? 0 : r.level }; break
      case 'laser': e.laser = { colours: r.range?.colours ?? ['#FF0000', '#00FF00'], spin: 0, strobe: 0 }; break
      case 'laser-turn': laserSpin = r.spin; break
      case 'laser-strobe': laserStrobe = r.level * 100; break
      case 'program': e.program = { kind: r.range?.program ?? 'chase', colours: r.range?.colours ?? RAINBOW, speed: r.spin ? Math.abs(r.spin) : 0.4, name: r.range?.name }; break
      case 'program-speed': speed = r.level; break
    }
  }
  if (e.laser) e.laser = { ...e.laser, spin: laserSpin, strobe: laserStrobe }
  if (e.program && speed !== undefined) e.program.speed = speed
  return e
}

/** The colour a light gives without a colour of its own: a wheel rests on open white and a plain lamp is warm, but red, green and blue LEDs are simply off. */
export const lampColour = (f: Pick<Fixture, 'capabilities' | 'colourExtras' | 'wheelColours'>): string | undefined => (f.capabilities.colour === 'wheel' ? '#FFFFFF' : f.capabilities.colour === 'none' && f.capabilities.dimmer && !f.colourExtras?.length ? '#FFE2B0' : undefined)

/** Whether a strobe is lit at a moment. `at` counts seconds. */
export const strobeOn = (percent: number, at: number) => { const rate = flashRate(percent); return rate <= 0 || (at * rate) % 1 < Math.min(0.45, 0.06 * rate) }

/**
 * One LED zone of a light that runs a program of its own, 0 to 1 along the light. How the real program looks is in the manual at best, so
 * this shows its kind, colours and speed. Never faster than 2.5 changes a second in brightness: only a strobe may flash.
 */
export function programColour(p: NonNullable<Effects['program']>, along: number, at: number): { colour: string; level: number } {
  const c = p.colours.length ? p.colours : RAINBOW, turns = at * (0.15 + p.speed * 1.35), pick = (i: number) => c[((Math.floor(i) % c.length) + c.length) % c.length]!, blend = (i: number) => mix(pick(i), pick(i + 1), i - Math.floor(i))
  switch (p.kind) {
    case 'solid': return { colour: c[0]!, level: 1 }
    case 'fade': return { colour: blend(turns), level: 1 }
    case 'jump': return { colour: pick(turns), level: 1 }
    case 'pulse': return { colour: pick(turns), level: 0.15 + 0.85 * Math.sin(Math.PI * (turns % 1)) ** 2 }
    case 'rainbow': return { colour: blend(along * c.length + turns), level: 1 }
    case 'chase': { const x = along * 3 - turns * 1.6, n = Math.floor(x), t = x - n; return { colour: pick(n), level: t < 0.5 ? 1 : 0.06 } }
  }
}
