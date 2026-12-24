import { flushSync } from 'react-dom'

/**
 * Movement that explains what happened: which way you went, and where things landed.
 * All of it is skipped when the system asks for less motion, and nothing waits for it: clicks go through while it runs.
 */
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export type Way = 'tab' | 'in' | 'out' | 'bank' | 'panel'
let timer: ReturnType<typeof setTimeout> | undefined
/**
 * Lets the style sheet play its entrances for a moment. Saving remounts the screen, so an entrance
 * tied to mounting alone would replay after every change.
 */
export function pulse(way: Way) {
  const root = document.documentElement
  clearTimeout(timer)
  root.dataset.go = way
  timer = setTimeout(() => { delete root.dataset.go }, 520)
}

const named = (item: string | undefined) => (item ? document.querySelector<HTMLElement>(`[data-morph="${CSS.escape(item)}"]`) : null)
const label = (el: HTMLElement | null, name: string) => { if (el) el.style.viewTransitionName = name }

/** Goes to another screen. The name of `item` travels between its pad and the title of its editor. */
export function travel(way: Way, item: string | undefined, update: () => void) {
  pulse(way)
  if (still() || !document.startViewTransition) return update()
  const old = named(item)
  label(old, 'morph')
  let now: HTMLElement | null = null
  const t = document.startViewTransition(() => { label(old, ''); flushSync(update); now = named(item); label(now, 'morph') })
  // A second click skips the first animation, which is not an error.
  t.ready.catch(() => {})
  t.finished.catch(() => {}).finally(() => label(now, ''))
}

let marked: { at: string; places: Map<string, DOMRect> } | undefined
const movable = () => document.querySelectorAll<HTMLElement>('[data-flip]')
/** Remembers where everything is, just before a change is shown. */
export function mark() {
  marked = still() ? undefined : { at: location.hash, places: new Map([...movable()].map((el) => [el.dataset.flip!, el.getBoundingClientRect()])) }
}
/** Slides what moved from its old place to its new one, and lets new items pop in. */
export function settle() {
  const from = marked
  marked = undefined
  if (!from || from.at !== location.hash || !from.places.size) return
  const moves: (() => void)[] = []
  for (const el of movable()) {
    const old = from.places.get(el.dataset.flip!)
    if (!old) { moves.push(() => el.animate([{ opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1 }], { duration: 320, easing: 'cubic-bezier(.2, 1.4, .4, 1)' })); continue }
    const now = el.getBoundingClientRect(), x = old.left - now.left, y = old.top - now.top
    if (Math.abs(x) > 1 || Math.abs(y) > 1) moves.push(() => el.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: 380, easing: 'cubic-bezier(.2, .8, .2, 1)' }))
  }
  for (const move of moves) move()
}
