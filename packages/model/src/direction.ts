import type { AiContext, VenueInfo } from './schema.ts'

/**
 * Where a moving head's beam goes. SoundSwitch stores only motor percentages, so how the head is mounted and
 * how far its motors turn come from the context, with estimates until the user sets them.
 */
export interface HeadSetup { mount: 'hanging' | 'standing'; panRange: number; tiltRange: number; frontPan: number; panReversed: boolean }
export interface MotorAim { pan: number; tilt: number }
/** Seen from the room, looking at the lights: x to the right, y towards the viewer, z up; length 1. `yaw` is how far the arms are turned. */
export interface Pose { x: number; y: number; z: number; yaw: number; mount: HeadSetup['mount'] }

const RAD = Math.PI / 180
type Saved = { positions: VenueInfo['positions'] }
const aimsOf = (venue: Saved, fixture: string): MotorAim[] => venue.positions.flatMap((p) => p.aim.filter((a) => a.fixture === fixture))

export function headSetup(venue: Saved, context: Pick<AiContext, 'fixtures'>, fixture: string): HeadSetup {
  const n = context.fixtures[fixture] ?? {}, panRange = n.panRange ?? 540, tiltRange = n.tiltRange ?? 270
  return { mount: n.mount ?? 'hanging', panRange, tiltRange, panReversed: n.panReversed ?? false, frontPan: n.frontPan ?? guessFront(aimsOf(venue, fixture), panRange, tiltRange) }
}

/** Heads are mounted in quarter turns, and most positions are in the room: take the quarter turn nearest to where they point. */
function guessFront(aims: MotorAim[], panRange: number, tiltRange: number): number {
  let sin = 0, cos = 0
  for (const a of aims) { const lean = Math.sin(((a.tilt - 50) / 100) * tiltRange * RAD), turn = (a.pan / 100) * panRange * RAD; sin += lean * Math.sin(turn); cos += lean * Math.cos(turn) }
  if (Math.hypot(sin, cos) < 0.01) return 50
  const quarter = ((Math.round(Math.atan2(sin, cos) / RAD / 90) * 90) + 360) % 360
  return Math.round((quarter / panRange) * 10000) / 100
}

/** At 50% tilt the beam leaves straight out of the base: up when standing, down when hanging. Hanging also swaps left and right. */
export function poseOf(s: HeadSetup, aim: MotorAim): Pose {
  const yaw = ((aim.pan - s.frontPan) / 100) * s.panRange * RAD * (s.panReversed ? -1 : 1), lean = ((aim.tilt - 50) / 100) * s.tiltRange * RAD
  const side = s.mount === 'hanging' ? -1 : 1
  return { x: side * Math.sin(lean) * Math.sin(yaw), y: Math.sin(lean) * Math.cos(yaw), z: side * Math.cos(lean), yaw, mount: s.mount }
}
/** Pointing level at the room, for showing a head without a position. */
export const restAim = (s: HeadSetup): MotorAim => ({ pan: s.frontPan, tilt: Math.min(100, 50 + (90 / s.tiltRange) * 100) })

/** Which way each motor moves the beam around the places this head is used for: +1 when more pan is right, more tilt is higher. */
export function motorSigns(s: HeadSetup, venue: Saved, fixture: string): { pan: 1 | -1; tilt: 1 | -1 } {
  const aims = aimsOf(venue, fixture), mean = (get: (a: MotorAim) => number) => aims.reduce((n, a) => n + get(a), 0) / aims.length
  const at = aims.length ? { pan: mean((a) => a.pan), tilt: mean((a) => a.tilt) } : restAim(s)
  const change = (d: MotorAim, axis: 'x' | 'z') => poseOf(s, { pan: at.pan + d.pan, tilt: at.tilt + d.tilt })[axis] - poseOf(s, { pan: at.pan - d.pan, tilt: at.tilt - d.tilt })[axis]
  return { pan: change({ pan: 0.5, tilt: 0 }, 'x') < 0 ? -1 : 1, tilt: change({ pan: 0, tilt: 0.5 }, 'z') < 0 ? -1 : 1 }
}

export function directionText(p: Pose): string {
  const height = Math.round(Math.asin(Math.max(-1, Math.min(1, p.z))) / RAD), turn = Math.atan2(p.x, p.y) / RAD, side = turn > 0 ? 'right' : 'left', t = Math.abs(turn)
  if (Math.abs(height) > 80) return height > 0 ? 'Straight up' : 'Straight down'
  const way = t < 15 ? 'towards the room' : t < 70 ? `towards the room, ${side}` : t < 110 ? `to the ${side}` : t < 165 ? `away from the room, ${side}` : 'away from the room'
  return `${height === 0 ? 'Level' : `${Math.abs(height)}° ${height > 0 ? 'up' : 'down'}`}, ${way}`
}

/** Motor values that send the beam `turn` degrees to the right (negative: left) and `height` degrees up, both as seen from the room. */
export function aimAt(s: HeadSetup, turn: number, height: number): MotorAim | undefined {
  const x = Math.cos(height * RAD) * Math.sin(turn * RAD), y = Math.cos(height * RAD) * Math.cos(turn * RAD), z = Math.sin(height * RAD), side = s.mount === 'hanging' ? -1 : 1
  const upright = Math.abs(z) > 0.9999, options: MotorAim[] = []
  for (const flip of [1, -1]) for (const lap of [-1, 0, 1]) {
    const lean = (flip * Math.acos(Math.max(-1, Math.min(1, side * z)))) / RAD, yaw = upright ? 0 : Math.atan2(flip * side * x, flip * y) / RAD
    options.push({ pan: s.frontPan + (((s.panReversed ? -yaw : yaw) + lap * 360) / s.panRange) * 100, tilt: 50 + (lean / s.tiltRange) * 100 })
  }
  // Closest to facing the room, so heads do not spin round between positions.
  const best = options.filter((o) => o.pan >= 0 && o.pan <= 100 && o.tilt >= 0 && o.tilt <= 100).sort((a, b) => Math.abs(a.pan - s.frontPan) - Math.abs(b.pan - s.frontPan) || b.tilt - a.tilt)[0]
  return best && { pan: Math.round(best.pan * 100) / 100, tilt: Math.round(best.tilt * 100) / 100 }
}
