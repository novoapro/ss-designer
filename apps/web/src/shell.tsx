import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { api, type Loaded, type SoundSwitchStatus } from './api'
import { venueOf } from '../../../packages/model/src/rig.ts'
import { claudeIn, JUMP_KEY, SHELL } from './system'
import { Icon, Thumb, type IconName } from './ui'

export const TABS = [['live', 'Live show', 'live'], ['venue', 'Venue', 'overview'], ['positions', 'Positions', 'positions'], ['cues', 'Attribute cues', 'cues'], ['autoloops', 'Autoloops', 'loops'], ['looks', 'Static looks', 'looks'], ['changes', 'Changes', 'changes'], ['export', 'Export to SoundSwitch', 'export']] as const
export type Tab = (typeof TABS)[number][0]
const GROUPS: [string, Tab[]][] = [['Show', ['live', 'autoloops', 'looks']], ['Rig', ['venue', 'positions', 'cues']], ['Project', ['changes', 'export']]]
export const hashFor = (id: string, tab?: Tab, item?: string) => '#' + [id, tab, item].filter((x): x is string => !!x).map(encodeURIComponent).join('/')

/** Made from assets/logo.png, like the icon in the browser tab. */
export const Logo = () => <img className="logo" src="/logo.webp" width={1710} height={1070} alt="" />

/** Where this project stands against SoundSwitch, always in sight; opens the Export page. */
function Sync({ id, loaded, pending }: { id: string; loaded: Loaded | undefined; pending: string | undefined }) {
  const [live, setLive] = useState<SoundSwitchStatus | null>(), first = useRef(true)
  useEffect(() => {
    if (!loaded) return
    let here = true
    const look = () => { api.soundSwitch(id).then((s) => { if (here) setLive(s) }, () => {}) }
    // It costs the server as much as reading the project, so a row of quick changes asks once, when you pause.
    const soon = setTimeout(look, first.current ? 300 : 1500)
    first.current = false
    addEventListener('focus', look)
    return () => { here = false; clearTimeout(soon); removeEventListener('focus', look) }
  }, [id, loaded, pending])
  if (!live) return null
  const [state, text, title] = live.changed ? ['clash', 'Edited in SoundSwitch', 'SoundSwitch has edits that are not here yet'] : live.unsaved || live.repair ? ['ahead', 'Ready to export', 'SoundSwitch does not have your latest work yet'] : ['same', 'In sync', 'SoundSwitch has everything you made here']
  return <a className={`sync ${state}`} href={hashFor(id, 'export')} title={title}><i aria-hidden /><span key={text}>{text}</span></a>
}

/** A button with a small panel under it. Stays open while a dialog it started is being answered. */
function Popover({ label, dot, children }: { label: ReactNode; dot?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest('dialog')) setOpen(false) }
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', away); addEventListener('keydown', key)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', key) }
  }, [open])
  return <div className="popover" ref={box}><button className="claude" aria-expanded={open} onClick={() => setOpen(!open)}>{label}{dot && <i className="dot-new" />}</button>{open && <section className="popover-panel">{children}</section>}</div>
}

export function Header({ venue, setVenue, id, name, path, loaded, pending, working, find, skillsBusy, updateSkills }: { /** The project as the chosen venue shows it. */ venue: Loaded['project'] | undefined; setVenue: (id: string) => void; id: string; name: string; path: string | undefined; loaded: Loaded | undefined; pending: string | undefined; working: boolean; find: () => void; skillsBusy: boolean; updateSkills: () => void }) {
  const [copied, setCopied] = useState(false), command = path && claudeIn(path), skills = loaded?.skills
  return (
    <header className={`topbar ${working ? 'working' : ''}`}>
      <a className="brand" href="#" aria-label="All projects" title="All projects"><Logo /></a>
      <span className="slash" aria-hidden />
      <div className="project-name"><h2>{name}</h2>{venue && !venue.venue.venues && <small>{venue.venue.name} · {venue.venue.fixtures.length} fixtures</small>}</div>
      {venue?.venue.venues && <select className="venue-pick" aria-label="Venue shown" title="Each venue has its own lights and static looks. Autoloops, positions and cues are shared." value={venue.venue.id} onChange={(e) => setVenue(e.target.value)}>{venue.venue.venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>}
      <button className="jump" disabled={!loaded} onClick={find}><Icon name="search" /><span>Search or jump to</span><kbd>{JUMP_KEY}</kbd></button>
      <div className="topbar-end">
        <Sync id={id} loaded={loaded} pending={pending} />
        {command && <Popover label={<><Icon name="spark" /><span>Work with Claude</span></>} dot={!!skills?.outdated}>
          <h3>Ask for it in your own words</h3>
          <p>Paste this in {SHELL} to open this project in Claude Code, then say what you want, such as "four slow gold loops for the first dance".</p>
          <code>{command}</code>
          <button className="primary" onClick={() => navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) })}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy command'}</button>
          {skills && <div className="kit"><small><b>AI skills and rules: {skills.outdated ? 'update available' : 'up to date'}</b><br />{skills.installed ? `Version ${skills.installed.version}, ${new Date(skills.installed.updated).toLocaleDateString()}` : 'No version of its own yet'}{skills.edited.length > 0 && <><br />Edited in this project</>}</small><button disabled={skillsBusy} onClick={updateSkills}>{skills.outdated ? 'Update' : 'Refresh'} AI skills and rules</button></div>}
        </Popover>}
      </div>
    </header>
  )
}

export function Sidebar({ project: p, id, tab, loaded, narrow, setNarrow }: { project: Loaded['project'] | undefined; id: string; tab: Tab; loaded: Loaded | undefined; narrow: boolean; setNarrow: (v: boolean) => void }) {
  const nav = useRef<HTMLElement>(null), light = useRef<HTMLElement>(null)
  // The marker slides to the chosen screen; the first time it is simply there.
  useLayoutEffect(() => {
    const place = () => {
      const on = nav.current?.querySelector<HTMLElement>('[aria-current]'), l = light.current
      if (on && l) { l.style.height = `${on.offsetHeight}px`; l.style.translate = `0 ${on.offsetTop}px` }
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(nav.current!)
    return () => ro.disconnect()
  }, [tab])
  const counts: Partial<Record<Tab, number>> = p && loaded ? { venue: p.venue.fixtures.length, positions: p.venue.positions.length, cues: p.venue.attributeCues.length, autoloops: p.autoloops.length, looks: p.staticLooks.length, changes: loaded.changeSets.length } : {}
  return (
    <nav ref={nav} aria-label="Screens">
      <i className="nav-light" ref={light} aria-hidden />
      {GROUPS.map(([title, tabs]) => <div className="nav-group" key={title}><small aria-hidden>{title}</small>{tabs.map((k) => {
        const [, text, icon] = TABS.find((t) => t[0] === k)!
        return <a key={k} data-tab={k} href={hashFor(id, k)} title={text} aria-current={tab === k ? 'page' : undefined}><Icon name={icon} /><span>{text}</span>{counts[k] !== undefined && <em aria-hidden>{counts[k]}</em>}</a>
      })}</div>)}
      {/* Kept with the app, so nothing is loaded from elsewhere until it is clicked. In the narrow menu only the cup shows. */}
      <a className="coffee" href="https://buymeacoffee.com/novoa.pro" target="_blank" rel="noreferrer" title="Buy me a coffee"><img src="/coffee.svg" alt="Buy me a coffee" /></a>
      <button className="plain narrow-toggle" aria-label={narrow ? 'Widen the navigation' : 'Shrink the navigation'} title={narrow ? 'Widen' : 'Shrink'} onClick={() => setNarrow(!narrow)}><Icon name="chevron" /></button>
    </nav>
  )
}

interface Hit { key: string; name: string; kind: string; tab: Tab; item?: string; icon: IconName; picture?: ReactNode }
/** Everything in the project by name, one key press away. */
export function Jump({ id, loaded, close }: { id: string; loaded: Loaded; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null), before = useRef(document.activeElement)
  const [query, setQuery] = useState(''), [at, setAt] = useState(0)
  useEffect(() => {
    const from = before.current
    if (!box.current!.open) box.current!.showModal()
    return () => { if (from instanceof HTMLElement && from.isConnected) from.focus() }
  }, [])
  const all = useMemo<Hit[]>(() => {
    const { autoloops, staticLooks, venue } = loaded.project
    return [
      ...TABS.map(([k, name, icon]) => ({ key: k, name, kind: 'Screen', tab: k, icon })),
      ...autoloops.map((l) => ({ key: l.id, name: l.name, kind: `Autoloop, ${l.lengthBeats / 4} bars`, tab: 'autoloops' as const, item: l.id, icon: 'loops' as const, picture: <Thumb loop={l} /> })),
      ...staticLooks.map((l) => ({ key: l.id, name: l.name, kind: l.venue ? `Static look in ${venueOf(venue, l).name}` : 'Static look', tab: 'looks' as const, item: l.id, icon: 'looks' as const })),
      ...venue.positions.map((p) => ({ key: p.id, name: p.name, kind: 'Position', tab: 'positions' as const, item: p.id, icon: 'positions' as const })),
      ...venue.attributeCues.map((c) => ({ key: c.id, name: c.name, kind: 'Attribute cue', tab: 'cues' as const, item: c.id, icon: 'cues' as const })),
    ]
  }, [loaded])
  const q = query.trim().toLowerCase()
  const hits = (q ? all.filter((h) => h.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q))) : all).slice(0, 40)
  const go = (h: Hit | undefined) => { if (h) { close(); location.hash = hashFor(id, h.tab, h.item) } }
  const key = (e: KeyboardEvent) => {
    e.stopPropagation()
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step && hits.length) { e.preventDefault(); const n = (at + step + hits.length) % hits.length; setAt(n); list.current?.children[n]?.scrollIntoView({ block: 'nearest' }) }
    else if (e.key === 'Enter') { e.preventDefault(); go(hits[at]) }
    else if (e.key === 'Escape' || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); close() }
  }
  return (
    <dialog className="jump-box" ref={box} aria-label="Search or jump to" onKeyDown={key} onCancel={(e) => { e.preventDefault(); close() }} onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <label className="jump-field"><Icon name="search" /><input autoFocus role="combobox" aria-expanded aria-controls="jump-list" aria-activedescendant={hits[at] && `jump-${at}`} aria-label="Name of a loop, look, position, cue or screen" placeholder="Loop, look, position, cue or screen" value={query} onChange={(e) => { setQuery(e.target.value); setAt(0) }} /><kbd>esc</kbd></label>
      <ul id="jump-list" role="listbox" aria-label="Results" ref={list}>{hits.map((h, i) => (
        <li key={`${h.tab}/${h.key}`} id={`jump-${i}`} role="option" aria-selected={i === at} data-tab={h.tab} onPointerMove={() => { if (i !== at) setAt(i) }} onClick={() => go(h)}><Icon name={h.icon} /><span>{h.name}</span>{h.picture}<small>{h.kind}</small></li>
      ))}</ul>
      {!hits.length && <p className="hint">Nothing here is called "{query}".</p>}
    </dialog>
  )
}

/** Stands where the screen will be while a project is read. */
export const Waiting = () => (
  <main className="view waiting"><header className="toolbar"><i /><i /></header><div className="body"><p role="status">Reading the project...</p><div className="pads" aria-hidden>{Array.from({ length: 32 }, (_, i) => <div key={i} className="slot" style={{ animationDelay: `${(i % 4) * 90 + Math.floor(i / 4) * 70}ms` }} />)}</div></div></main>
)
