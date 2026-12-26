import { useState } from 'react'

/** The lights that are switched off on the screen: no tracks in the timeline, and dark in every preview. One choice for all editors of a project, and never part of a loop, look or cue. */
export function useHiddenLights(): [ReadonlySet<string>, (next: ReadonlySet<string>) => void, string] {
  const [key] = useState(() => `ssd-hidden-${location.hash.slice(1).split('/')[0]}`)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => { try { return new Set<string>(JSON.parse(localStorage.getItem(key) ?? '[]')) } catch { return new Set<string>() } })
  return [hidden, (next) => { setHidden(next); localStorage.setItem(key, JSON.stringify([...next])) }, key]
}
