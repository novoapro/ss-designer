import { useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import type { Fixture, Project } from '../api'
import type { Branch } from '../../../../packages/model/src/rig.ts'
import { dmxRange, fixtureLabel, Menu } from '../ui'
import { codeOf, fade, KindMark, tone, toneKey } from '../marks'
import { itemKey, label, startOf, TITLES, type Item, type Kind } from './model'

/** The kinds that can be switched off. A light's own override ranges go with intensity, as they mean nothing without it. */
export const KINDS = ['intensity', 'colour', 'strobe', 'positions', 'movements', 'cues'] as const satisfies readonly Kind[]
/** An override range is part of what it is for: a light's own intensity or positions. */
export const filterOf = (k: Kind): Kind => (k === 'active' ? 'intensity' : k === 'placed' ? 'positions' : k)
/** What the timeline leaves out: lights, whole kinds of events, and single things such as one cue, wherever it is used (see itemKey). */
export interface Hidden { lights: ReadonlySet<string>; kinds: ReadonlySet<Kind>; things: ReadonlySet<string> }

interface Props { project: Project; tree: Branch[]; /** The events of the loop. */ items: Item[]; /** Those that are selected. */ chosen: Item[]; hidden: Hidden; onChange: (next: Hidden) => void }

const Tick = ({ on, some = false, ...rest }: { on: boolean; some?: boolean; 'aria-label': string; onChange: () => void }) => {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { box.current!.indeterminate = some }, [some])
  return <input ref={box} type="checkbox" checked={on} {...rest} />
}
const still = (e: MouseEvent) => e.preventDefault() // the space bar keeps playing the loop
/** All of a list, none of it, or what is not shown now. */
const Quick = ({ what, all, none, others }: { what: string; all: () => void; none: () => void; others: () => void }) => (
  <span className="quick" role="group" aria-label={`Quick choices for ${what}`}>
    <button aria-label={`Show all ${what}`} onMouseDown={still} onClick={all}>All</button><button aria-label={`Hide all ${what}`} onMouseDown={still} onClick={none}>None</button>
    <button aria-label={`Show the other ${what}`} title="Show what is hidden, and hide what is shown" onMouseDown={still} onClick={others}>Others</button>
  </span>
)
/** A menu to tick several things in: it stays open until you click elsewhere. */
const List = ({ children, ...menu }: { label: string; text?: string; disabled?: boolean; title?: string; children: ReactNode }) => <Menu icon="chevron" {...menu}><div onClick={(e) => e.stopPropagation()}>{children}</div></Menu>

/** The one place that says what the timeline shows. It is only about the screen: hidden lights are dark in the preview too, but the loop stays as it is. */
export function Filter({ project, tree, items, chosen, hidden, onChange }: Props) {
  const { lights, kinds, things } = hidden, lamps = project.venue.fixtures, off = lamps.filter((f) => lights.has(f.id)).length
  const set = (part: Partial<Hidden>) => onChange({ ...hidden, ...part })
  const flip = (ids: string[]) => { const next = new Set(lights), on = ids.every((id) => !lights.has(id)); for (const id of ids) if (on) next.add(id); else next.delete(id); set({ lights: next }) }
  const onlyLights = (ids: string[]) => set({ lights: new Set(lamps.map((f) => f.id).filter((id) => !ids.includes(id))) })
  const row = (b: Branch, depth: number) => {
    const t = b.target, ids = (t.members ?? [t]).map((f) => f.id), on = ids.filter((id) => !lights.has(id)).length, name = t.members ? t.name : fixtureLabel(t as Fixture, project.context), dmx = t.members ? '' : `DMX ${dmxRange(t as Fixture)}`
    return [
      <div className="filter-row" key={t.id} style={{ paddingLeft: 8 + depth * 18 }}>
        <label className={t.members ? 'whole' : ''}><Tick aria-label={`Show ${name}${dmx && `, ${dmx}`}`} on={on === ids.length} some={on > 0 && on < ids.length} onChange={() => flip(ids)} />{name}<small>{dmx}</small></label>
        <button className="plain" aria-label={`Show only ${name}${dmx && `, ${dmx}`}`} onClick={() => onlyLights(ids)}>Only</button>
      </div>,
      ...b.inside.flatMap((x): ReactNode[] => row(x, depth + 1)),
    ]
  }

  const uses = new Map<string, Item[]>()
  for (const i of [...items].sort((a, b) => startOf(a.ev) - startOf(b.ev))) if (filterOf(i.kind) !== 'intensity' && i.kind !== 'placed') { const key = itemKey(i), had = uses.get(key); if (had) had.push(i); else uses.set(key, [i]) }
  /** A kind and the list of what the loop has of it are one choice: with nothing ticked the kind is off, and ticking something brings it back. */
  const kind = (k: (typeof KINDS)[number]) => {
    const away = kinds.has(k), title = TITLES[k], what = k === 'cues' ? 'attribute cues' : k === 'movements' ? 'movements' : k === 'strobe' ? 'strobes' : k === 'colour' ? 'colours' : 'positions'
    const keys = [...uses].filter(([, of]) => of[0]!.kind === k).map(([key]) => key), shown = away ? [] : keys.filter((key) => !things.has(key))
    const show = (want: string[]) => {
      const next = new Set(things), nextKinds = new Set(kinds)
      for (const key of keys) if (want.includes(key) || !want.length) next.delete(key); else next.add(key)
      if (want.length) nextKinds.delete(k); else nextKinds.add(k)
      set({ things: next, kinds: nextKinds })
    }
    return (
      <span className={`kind-box ${!away && shown.length < keys.length ? 'some' : ''}`} key={k}>
        <button className={`kind ${k}`} aria-label={title} aria-pressed={!away} title={`${away ? 'Show' : 'Hide'} ${title.toLowerCase()} in the timeline. Option-click: only this`} onMouseDown={still}
          onClick={(e) => { const next = new Set<Kind>(e.altKey ? KINDS.filter((x) => x !== k) : kinds); if (!e.altKey && !next.delete(k)) next.add(k); set({ kinds: next }) }}><KindMark kind={k} />{title}{!away && shown.length < keys.length && <small>{shown.length} of {keys.length}</small>}</button>
        {k !== 'intensity' && <List label={`Choose ${what}`} title={keys.length ? `Choose ${what}` : `This loop has no ${what}`} disabled={!keys.length}>
          <div className="filter-head"><b>{title} in this loop</b><Quick what={what} all={() => show(keys)} none={() => show([])} others={() => show(keys.filter((key) => !shown.includes(key)))} /></div>
          {keys.map((key) => {
            const of = uses.get(key)!, i = of[0]!, name = label(project, i), id = codeOf(project, i), style: CSSProperties | undefined = k === 'colour' ? { background: fade(i.ev) } : k === 'strobe' ? undefined : tone(project, k, toneKey(i))
            return <div className="filter-row" key={key}>
              <label><Tick aria-label={`Show ${name}`} on={shown.includes(key)} onChange={() => show(shown.includes(key) ? shown.filter((x) => x !== key) : [...shown, key])} /><KindMark kind={k} {...(style ? { style } : {})} />{id && <code>{id}</code>}<span>{name}</span><small>{of.length}×</small></label>
              <button className="plain" aria-label={`Show only ${name}`} onClick={() => show([key])}>Only</button>
            </div>
          })}
        </List>}
      </span>
    )
  }
  /** Everything like what is selected: the same cues, movements and so on, wherever they are used. */
  const onlyChosen = () => {
    const of = new Set(chosen.map((i) => filterOf(i.kind))), keep = new Set(chosen.map(itemKey))
    set({ kinds: new Set(KINDS.filter((k) => !of.has(k))), things: new Set([...uses.keys()].filter((key) => !keep.has(key))) })
  }
  const some = off > 0 || kinds.size > 0 || [...uses.keys()].some((key) => things.has(key))
  return (
    <div className="filter" role="toolbar" aria-label="What the timeline shows">
      <span className="muted">Show</span>
      {KINDS.map(kind)}
      {lamps.length > 0 && <div className={`filter-lights ${off ? 'some' : ''}`}><List label="Lights to show" text={off ? `Lights: ${lamps.length - off} of ${lamps.length}` : 'Lights: all'}>
        <div className="filter-head"><b>Lights</b><Quick what="lights" all={() => set({ lights: new Set() })} none={() => onlyLights([])} others={() => onlyLights(lamps.map((f) => f.id).filter((id) => lights.has(id)))} /></div>
        {tree.map((b) => row(b, 0))}
        <small>Hidden lights are dark in the preview, also of static looks and cues. The loop itself does not change.</small>
      </List></div>}
      {chosen.length > 0 && <button className="plain link" title="Hide everything that is not like the selected events" onMouseDown={still} onClick={onlyChosen}>Only what is selected</button>}
      {some && <button className="plain link" title="What is hidden is still in the loop" onMouseDown={still} onClick={() => onChange({ lights: new Set(), kinds: new Set(), things: new Set() })}>Show everything</button>}
    </div>
  )
}
