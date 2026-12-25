import { useEffect, useState } from 'react'
import { api, type Glance, type ProjectSummary, type SoundSwitchStatus } from '../api'
import { Dialog } from '../dialog'
import { Logo } from '../shell'
import { EXAMPLE, TRASH } from '../system'
import { ago, Icon } from '../ui'

function Card({ p, open, removed }: { p: ProjectSummary; open: () => void; removed: (text: string) => void }) {
  const [asking, setAsking] = useState(false), [live, setLive] = useState<SoundSwitchStatus | null>(), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const ask = () => { setAsking(true); setError(''); setLive(undefined); api.soundSwitch(p.id).then(setLive, () => setLive(null)) }
  const remove = async (keep: boolean) => {
    setBusy(true); setError('')
    try { await api.remove(p.id, keep); removed(keep ? `${p.name} is off the list. Open its folder again to bring it back.` : `${p.name} was moved to the ${TRASH}. Your SoundSwitch project was not changed.`) }
    catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const changes = `${p.changeSets} saved change${p.changeSets === 1 ? '' : 's'}`
  return (
    <section className="card project">
      <button className="plain open" disabled={!!p.problem} onClick={open}><h2>{p.name}</h2>{p.problem ? <p className="warn">This app cannot open it: {p.problem}</p> : <><span className="stats"><span><b>{p.autoloops}</b> autoloops</span><span><b>{p.staticLooks}</b> static looks</span></span>
        <p className="muted">{p.changeSets ? `${changes}, last ${ago(p.changedAt)}` : `Opened ${ago(p.importedAt)}, no changes yet`}</p></>}<small title={p.soundSwitch ?? p.path}><bdi>{p.soundSwitch ?? p.path}</bdi></small><Icon name="chevron" /></button>
      <button className="plain remove" aria-label={`Remove ${p.name}`} onClick={ask}>Remove</button>
      {asking && <Dialog title={`Remove ${p.name}?`} danger busy={busy} onCancel={() => setAsking(false)} actions={<><button disabled={busy} onClick={() => void remove(true)}>Only take off this list</button><button className="danger" disabled={busy || live === undefined} onClick={() => void remove(false)}>Move to {TRASH}</button></>}>
        <p>The readable version, its AI Context, history and backups go to the {TRASH}. Your SoundSwitch project stays as it is.</p>
        {live?.unsaved && <p className="warn">It has changes you have not exported to SoundSwitch.</p>}
        <small>{p.path}</small>{error && <p className="banner error" role="alert">{error}</p>}
      </Dialog>}
    </section>
  )
}

const contents = (g: Glance) => g.problem ? `This app cannot read it: ${g.problem}` : `${g.venues ? `${g.venues.length} venues, ` : ''}${g.autoloops} autoloops, ${g.staticLooks} static looks, ${g.fixtures!.reduce((n, f) => n + f.count, 0)} fixtures`

/** The one question before opening: the original, or a copy of it. */
function HowToOpen({ g, cancel, original, copy, choose, status, error }: { g: Glance; status: string; error: string; cancel: () => void; original: () => void; copy: (folder: string, name: string) => void; choose: (prompt: string) => Promise<string | undefined> }) {
  const busy = !!status, [folder, setFolder] = useState(g.parent), [name, setName] = useState(g.copyName)
  return (
    <Dialog title={`How do you want to work on ${g.name}?`} wide busy={busy} onCancel={cancel}>
      <p>{contents(g)}</p>{!!g.fixtures?.length && <p className="muted">{g.fixtures.map((f) => (f.count > 1 ? `${f.count} x ${f.name}` : f.name)).join(', ')}</p>}<small>{g.path}</small>
      {!g.problem && <div className="choices">
        <section><h3>This project</h3><p>{g.openAs || g.hasWork ? 'Continue where you left off, with your AI Context and history.' : 'Exporting writes straight into it, after making a backup. Until then your SoundSwitch files stay as they are.'}</p>{!g.openAs && !g.hasWork && <p className="muted">Adds a folder called ss-designer inside the project for this app's own files.</p>}
          <button className="primary" disabled={busy} onClick={original}>{g.openAs || g.hasWork ? 'Continue with this project' : 'Work on this project'}</button></section>
        <section><h3>A working copy</h3><p>Copies the whole project folder and works there. Exporting writes into the copy; the original is never changed.</p>{(g.openAs || g.hasWork) && <p className="muted">It copies what is in SoundSwitch now, without your unsaved work, AI Context and history from this app.</p>}
          <label className="field"><span>Name of the copy</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <div className="field"><span>Kept in</span><div className="row between"><small>{folder}</small><button disabled={busy} onClick={() => void choose('Choose where to keep the copy').then((at) => { if (at) setFolder(at) })}>Change</button></div></div>
          <button disabled={busy || !name.trim()} onClick={() => copy(folder, name)}>Create working copy</button></section>
      </div>}
      {status && <p className="muted" role="status">{status}</p>}{error && <p className="banner error" role="alert">{error}</p>}
    </Dialog>
  )
}

export function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[]>()
  const [status, setStatus] = useState(''), [done, setDone] = useState(''), [error, setError] = useState('')
  useEffect(() => { api.list().then(setProjects, (e) => setError(e.message)) }, [])
  const [found, setFound] = useState<Glance[]>([]), [path, setPath] = useState(''), [picked, setPicked] = useState<Glance>()
  useEffect(() => { api.found().then(setFound, () => {}) }, [])
  const busy = !!status
  const work = async <T,>(text: string, f: () => Promise<T>): Promise<T | undefined> => {
    setError(''); setDone(''); setStatus(text)
    try { return await f() } catch (e) { setError((e as Error).message); return undefined } finally { setStatus('') }
  }
  const choosing = async (prompt: string) => (await work('Choose a folder in the window that opens.', () => api.choose(prompt)))?.path
  const look = (at: string) => work('Reading the project...', () => api.glance(at)).then((g) => { if (g) setPicked(g) })
  const pick = async () => { const at = await choosing('Choose a SoundSwitch project (.ssproj)'); if (at) await look(at) }
  const enter = (made: { id: string } | undefined) => { if (made) onOpen(made.id) }
  const chooser = picked && <HowToOpen key={picked.path} g={picked} status={status} error={error} cancel={() => { setPicked(undefined); setError('') }} choose={choosing}
    original={() => void work('Opening the project...', () => api.open(picked.path)).then(enter)} copy={(folder, name) => void work('Making the copy...', () => api.copy(picked.path, folder, name)).then(enter)} />
  const opener = (
    <section className="card opener" aria-label="Open a SoundSwitch project"><h2>Open a SoundSwitch project</h2>
      {found.length > 0 && <><p className="muted">These are the projects in your SoundSwitch folder, {found[0]!.parent}. Pick one; you then choose between a working copy and the project itself.</p>
        <ul className="found">{found.map((g) => <li key={g.path}><button className="plain" disabled={busy} onClick={() => { setError(''); setDone(''); setPicked(g) }}><Icon name="folder" /><span><b>{g.name}</b><small>{contents(g)}. Last saved {ago(g.changedAt)}</small></span>{g.openAs ? <em className="tag">In your projects</em> : g.hasWork && <em className="tag">Opened before</em>}</button></li>)}</ul></>}
      {!found.length && <p className="muted">Choose its folder, which ends in .ssproj. You then choose between a working copy and the project itself.</p>}
      <div className="row wrap"><button className={found.length ? '' : 'primary'} disabled={busy} onClick={() => void pick()}><Icon name="folder" />{found.length ? 'Choose another folder' : 'Choose a folder'}</button></div>
      <details><summary>Type the path instead</summary>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void look(path) }}><input aria-label="Project folder path" placeholder={EXAMPLE} value={path} onChange={(e) => setPath(e.target.value)} /><button disabled={busy || !path.trim()}>Open path</button></form></details>
    </section>
  )
  return (
    <main className="home" data-tab="autoloops">
      <header className="hero"><div className="beams" aria-hidden>{[0, 1, 2, 3, 4, 5].map((n) => <i key={n} />)}</div><Logo /><h1>SS Designer</h1><p className="muted">Saved on this computer. Close this window whenever you like; everything you saved is here when you come back.</p></header>
      {chooser}
      {!picked && status && <p className="banner" role="status">{status}</p>}
      {done && <p className="banner ok" role="status">{done}</p>}
      {!picked && error && <p className="banner error" role="alert">{error}</p>}
      {!!projects?.length && <><h2>Your projects</h2>
      <div className="cards">{projects.map((p) => <Card key={p.id} p={p} open={() => onOpen(p.id)} removed={(text) => { setDone(text); void api.list().then(setProjects, (e) => setError(e.message)); void api.found().then(setFound, () => {}) }} />)}</div></>}
      {projects && opener}
    </main>
  )
}
