/**
 * Roughly when a strobe flashes. SoundSwitch only sends a speed in percent, and every light makes its own rate of that, so this is a guide and
 * not a measurement: 100% is taken as 20 flashes a second, about what a fast LED strobe does, and the rest in proportion.
 */
export const FASTEST = 20
export const flashRate = (percent: number) => (percent / 100) * FASTEST
/** A flash is short, however slow the strobe is; in seconds. */
const FLASH = 0.06

/** The flashes of a block, in beats from its start. The speed runs evenly from `start` to `end`. `every` leaves out all but each so-manieth, for when they are too close to draw. */
export function flashesOf(block: { from: number; to: number; start: number; end: number }, bpm: number, every = 1): { at: number; length: number }[] {
  const beat = 60 / bpm, time = (block.to - block.from) * beat, a = flashRate(block.start), b = flashRate(block.end), gain = (b - a) / time, count = ((a + b) / 2) * time, out: { at: number; length: number }[] = []
  for (let n = 0; n < count - 1e-6; n += every) {
    // How many flashes there have been grows with the speed; this is the moment it reaches n.
    const at = n && (2 * n) / (a + Math.sqrt(Math.max(0, a * a + 2 * gain * n))), rate = a + gain * at
    out.push({ at: at / beat, length: Math.min(time - at, every * FLASH, rate > 0 ? (every * 0.45) / rate : Infinity) / beat })
  }
  return out
}
/** How many flashes one dash has to stand for so that even the fastest strobe has `gap` pixels from dash to dash. The same for all blocks, so that denser always means faster. */
export function flashesPerDash(pixelsPerBeat: number, bpm: number, gap = 4): number {
  let n = 1
  while ((n / FASTEST) * (bpm / 60) * pixelsPerBeat < gap) n *= 2
  return n
}
