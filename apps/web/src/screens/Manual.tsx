import { useRef, useState } from 'react'
import { api, type AiContext } from '../api'
import { Icon } from '../ui'

type Model = AiContext['models'][string]
const LIMIT = 30, isLink = (v: string) => /^https?:\/\/\S+$/i.test(v)

/** What the manual of a model says, in whichever form the user has it: a link, the DMX map as text, or pictures of it. */
export function Manual({ id, model, change, addFile, busy, setBusy }: { id: string; model: Model; change: (part: Model) => void; addFile: (file: string) => void; busy: boolean; setBusy: (v: boolean) => void }) {
  const picker = useRef<HTMLInputElement>(null), [error, setError] = useState(''), [over, setOver] = useState(false)
  const files = model.dmxMapFiles ?? [], link = model.manual ?? ''
  const add = async (list: File[]) => {
    if (!list.length || busy) return
    setError(''); setBusy(true)
    try {
      for (const f of list) {
        if (f.size > LIMIT * 1024 * 1024) throw new Error(`${f.name} is larger than ${LIMIT} MB. Add only the pages with the DMX map.`)
        addFile((await api.addManual(id, f)).file)
      }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className={`manual ${over ? 'over' : ''}`} role="group" aria-label="Manual and DMX map"
      onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length && !e.clipboardData.getData('text/plain')) { e.preventDefault(); void add(f) } }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); void add([...e.dataTransfer.files]) } }}>
      <label className="field"><span>Link to the user manual</span><input type="url" value={link} placeholder="https://" onChange={(e) => change({ manual: e.target.value.trim() })} onBlur={() => { if (link && !/^[a-z]+:/i.test(link)) change({ manual: `https://${link}` }) }} /></label>
      {isLink(link) && <a href={link} target="_blank" rel="noreferrer">Open the manual</a>}
      <label className="field"><span>DMX map as text</span><textarea rows={4} value={model.dmxMap ?? ''} placeholder={'CH1 Pan 0-255\nCH7 Gobo\n  0-7 open\n  8-15 star'} onChange={(e) => change({ dmxMap: e.target.value })} /></label>
      <div className="field"><span>Pictures or PDF of the DMX map</span>
        {files.length > 0 && <ul className="pages">{files.map((f, i) => <li key={f}><a href={api.manual(id, f)} target="_blank" rel="noreferrer" title={f} aria-label={`Open ${f}`}>{f.endsWith('.pdf') ? <b>PDF</b> : <img src={api.manual(id, f)} alt="" />}</a><button className="icon-button" aria-label={`Remove ${f}`} title="Remove" onClick={() => change({ dmxMapFiles: files.toSpliced(i, 1) })}><Icon name="close" /></button></li>)}</ul>}
        <input ref={picker} type="file" hidden multiple aria-label="Files of the DMX map" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" onChange={(e) => { const f = [...e.target.files!]; e.target.value = ''; void add(f) }} />
        <button disabled={busy} onClick={() => picker.current!.click()}><Icon name="plus" />{busy ? 'Adding...' : 'Add picture or PDF'}</button>
        <small>You can also drop or paste one here. If the manual has several modes, add the one your light is set to.</small></div>
      {error && <p className="banner error" role="alert">{error}</p>}
    </div>
  )
}
