import { useEffect, useState } from 'react'
import { api, type ApiError, type ChangeSet, type Difference, type ExportPreview, type Issue, type Loaded, type SoundSwitchStatus } from '../api'
import { Dialog } from '../dialog'
import { ago, Issues, Page, type Save } from '../ui'

/** An agent can change a hundred things at once; the first few say what it was about. */
const FEW = 8
function Entry({ id, set, first, undo }: { id: string; set: ChangeSet; first: boolean; undo: () => void }) {
  const [open, setOpen] = useState(first || set.source === 'agent'), [diff, setDiff] = useState<Difference[]>(), [error, setError] = useState(''), [all, setAll] = useState(false)
  useEffect(() => { if (open && !diff) api.diff(id, set.id).then(setDiff, (e) => setError(e.message)) }, [open, diff, id, set.id])
  return (
    <li className={`by-${set.source}`}>
      <article className="card"><header className="row between"><button className="plain" aria-expanded={open} onClick={() => setOpen(!open)}><h2>{set.request}</h2></button>{first && <button onClick={undo}>Undo</button>}</header>
        <p className="muted">{set.source === 'agent' ? 'Agent' : 'You'}, {ago(set.startedAt)}</p>{error && <p className="banner error">{error}</p>}
        {open && <ul>{(all ? diff : diff?.slice(0, FEW))?.map((d) => <li key={d.type + d.id + d.kind}><span className={`tag ${d.kind}`}>{d.kind}</span>{d.type} "{d.name}"{d.details.length > 0 && <small>{d.details.join('; ')}</small>}</li>)}{diff?.length === 0 && <li>Nothing changed</li>}{!all && !!diff && diff.length > FEW && <li><button className="plain link" onClick={() => setAll(true)}>Show {diff.length - FEW} more</button></li>}</ul>}
      </article>
    </li>
  )
}
export function ChangesScreen({ id, loaded, undo }: { id: string; loaded: Loaded; undo: () => void }) {
  return <Page title="Changes" note="Everything saved since import, by you or an agent, newest first. Undo goes back one step at a time.">
    {!loaded.changeSets.length && <section className="empty"><h2>No changes yet</h2><p>Your edits and an agent's will be listed here with what was asked for and what changed.</p></section>}
    <ol className="history">{loaded.changeSets.map((s, i) => <Entry key={s.id} id={id} set={s} first={i === 0} undo={undo} />)}</ol>
  </Page>
}

/** "Autoloop "A": ..." a hundred times says less than one line with the count. */
const summary = (cleaned: ExportPreview['cleaned']) => {
  const of = (kind: string) => cleaned.filter((c) => c.item.startsWith(`${kind} "`)), gone = (l: typeof cleaned) => l.filter((c) => c.removed.some((r) => r.startsWith('empty,'))).length
  const count = (n: number, one: string, rest: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'} ${rest}`] : [])
  const loops = of('Autoloop'), looks = of('Static look'), cues = of('Attribute cue')
  return [...count(loops.length, 'autoloop', 'with unused programming or dead links'), ...count(gone(looks), 'empty static look', 'deleted'), ...count(looks.length - gone(looks), 'static look', 'with values for removed fixtures'), ...count(gone(cues), 'empty attribute cue', 'deleted'),
    ...cleaned.filter((c) => !c.item.includes('"')).map((c) => `${c.item}: ${c.removed.join('; ')}`)]
}

/** Asks for a name and a place, and makes a separate SoundSwitch project there. The one being worked on stays as it is. */
function CopyDialog({ id, revision, live, close, made }: { id: string; revision: string; live: SoundSwitchStatus; close: () => void; made: (text: string) => void }) {
  const [folder, setFolder] = useState(''), [name, setName] = useState(''), [status, setStatus] = useState(''), [error, setError] = useState('')
  useEffect(() => { api.glance(live.path).then((g) => { setFolder(g.parent); setName((now) => now || g.copyName) }, (e) => setError(e.message)) }, [live.path])
  const work = async (text: string, f: () => Promise<void>) => { setError(''); setStatus(text); try { await f() } catch (e) { setError((e as Error).message) } finally { setStatus('') } }
  const choose = () => work('Choose a folder in the window that opens.', async () => { const { path } = await api.choose('Choose where to keep the copy'); if (path) setFolder(path) })
  const create = () => work('Making the copy...', async () => { const r = await api.exportCopy(id, revision, folder, name); made(`Exported a copy to ${r.path}. The project you are working on was not exported.${r.note ? ` ${r.note}` : ''}`) })
  const busy = !!status, ready = !busy && !!folder && !!name.trim()
  return (
    <Dialog title="Export as a copy" busy={busy} onCancel={close} onSubmit={() => { if (ready) void create() }} actions={<button className="primary" disabled={!ready}>Create copy</button>}>
      <p>Makes a separate SoundSwitch project with everything as it is here now, and the tracks, videos and settings of the original. You keep working on this project, and its own SoundSwitch files stay as they are.</p>
      {live.changed && <p className="warn">Changes made in SoundSwitch that you have not imported will not be in the copy.</p>}
      <label className="field"><span>Name of the copy</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="field"><span>Kept in</span><div className="row between"><small>{folder}</small><button type="button" disabled={busy} onClick={() => void choose()}>Change</button></div></div>
      {status && <p className="muted" role="status">{status}</p>}{error && <p className="banner error" role="alert">{error}</p>}
    </Dialog>
  )
}

/** What the user already agreed to is kept, so two questions in a row never ask the first one again. */
type Allow = { running?: boolean }
type Ask = { code: string; message: string; allow: Allow }
export function Export({ id, loaded, save: change, reload, bringIn }: { id: string; loaded: Loaded; save: Save; reload: () => Promise<unknown>; bringIn: () => void }) {
  const [preview, setPreview] = useState<ExportPreview>(), [error, setError] = useState<{ message: string; issues: Issue[] }>()
  const [live, setLive] = useState<SoundSwitchStatus | null>(), [ask, setAsk] = useState<Ask>(), [done, setDone] = useState(''), [busy, setBusy] = useState(false), [copying, setCopying] = useState(false)
  useEffect(() => {
    setPreview(undefined); setError(undefined)
    api.exportPreview(id).then(setPreview, (e: ApiError) => setError({ message: e.message, issues: e.issues ?? [] }))
    api.soundSwitch(id).then(setLive, () => setLive(null))
  }, [id, loaded])
  const act = async (work: () => Promise<string | undefined>, allow: Allow = {}) => {
    if (busy) return
    setBusy(true); setAsk(undefined); setDone(''); setError(undefined)
    try { const text = await work(); if (text) setDone(text) } // the reload already asks for the new status
    catch (e) { const x = e as ApiError; if (x.code === 'changed') bringIn(); else if (x.code) { setAsk({ code: x.code, message: x.message, allow }); api.soundSwitch(id).then(setLive, () => {}) } else setError({ message: x.message, issues: x.issues ?? [] }) }
    finally { setBusy(false) }
  }
  const save = (allow: Allow = {}) => act(async () => { const r = await api.saveTo(id, loaded.revision, allow); await reload(); return `Exported to ${r.path}. The previous version is in ${r.backup}${r.note ? `. ${r.note}` : ''}` }, allow)
  return (
    <Page title="Export to SoundSwitch" note={live ? `Writes into ${live.path}` : ''} actions={live && <><button disabled={busy} onClick={bringIn}>Import from SoundSwitch</button>{preview && <><button disabled={busy} onClick={() => setCopying(true)}>Export as a copy</button><button className="primary" disabled={busy} onClick={() => void save()}>Export</button></>}</>}>
      {!preview && !error && <p className="reading" role="status">Translating and checking...</p>}
      {done && <p className="banner ok" role="status">{done}</p>}
      {error && <><p className="banner error" role="alert">{error.message}</p><Issues issues={error.issues} /></>}
      {copying && live && <CopyDialog id={id} revision={loaded.revision} live={live} close={() => setCopying(false)} made={(text) => { setCopying(false); setError(undefined); setDone(text) }} />}
      {ask?.code === 'running' && <Dialog title="Export while SoundSwitch is open?" onCancel={() => setAsk(undefined)} actions={<><button className="danger" onClick={() => void save({ ...ask.allow, running: true })}>Export anyway</button><button className="primary" onClick={() => void save(ask.allow)}>I quit it, export now</button></>}><p>{ask.message}</p></Dialog>}
      {preview && <div className="split"><section>
        {busy && <p role="status">Working...</p>}
        {live && !done && !ask && !busy && <p className={`banner ${live.changed || live.unsaved || live.repair || preview.cleaned.length ? '' : 'ok'}`}>{live.changed ? 'This project was changed in SoundSwitch since you opened it or last exported. ' : live.repair ? 'The files in SoundSwitch were written by an older version of this app, and SoundSwitch may ignore their movements. Export again to put that right.' : live.unsaved ? 'You have changes that are not in SoundSwitch yet.' : preview.cleaned.length ? 'SoundSwitch has everything you made here. Exporting would clean up the leftovers listed below.' : 'SoundSwitch has everything you made here.'}{live.changed && <button onClick={bringIn}>Import the changes</button>}</p>}
        <p className="muted">Checked: the translated project was read back and matches.</p>
        <Issues issues={loaded.issues} about={{ project: loaded.project, save: change }} />
        {live && <><h2>What exporting does</h2><ol><li>Copies the current SoundSwitch files to <code>ss-designer/backups</code>.</li><li>Writes the loops, looks, positions, cues and banks, without anything that no longer works, and the button colours chosen here. Tracks, videos and settings are not touched.</li><li>Keeps everything you see here, with its history.</li></ol><p className="muted">Quit SoundSwitch before exporting, then open the project again.</p></>}
          {live === null && <p className="banner error">This folder is not inside a SoundSwitch project, so there is nothing to export to.</p>}</section>
        <section className="card"><h2>What is cleaned up</h2>{preview.cleaned.length ? <><p className="muted">Leftovers of fixtures, positions, cues and venues that are not in this project. To keep an empty look, give it a fixture first.</p><ul>{summary(preview.cleaned).map((t) => <li key={t}>{t}</li>)}</ul><details><summary>Show every item</summary><ul className="links">{preview.cleaned.map((c) => <li key={c.item}><b>{c.item}</b>: {c.removed.join('; ')}</li>)}</ul></details></> : <p>Nothing. The project is clean.</p>}</section></div>}
    </Page>
  )
}
