import { useSyncExternalStore } from 'react'

/** Kept outside React state so playback redraws only what follows the playhead. */
export class Playhead {
  beat = 0
  playing = false
  bpm = 124
  length = 64
  private subs = new Set<() => void>()
  private frame = 0
  private last = 0
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  private tell() { for (const f of this.subs) f() }
  seek(b: number) { this.beat = Math.min(this.length, Math.max(0, b)); this.tell() }
  setBpm(v: number) { this.bpm = v; this.tell() }
  toggle() { if (this.playing) this.stop(); else { this.playing = true; this.last = performance.now(); this.frame = requestAnimationFrame(this.step); this.tell() } }
  stop() { this.playing = false; cancelAnimationFrame(this.frame); this.tell() }
  private step = (now: number) => {
    this.beat = (this.beat + ((now - this.last) / 60000) * this.bpm) % this.length
    this.last = now
    this.tell()
    this.frame = requestAnimationFrame(this.step)
  }
}
export const useBeat = (p: Playhead) => useSyncExternalStore(p.subscribe, () => p.beat)
export const usePlaying = (p: Playhead) => useSyncExternalStore(p.subscribe, () => p.playing)
export const useBpm = (p: Playhead) => useSyncExternalStore(p.subscribe, () => p.bpm)
