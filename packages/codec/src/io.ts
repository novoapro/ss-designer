export class FormatError extends Error {}

const MAGIC = 0x5509aaaa
const HEADER = 16

/**
 * A cursor that either reads or writes. Each grammar function takes the current value and
 * returns the value on the wire, so one definition serves both directions.
 */
export class IO {
  readonly reading: boolean
  pos = 0
  private view: DataView
  bytes: Uint8Array

  constructor(input?: Uint8Array) {
    this.reading = input !== undefined
    this.bytes = input ?? new Uint8Array(4096)
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength)
  }

  private need(n: number): number {
    const at = this.pos
    if (at + n > this.bytes.length) {
      if (this.reading) throw new FormatError(`unexpected end of file at 0x${at.toString(16)}`)
      const next = new Uint8Array(Math.max(this.bytes.length * 2, at + n))
      next.set(this.bytes)
      this.bytes = next
      this.view = new DataView(next.buffer)
    }
    this.pos += n
    return at
  }

  u8(v = 0): number {
    const at = this.need(1)
    if (this.reading) return this.view.getUint8(at)
    this.view.setUint8(at, v)
    return v
  }
  u16(v = 0): number {
    const at = this.need(2)
    if (this.reading) return this.view.getUint16(at, true)
    this.view.setUint16(at, v, true)
    return v
  }
  u32(v = 0): number {
    const at = this.need(4)
    if (this.reading) return this.view.getUint32(at, true)
    this.view.setUint32(at, v >>> 0, true)
    return v >>> 0
  }
  i32(v = 0): number {
    const at = this.need(4)
    if (this.reading) return this.view.getInt32(at, true)
    this.view.setInt32(at, v, true)
    return v
  }
  f64(v = 0): number {
    const at = this.need(8)
    if (this.reading) return this.view.getFloat64(at, true)
    this.view.setFloat64(at, v, true)
    return v
  }
  /** Constant u32s: checked when reading, emitted when writing. */
  k(what: string, ...values: number[]): void {
    for (const want of values) {
      const at = this.pos
      const got = this.u32(want)
      if (got !== want >>> 0) throw new FormatError(`${what}: expected ${want >>> 0}, found ${got} at 0x${at.toString(16)}`)
    }
  }
  guid(v = ''): string {
    const at = this.need(16)
    if (this.reading) return guidAt(this.bytes, at)
    this.bytes.set(guidBytes(v), at)
    return v
  }
  wstr(v = ''): string {
    const n = this.u32(v.length + 1)
    if (n < 1 || n > 4096) throw new FormatError(`bad string length ${n} at 0x${(this.pos - 4).toString(16)}`)
    let out = ''
    for (let i = 0; i < n; i++) {
      const c = this.u16(i < v.length ? v.charCodeAt(i) : 0)
      if (i < n - 1) out += String.fromCharCode(c)
      else if (c !== 0) throw new FormatError(`unterminated string at 0x${this.pos.toString(16)}`)
    }
    return this.reading ? out : v
  }
  list<T>(items: T[] | undefined, each: (item: T, index: number) => T): T[] {
    const n = this.u32(items?.length ?? 0)
    if (this.reading && n > this.bytes.length) throw new FormatError(`bad list length ${n} at 0x${(this.pos - 4).toString(16)}`)
    const out: T[] = []
    for (let i = 0; i < n; i++) out.push(each((items?.[i] ?? {}) as T, i))
    return out
  }
  patchU32(at: number, v: number): void {
    this.view.setUint32(at, v, true)
  }
  done(): Uint8Array {
    return this.bytes.slice(0, this.pos)
  }

  /** Common file envelope. Returns footer offsets (zero when writing; patched later). */
  header(): { footerA: number; footerB: number } {
    if (this.reading && this.bytes.length < HEADER) throw new FormatError('file is too short to be a SoundSwitch file')
    this.k('not a SoundSwitch file (magic)', MAGIC)
    this.k('container version', 3)
    return { footerA: this.u32(0), footerB: this.u32(0) }
  }
}

const GUID_ORDER = [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15]

export function guidAt(bytes: Uint8Array, at: number): string {
  const h = GUID_ORDER.map((i) => (bytes[at + i] ?? 0).toString(16).padStart(2, '0')).join('').toUpperCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function guidBytes(guid: string): Uint8Array {
  const h = guid.replaceAll('-', '')
  if (!/^[0-9a-fA-F]{32}$/.test(h)) throw new FormatError(`bad GUID "${guid}"`)
  const out = new Uint8Array(16)
  GUID_ORDER.forEach((to, i) => (out[to] = parseInt(h.slice(i * 2, i * 2 + 2), 16)))
  return out
}

/** SoundSwitch keeps GUID-keyed maps sorted by raw bytes. */
export function compareGuids(a: string, b: string): number {
  const x = guidBytes(a), y = guidBytes(b)
  for (let i = 0; i < 16; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}
