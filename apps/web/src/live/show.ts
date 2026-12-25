import { DARK, loopSignal, withLook, type Signal } from '../../../../packages/model/src/simulate.ts'
import type { Autoloop, Fixture, Project, StaticLook } from '../api'
import type { Source } from './RoomView'

/** A plain, warm beam: enough to see where a head points. */
export const BEAM = '#F2D59B'

/** What plays in the 3D view: one autoloop, and any static looks over it, as in SoundSwitch. Kept outside React, like the playhead of the editor. */
export class LiveShow implements Source {
  bpm = 124; playing = false; loop: Autoloop | undefined; next: Autoloop | undefined; looks: string[] = []
  /** The position the moving heads show, whatever else plays. */
  position: string | undefined
  /** At the end of a loop: play it again, or go to the next one in its bank. */
  onward = false
  /** Waits for the end of the bar before another loop starts. */
  onBar = true
  private project: Project; private seconds = 0; private place = 0; private frame = 0; private last = 0; private subs = new Set<() => void>(); private taps: number[] = []; private version = 0
  constructor(project: Project) { this.project = project }
  /** For React: changes when something else than the time does. */
  stamp = () => this.version
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  private tell(changed = true) { if (changed) this.version++; for (const f of this.subs) f() }
  use(project: Project) {
    this.project = project
    const again = (l: Autoloop | undefined) => l && project.autoloops.find((x) => x.id === l.id)
    this.loop = again(this.loop); this.next = again(this.next); this.looks = this.looks.filter((id) => project.staticLooks.some((l) => l.id === id)); if (!project.venue.positions.some((x) => x.id === this.position)) this.position = undefined
    this.wake(); this.tell()
  }
  at = () => this.seconds
  beat = () => this.place
  running = () => this.frame !== 0
  signal = (f: Fixture): Signal => {
    const aim = this.position && f.capabilities.position ? this.project.venue.positions.find((x) => x.id === this.position)?.aim.find((a) => a.fixture === f.id) : undefined
    if (aim) return { ...DARK, colour: BEAM, level: 100, aim, position: this.position }
    let s = this.loop ? loopSignal(this.project, this.loop, f, this.place) : DARK
    for (const id of this.looks) s = withLook(this.project, s, this.look(id)?.fixtures.find((x) => x.fixture === f.id))
    return s
  }
  private look(id: string): StaticLook | undefined { return this.project.staticLooks.find((l) => l.id === id) }
  private wake() {
    const need = this.playing || this.looks.length > 0 || !!this.position // a look can hold a turning prism, and heads take time to get to a position
    if (need && !this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.step) } else if (!need && this.frame) { cancelAnimationFrame(this.frame); this.frame = 0 }
  }
  private step = (now: number) => {
    const dt = Math.min(0.25, Math.max(0, (now - this.last) / 1000)); this.last = now; this.seconds += dt
    let changed = false
    if (this.playing && this.loop) {
      const was = this.place, length = this.loop.lengthBeats; this.place += (dt * this.bpm) / 60
      if (this.next && (Math.floor(this.place / 4) > Math.floor(was / 4) || this.place >= length)) { this.start(this.next, this.place % 4); changed = true }
      else if (this.place >= length) { this.place %= length; if (this.onward) { this.start(this.following(this.loop), this.place); changed = true } }
    }
    this.frame = requestAnimationFrame(this.step); this.tell(changed)
  }
  private following(l: Autoloop): Autoloop { const list = this.project.banks.banks.find((b) => b.loops.includes(l.id))?.loops ?? [], id = list[(list.indexOf(l.id) + 1) % list.length]; return this.project.autoloops.find((x) => x.id === id) ?? l }
  private start(l: Autoloop, beat: number) { this.loop = l; this.next = undefined; this.place = beat }
  /** Another loop: at once when nothing plays, else at the end of the bar. The one that plays, pressed again, cancels what is waiting. */
  choose(l: Autoloop) {
    if (this.playing && this.onBar && this.loop) this.next = l === this.loop || l === this.next ? undefined : l; else this.start(l, 0)
    this.playing = true; this.wake(); this.tell()
  }
  toggle() { if (!this.loop) return; this.playing = !this.playing; if (!this.playing && this.next) this.start(this.next, 0); this.wake(); this.tell() }
  /** The last one switched on wins where two set the same thing. */
  hold(id: string, on: boolean) { this.looks = [...this.looks.filter((x) => x !== id), ...(on ? [id] : [])]; this.wake(); this.tell() }
  /** Turns the moving heads to a position, or back to what plays. */
  point(id: string | undefined) { this.position = id; this.wake(); this.tell() }
  set(part: Partial<Pick<LiveShow, 'bpm' | 'onward' | 'onBar'>>) { Object.assign(this, part); this.tell() }
  seek(beat: number) { if (this.loop) this.place = Math.min(this.loop.lengthBeats - 0.001, Math.max(0, beat)); this.tell() }
  tap() {
    const now = performance.now(); this.taps = [...this.taps.filter((t) => now - t < 2500), now].slice(-8)
    if (this.taps.length > 2) this.bpm = Math.min(220, Math.max(40, Math.round((60000 * (this.taps.length - 1)) / (now - this.taps[0]!))))
    this.tell()
  }
  stop() { this.playing = false; this.looks = []; this.position = undefined; this.wake() }
}
