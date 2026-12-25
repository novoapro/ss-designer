import { createContext, useContext, useState } from 'react'
import type { Extra } from '../../../packages/model/src/extra.ts'
import { Icon } from './ui'

export interface Swatch { name: string; colour: string; /** White, amber and UV LEDs. */ extra?: Extra | undefined }
/** The user's own colours, shared by every place a colour is picked. */
export const Palette = createContext<{ colours: Swatch[]; /** Gets the list as it is by then: an earlier colour may still be on its way. */ change: (edit: (now: Swatch[]) => Swatch[]) => void }>({ colours: [], change: () => {} })
export const BASIC: Swatch[] = [['Red', '#FF0000'], ['Orange', '#FF6A00'], ['Amber', '#FFB000'], ['Yellow', '#FFFF00'], ['Green', '#00FF00'], ['Mint', '#00FFB0'], ['Cyan', '#00FFFF'], ['Azure', '#0080FF'], ['Blue', '#0000FF'], ['Violet', '#8000FF'], ['Magenta', '#FF00FF'], ['Rose', '#FF0080'], ['White', '#FFFFFF'], ['Warm white', '#FFE0B0']].map(([name, colour]) => ({ name: name!, colour: colour! }))

/** The LEDs by themselves, for lights that have them. */
export const LEDS = { white: { name: 'White LED', colour: '#000000', extra: { white: 255 } }, amber: { name: 'Amber LED', colour: '#000000', extra: { amber: 255 } }, uv: { name: 'UV', colour: '#000000', extra: { uv: 255 } } } satisfies Record<string, Swatch>

export function NewColour({ start = '#FFD700' }: { start?: string }) {
  const { colours, change } = useContext(Palette)
  const [colour, setColour] = useState(start), [name, setName] = useState('')
  const known = colours.some((c) => c.colour === colour && !c.extra)
  const add = () => { change((now) => [...now.filter((c) => c.colour !== colour || c.extra), { name: name.trim() || colour, colour }]); setName('') }
  return (
    <form className="new-colour" onSubmit={(e) => { e.preventDefault(); if (!known) add() }}>
      <input type="color" aria-label="New colour" value={colour.toLowerCase()} onChange={(e) => setColour(e.target.value.toUpperCase())} />
      <input aria-label="Name of the new colour" placeholder={colour} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <button disabled={known} title={known ? 'Already in your colours' : 'Add to your colours'}><Icon name="plus" />Add</button>
    </form>
  )
}
