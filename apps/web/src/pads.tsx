import { useState, type DragEvent, type ReactNode } from 'react'
import { Dialog } from './dialog'
import { pulse } from './motion'

/** One page of the controller: 32 pads, four across and eight down, numbered down each column as in SoundSwitch, reached by picking one of four banks. */
export const PER_BANK = 32
export const BANKS = 4

/**
 * Kept outside React: saving remounts the screen, and being thrown back to the first bank
 * after every change would lose your place.
 */
const lastSeen = new Map<string, number>()
export function useBank(key: string, count: number) {
  const [at, setAt] = useState(() => lastSeen.get(key) ?? 0)
  return [Math.min(at, count - 1), (n: number) => { lastSeen.set(key, n); pulse('bank'); setAt(n) }] as const
}

export interface BankTab {
  name: string
  /** How many of its pads are in use. */
  used: number
  /** Ticks everything in the bank, including what is not on screen. */
  tick?: ReactNode
  /** Shown in place of the name once the bank is chosen, for banks whose name can be edited. */
  rename?: ReactNode
  /** What is dragged onto the tab moves to that bank. */
  onDragOver?: (e: DragEvent<HTMLElement>) => void
  onDrop?: (e: DragEvent<HTMLElement>) => void
  /** Nothing dragged can go here. */
  blocked?: boolean
  over?: boolean
}

/** The row of banks above a pad grid. The chosen one shows its pads below. */
export function BankBar({ tabs, at, pick, actions }: { tabs: BankTab[]; at: number; pick: (n: number) => void; actions?: ReactNode }) {
  return (
    <div className="bank-bar">
      {tabs.map((t, i) => (
        <span key={t.name} className={`bank-tab ${i === at ? 'on' : ''} ${t.blocked ? 'blocked' : ''} ${t.over ? 'over' : ''}`} onDragOver={t.onDragOver} onDrop={t.onDrop}>
          {t.tick}
          {i === at && t.rename ? t.rename : <button className="plain" aria-pressed={i === at} onClick={() => pick(i)}>{t.name}</button>}
          <em>{t.used}/{PER_BANK}</em><i className="used" style={{ width: `${(t.used / PER_BANK) * 100}%` }} aria-hidden />
        </span>
      ))}
      <span className="grow" />{actions}
    </div>
  )
}

/** The 4 x 8 page itself. Pads keep their place whatever the search hides, so they match the hardware. */
export const Pads = ({ children }: { children: ReactNode }) => <div className="pads">{children}</div>

/** Moving into a full bank: asks which of its pads to switch places with. The one that was there goes to the pad the moved one leaves. */
export function SwitchDialog({ name, bank, pads, home, pick, close }: { name: string; bank: string; pads: { id: string; name: string; pad: number }[]; /** The pad it leaves, in words. */ home: string; pick: (id: string) => void; close: () => void }) {
  return (
    <Dialog title={`${bank} is full`} wide onCancel={close}>
      <p>Choose the pad for "{name}". What is there now goes to {home}.</p>
      <div className="pads switch">{pads.map((p) => <button type="button" key={p.id} className="slot" aria-label={`Switch with ${p.name}, pad ${p.pad}`} onClick={() => { close(); pick(p.id) }}><small>{p.pad}</small><b>{p.name}</b></button>)}</div>
    </Dialog>
  )
}
