import { FormatError, IO } from './io.ts'

export interface LoopEntry { slot: number; lengthBars: number; name: string; bank: number }
export interface LoopIndex { docver: number; banks: string[]; entries: LoopEntry[]; order: number[][] }

function index(io: IO, f: Partial<LoopIndex>): LoopIndex {
  const { footerA, footerB } = io.header()
  if (footerA || footerB) throw new FormatError('unexpected footer in autoloop index')
  const docver = io.u32(f.docver)
  if (docver !== 2 && docver !== 3) throw new FormatError(`unsupported autoloop index version ${docver}`)
  const banks = io.list<string>(f.banks, (b) => {
    io.k('bank', 1)
    return io.wstr(typeof b === 'string' ? b : '')
  })
  const entries = io.list(f.entries, (e) => {
    io.k('index entry', 2)
    const slot = io.u32(e.slot), lengthBars = io.u32(e.lengthBars)
    io.k('index entry', 1)
    return { slot, lengthBars, name: io.wstr(e.name), bank: io.u32(e.bank) }
  })
  const order = banks.map((_, b) => {
    const slots = io.list<number>(f.order?.[b], (s) => io.u32(typeof s === 'number' ? s : 0))
    if (io.u8(1) !== 1) throw new FormatError('bad bank order')
    return slots
  })
  if (io.reading && io.pos !== io.bytes.length) throw new FormatError('unread bytes at the end of the autoloop index')
  return { docver, banks, entries, order }
}

export const readLoopIndex = (bytes: Uint8Array): LoopIndex => index(new IO(bytes), {})
export function writeLoopIndex(f: LoopIndex): Uint8Array {
  const io = new IO()
  index(io, f)
  return io.done()
}
