import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api, type ApiError, type Issue, type Loaded, type ProjectSummary, type Choice } from './api'
import { Autoloops } from './screens/Autoloops'
import { ChangesScreen, Export } from './screens/History'
import { Cues } from './screens/Cues'
import { Home } from './screens/Home'
import { Live } from './screens/Live'
import { Looks } from './screens/Looks'
import { Overview } from './screens/Overview'
import { Memories } from './ai-context'
import { Palette } from './palette'
import { ask, Dialog, Questions } from './dialog'
import { mark, pulse, settle, travel } from './motion'
import { Import } from './screens/Import'
import { hashFor, Header, Jump, Sidebar, TABS, Waiting, type Tab } from './shell'
import { inVenue, venueOf } from '../../../packages/model/src/rig.ts'
import { Icon, Issues, mayLose, unsaved, type Save } from './ui'
import './style.css'

/** The address holds project, screen and open item, so a reload or bookmark returns to the same place. */
const readHash = () => { const [id = '', tab = '', item] = location.hash.slice(1).split('/').map(decodeURIComponent); return { id, tab: TABS.find((t) => t[0] === tab)?.[0] ?? ('autoloops' as Tab), item } }

function Project({ id, tab, item }: { id: string; tab: Tab; item: string | undefined }) {
  const [loaded, setLoaded] = useState<Loaded>(), [info, setInfo] = useState<ProjectSummary>()
  const [message, setMessage] = useState<{ text: string; error: boolean; issues: Issue[]; undo?: string }>()
  const [stale, setStale] = useState(false), [working, setWorking] = useState(0), [finding, setFinding] = useState(false), [narrow, setNarrow] = useState(() => !!localStorage.getItem('ssd-narrow'))
  const busy = useRef<{ what: unknown; done: Promise<void> }>(undefined), revision = useRef(''), latest = useRef<Loaded>(undefined), [locked, setLocked] = useState(0), [epoch, setEpoch] = useState(0)
  /** Ignored once the user has moved on to another screen, for example while a new item was still being saved. */
  const setOpen = (next?: string) => { const now = readHash(); if (now.id === id && now.tab === tab) location.hash = hashFor(id, tab, next) }

  // Which venue the screens show. An open look decides it, so a link to one works from anywhere.
  const [venue, setVenue] = useState(() => localStorage.getItem(`ssd-venue-${id}`) ?? ''), opened = tab === 'looks' && item ? loaded?.project.staticLooks.find((l) => l.id === item)?.venue : undefined
  const at = loaded && venueOf(loaded.project.venue, { venue: opened ?? venue }).id, project = useMemo(() => loaded && inVenue(loaded.project, at!), [loaded, at])
  const show = (v: string) => { setVenue(v); localStorage.setItem(`ssd-venue-${id}`, v) }
  useEffect(() => { if (opened) show(opened) }, [opened])
  const pickVenue = async (v: string) => { if (await mayLose()) { unsaved.now = false; show(v); if (opened) setOpen() } }

  const reload = useCallback(async (keep = false) => {
    try { const l = await api.load(id); revision.current = l.revision; latest.current = l; mark(); setLoaded(l); if (!keep) { unsaved.now = false; setEpoch((e) => e + 1) } setStale(false); return l }
    catch (e) { setMessage({ text: (e as Error).message, error: true, issues: (e as ApiError).issues ?? [] }); return undefined }
  }, [id])
  useEffect(() => { void reload(); api.list().then((l) => setInfo(l.find((p) => p.id === id)), () => {}) }, [reload, id])
  // What was moved or added is shown moving, once the new version is on the screen.
  const shown = useRef(false)
  useLayoutEffect(() => { if (!loaded) return; if (shown.current) settle(); else { shown.current = true; pulse('tab') } }, [loaded, epoch])
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) { e.preventDefault(); setFinding(true) } }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])
  // An agent may change the same project through ssd; offer the new version instead of replacing work in progress.
  useEffect(() => {
    const t = setInterval(() => { if (!busy.current && loaded) api.revision(id).then((r) => { if (!busy.current) setStale(r.revision !== revision.current) }, () => {}) }, 3000)
    return () => clearInterval(t)
  }, [id, loaded])
  useEffect(() => { if (message && !message.error && !message.issues.length) { const t = setTimeout(() => setMessage(undefined), 8000); return () => clearTimeout(t) } }, [message])

  /** What is on the screen is replaced by the result, so nothing there can be edited meanwhile: it would be lost, or saved over what just came in. Only with `keep` it stays as it is. */
  const run = async (what: unknown, work: () => Promise<Issue[]>, done: (l: Loaded | undefined) => { text: string; undo?: string }, keep = false): Promise<Loaded | undefined> => {
    // A second press of the same button is ignored; anything else waits for its turn.
    while (busy.current) { if (busy.current.what === what) return undefined; await busy.current.done }
    // The box stays where it is while the work runs, so a second click lands on it and not on the screen behind. Only its Undo goes, as that belongs to the change before this one.
    setMessage((m) => m && { ...m, undo: undefined })
    let finish = () => {}
    setWorking((n) => n + 1)
    if (!keep) setLocked((n) => n + 1)
    busy.current = { what, done: new Promise((r) => { finish = r }) }
    try { const issues = await work(), l = await reload(keep); setMessage({ ...done(l), error: false, issues }); return l }
    catch (e) {
      if ((e as ApiError).status === 409) setStale(true)
      setMessage({ text: (e as Error).message, error: true, issues: (e as ApiError).issues ?? [] })
      return undefined
    } finally { busy.current = undefined; finish(); setWorking((n) => n - 1); if (!keep) setLocked((n) => n - 1) }
  }
  const save: Save = (asked, { keep = false, quiet = false } = {}) => run(typeof asked === 'function' ? asked : JSON.stringify(asked), async () => {
    const changes = typeof asked === 'function' ? asked(latest.current!.project) : asked
    const blank = !!changes.staticLooks?.length && changes.staticLooks.every((l) => !l.fixtures.length)
    const ids = new Set([...(changes.autoloops ?? []), ...(changes.staticLooks ?? [])].map((x) => x.id)), lists = changes.positions ?? changes.attributeCues
    return (await api.change(id, revision.current, changes)).issues.filter((i) => !quiet && !blank && [...ids].some((x) => i.file.endsWith(`/${x}.json`)) || (!quiet && !!lists && i.file === 'venue.json' && !lists.some((x) => !x.id)))
  }, (l) => { const s = l?.changeSets[0]; if (s && s.id === loaded?.changeSets[0]?.id) return { text: 'Nothing to change.' }; return s && !keep ? { text: `Saved. ${s.request}`, undo: l.revision } : { text: 'Saved.' } }, keep)
  const undo = async () => { if (await mayLose()) void run('undo', async () => { await api.undo(id, revision.current); return [] }, () => ({ text: 'Undone.' })) }

  // Changes made in SoundSwitch are offered as soon as they are saved there, and again on opening an item, so nobody edits an old version.
  // Never over unsaved edits: then only the bar at the top tells, and the offer comes once they are saved.
  const [importing, setImporting] = useState(false), [pending, setPending] = useState<string>(), seen = useRef<string>(undefined), reminded = useRef<string>(undefined), ready = !!loaded
  useEffect(() => {
    if (!ready) return
    let here = true, last: string | undefined, asking = false
    const opened = item && `${tab}/${item}`
    const look = async () => {
      if (document.visibilityState !== 'visible' || busy.current || asking) return
      asking = true
      try {
        const { mark } = await api.incomingMark(id)
        // SoundSwitch writes many files one after another: only a version that stayed the same for a moment is complete.
        if (mark && mark !== last) { last = mark; setTimeout(() => void look(), 700); return }
        last = mark ?? undefined
        if (!here || busy.current) return
        setPending(last)
        if (last && !unsaved.now && (last !== seen.current || (opened && opened !== reminded.current))) setImporting(true)
        if (!unsaved.now) reminded.current = opened
      } catch { /* the next look tells */ } finally { asking = false }
    }
    void look()
    const t = setInterval(() => void look(), 3000), now = () => void look()
    addEventListener('focus', now); document.addEventListener('visibilitychange', now)
    return () => { here = false; clearInterval(t); removeEventListener('focus', now); document.removeEventListener('visibilitychange', now) }
  }, [id, ready, tab, item, loaded?.revision])
  const bringIn = () => { if (unsaved.now) setMessage({ text: 'Save your changes on this screen first, then import. Both are kept.', error: false, issues: [] }); else setImporting(true) }
  const startImport = (choices: Record<string, Choice>) => {
    setImporting(false)
    seen.current = pending // after an Undo the bar offers it again, not a box
    void run('import', async () => (await api.importFrom(id, revision.current, choices)).notes.map((message) => ({ level: 'warning', file: '', path: '', message })), (l) => ({ text: 'Imported the changes made in SoundSwitch.', ...(l ? { undo: l.revision } : {}) }))
  }
  const [skillsBusy, setSkillsBusy] = useState(false), [later, setLater] = useState(false), skills = loaded?.skills
  const outdated = !!skills?.outdated && !later
  const edited = !!skills?.edited.length && <><p>These files were edited in this project and will be replaced:</p><ul>{skills.edited.map((f) => <li key={f}><code>{f}</code></li>)}</ul><p className="muted">Your CLAUDE.md and anything you added stay.</p></>
  const updateSkills = async () => {
    if (edited && !outdated && !await ask({ title: 'Replace edited skills and rules?', body: edited, ok: 'Replace them', danger: true })) return
    setLater(true)
    setSkillsBusy(true)
    try { const next = await api.updateSkills(id); setLoaded((l) => l && { ...l, skills: next }); setMessage({ text: 'AI skills and rules updated. Start a new Claude session to use them.', error: false, issues: [] }) }
    catch (e) { setMessage({ text: (e as Error).message, error: true, issues: [] }) } finally { setSkillsBusy(false) }
  }
  const shrink = (v: boolean) => { setNarrow(v); localStorage.setItem('ssd-narrow', v ? '1' : '') }
  return (
    <div className={`app ${narrow ? 'narrow-nav' : ''}`} data-tab={tab}>
      <Header venue={project} setVenue={(v) => void pickVenue(v)} pending={pending} id={id} name={info?.name ?? id} path={info?.path} loaded={loaded} working={working > 0 || !loaded && !message} find={() => setFinding(true)} skillsBusy={skillsBusy} updateSkills={() => void updateSkills()} />
      <Sidebar project={project} id={id} tab={tab} loaded={loaded} narrow={narrow} setNarrow={shrink} />
      {finding && loaded && <Jump id={id} loaded={loaded} close={() => setFinding(false)} />}
      <div className="content">
        {stale && <p className="banner" role="status">This project was changed outside this window. <button onClick={async () => { if (await mayLose()) void reload() }}>Load the new version</button></p>}
        {pending && !importing && tab !== 'export' && <p className="banner" role="status">This project was changed in SoundSwitch. Import that first, so you work on the latest version. <button onClick={bringIn}>Import the changes</button></p>}
        {outdated && <Dialog title="Update the AI skills and rules?" cancel="Later" onCancel={() => setLater(true)} actions={<button className="primary" disabled={skillsBusy} onClick={() => void updateSkills()}>Update now</button>}><p>The ones in this project are out of date. Update them so Claude works with the latest version and only needs this folder.</p>{edited}</Dialog>}
        {importing && !outdated && <Import id={id} start={startImport} close={(mark) => { seen.current = mark ?? pending; setImporting(false) }} />}
        {!loaded || !project ? !message && <Waiting /> : <div className="screen" key={`${epoch} ${at}`} inert={locked > 0}><Memories value={{ project: loaded.project, save }}><Palette value={{ colours: loaded.project.context.palette, change: (edit) => void save((now) => ({ context: { ...now.context, palette: edit(now.context.palette) } }), { keep: true }) }}>
          {tab === 'venue' && <Overview id={id} project={project} whole={loaded.project} save={save} loaded={loaded} />}
          {tab === 'live' && <Live project={project} whole={loaded.project} save={save} item={item} />}
          {tab === 'autoloops' && <Autoloops buttons={loaded.buttons.colours} whole={loaded.project} project={project} save={save} open={item} setOpen={setOpen} />}
          {tab === 'looks' && <Looks buttons={loaded.buttons.colours} modes={loaded.buttons.modes} whole={loaded.project} project={project} save={save} open={item} setOpen={setOpen} />}
          {tab === 'positions' && <Cues key="positions" tab="positions" whole={loaded.project} project={project} save={save} open={item} setOpen={setOpen} />}
          {tab === 'cues' && <Cues key="cues" tab="attributeCues" whole={loaded.project} project={project} save={save} open={item} setOpen={setOpen} />}
          {tab === 'changes' && <ChangesScreen id={id} loaded={loaded} undo={() => void undo()} />}
          {tab === 'export' && <Export id={id} loaded={loaded} save={save} bringIn={() => setImporting(true)} reload={async () => { await reload(true); setInfo((await api.list()).find((p) => p.id === id)) }} />}
        </Palette></Memories></div>}
        {/* Inside the content column, so a message never lands over the navigation. */}
        {message && <div className={`toast ${message.error ? 'error' : message.issues.length ? '' : 'quiet'}`} role={message.error ? 'alert' : 'status'}><div className="row between"><span className="toast-text"><Icon name={message.error || message.issues.length ? 'warn' : 'check'} /><span>{message.text}</span></span><span className="row">{message.undo !== undefined && message.undo === loaded?.revision && <button onClick={() => void undo()}>Undo</button>}<button className="icon-button" aria-label="Dismiss" onClick={() => setMessage(undefined)}><Icon name="close" /></button></span></div><Issues issues={message.issues} />{!message.error && !message.issues.length && <i className="toast-time" key={message.text + (message.undo ?? '')} aria-hidden />}</div>}
      </div>
    </div>
  )
}

function App() {
  const [at, setAt] = useState(readHash), now = useRef(at)
  useEffect(() => {
    let here = location.href
    const f = () => {
      if (location.href === here) return
      if (unsaved.now) {
        const to = location.href
        history.pushState(null, '', here)
        void ask({ title: 'Leave without saving?', body: <p>Your changes on this screen are not saved yet and will be lost.</p>, ok: 'Leave without saving', danger: true }).then((yes) => { if (yes) { unsaved.now = false; location.href = to } })
        return
      }
      here = location.href
      const next = readHash(), old = now.current
      now.current = next
      const editors = next.tab === 'autoloops' || next.tab === 'looks' || next.tab === 'cues', same = next.id === old.id && next.tab === old.tab
      // Positions open beside their list, so only the panel moves.
      if (same && !editors) { pulse('panel'); setAt(next) }
      else travel(same || !next.id || !old.id ? ((same ? next.item : next.id) ? 'in' : 'out') : 'tab', same ? next.item ?? old.item : undefined, () => setAt(next))
    }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return <>{at.id ? <Project key={at.id} {...at} /> : <Home onOpen={(id) => { location.hash = hashFor(id, 'autoloops') }} />}<Questions /></>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
