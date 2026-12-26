import { FormatError } from './io.ts'

/**
 * The colour ("MIDI Output Color") and mode of each button on screen and on a MIDI controller. SoundSwitch keeps them in the project's
 * `recordable` folder, by the name of the control. Worked out from its files and from how it reads them.
 */
export interface Button { name: string; colour: string; /** How opaque the colour is, 0 to 254. Not there when it is fully opaque, as nearly all are. */ alpha?: number | undefined; /** 1 in toggle mode: a press switches it on and the next one off. 0 in press mode: on only while held. */ flag: number }
/** The first 8 pads of each autoloop bank and the first 32 looks; the other pads; the looks of each venue. */
export const BUTTON_FILES = { first: 'f87a4dfc2a52298e7e4f71fa8a89395a.dat', rest: 'fd852d1031114df1c6fcd630a41553d3.dat', looks: 'dd197e2a91e9ae3c0ca97cbf13efe9b9.dat' } as const

const HEAD = [0xef, 0xbe, 0xad, 0xde, 1, 0], TAIL = [0xef, 0xbe, 0xad, 0xde], MAP = [8, 3, 0x38, 1], TEXT = [5, 3, 0x38, 1]
const hex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase()

class Reader {
  pos = 0
  private d: Uint8Array
  constructor(d: Uint8Array) { this.d = d }
  byte(): number { const v = this.d[this.pos++]; if (v === undefined) throw new FormatError('button colours: unexpected end'); return v }
  k(want: number[]) { for (const w of want) if (this.byte() !== w) throw new FormatError(`button colours: unexpected byte at 0x${(this.pos - 1).toString(16)}`) }
  text(): string { this.k(TEXT); let s = ''; for (let c = this.byte(); c; c = this.byte()) s += String.fromCharCode(c); return s }
  map<T>(each: () => T): T[] {
    this.k(MAP)
    let n = 0
    for (let i = 0; i < 8; i++) n += this.byte() * 2 ** (8 * i)
    if (n > this.d.length) throw new FormatError('button colours: bad count')
    return Array.from({ length: n }, each)
  }
  buttons(): Button[] {
    return this.map(() => {
      const name = this.text(), b = this.byte(), g = this.byte(), r = this.byte(), alpha = this.byte()
      return { name, colour: `#${hex(r)}${hex(g)}${hex(b)}`, ...(alpha === 255 ? {} : { alpha }), flag: this.byte() }
    })
  }
}
function whole<T>(d: Uint8Array, read: (r: Reader) => T): T {
  const r = new Reader(d)
  r.k(HEAD)
  const out = read(r)
  r.k(TAIL)
  if (r.pos !== d.length) throw new FormatError('button colours: unread bytes at the end')
  return out
}
const text = (s: string) => [...TEXT, ...[...s].map((c) => c.charCodeAt(0)), 0]
const map = <T>(items: T[], each: (x: T) => number[]) => [...MAP, ...Array.from({ length: 8 }, (_, i) => Math.floor(items.length / 2 ** (8 * i)) % 256), ...items.flatMap(each)]
const buttons = (list: Button[]) => map(list, (b) => [...text(b.name), ...[5, 3, 1].map((i) => parseInt(b.colour.slice(i, i + 2), 16)), b.alpha ?? 255, b.flag])

export const readButtons = (d: Uint8Array): Button[] => whole(d, (r) => r.buttons())
export const writeButtons = (list: Button[]): Uint8Array => Uint8Array.from([...HEAD, ...buttons(list), ...TAIL])
export interface VenueButtons { venue: string; buttons: Button[] }
export const readVenueButtons = (d: Uint8Array): VenueButtons[] => whole(d, (r) => r.map(() => ({ venue: r.text(), buttons: r.buttons() })))
export const writeVenueButtons = (list: VenueButtons[]): Uint8Array => Uint8Array.from([...HEAD, ...map(list, (v) => [...text(v.venue), ...buttons(v.buttons)]), ...TAIL])
