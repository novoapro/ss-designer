import { FormatError } from '@ssd/codec'
import { BlockedError, ConflictError, InvalidError, NotFoundError, type Changes, type Choice, type Workspace } from '@ssd/model'
import express, { type ErrorRequestHandler } from 'express'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chooseFolder, findProjects } from './finder.ts'

export function createApp(ws: Workspace, webDir?: string) {
  const app = express()
  app.disable('x-powered-by')

  // Local only: refuse other host names (DNS rebinding) and cross-site writes (custom header forces a preflight).
  // No other page may show the app in a frame either, where a click could be steered to Export or Remove.
  app.use((req, res, next) => {
    res.set('Content-Security-Policy', "frame-ancestors 'self'")
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return void res.status(403).json({ error: 'This app only answers on localhost.' })
    if (req.method !== 'GET' && req.headers['x-ssd'] !== '1') return void res.status(403).json({ error: 'Missing X-SSD header.' })
    next()
  })

  const id = (req: { params: Record<string, string | string[]> }) => String(req.params.id)
  const body = (raw: unknown) => (raw ?? {}) as { changes?: Changes; revision?: string }

  app.get('/api/projects', (_q, res) => void res.json(ws.list()))
  const text = (v: unknown, what: string) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${what} is required.`); return v }
  const copyTo = (b: { folder?: unknown; name?: unknown } | undefined) => join(text(b?.folder, 'folder'), text(b?.name, 'name').trim().replace(/[/:]/g, '-'))
  app.get('/api/soundswitch', (_q, res) => void res.json(findProjects().map((path) => ws.glance(path))))
  app.post('/api/soundswitch/glance', express.json(), (req, res) => void res.json(ws.glance(text(req.body?.path, 'path'))))
  app.post('/api/soundswitch/copy', express.json(), (req, res) => void res.json({ id: ws.copy(text(req.body?.path, 'path'), copyTo(req.body)) }))
  app.post('/api/soundswitch/choose', express.json(), async (req, res) => {
    const gone = new AbortController()
    res.on('close', () => gone.abort()) // the page was closed or reloaded: close the window too
    const path = await chooseFolder(text(req.body?.prompt, 'prompt'), gone.signal)
    if (!gone.signal.aborted) res.json({ path })
  })
  app.post('/api/soundswitch/open', express.json(), (req, res) => void res.json({ id: ws.open(text(req.body?.path, 'path')) }))
  app.get('/api/projects/:id/soundswitch', (req, res) => void res.json(ws.soundSwitch(id(req)) ?? null))
  app.get('/api/projects/:id/soundswitch/mark', (req, res) => void res.json({ mark: ws.incomingMark(id(req)) ?? null }))
  app.get('/api/projects/:id/soundswitch/incoming', (req, res) => void res.json(ws.incoming(id(req)) ?? null))
  app.post('/api/projects/:id/soundswitch/:action', express.json(), (req, res) => {
    const b = (req.body ?? {}) as { revision?: string; running?: boolean; changed?: boolean; choices?: Record<string, Choice>; folder?: unknown; name?: unknown }
    if (b.revision !== ws.revision(id(req))) throw new ConflictError('The project changed since you opened it. Reload and try again.')
    if (req.params.action === 'export') return void res.json(ws.save(id(req), { running: b.running === true, changed: b.changed === true }))
    if (req.params.action === 'copy') return void res.json(ws.exportCopy(id(req), copyTo(b)))
    if (req.params.action === 'import') return void res.json({ notes: ws.import(id(req), b.choices) })
    res.status(404).json({ error: 'Not found.' })
  })
  app.get('/api/projects/:id', (req, res) => {
    const revision = ws.revision(id(req))
    res.json({ project: ws.load(id(req)), buttons: ws.shownButtons(id(req)), revision, issues: ws.validate(id(req)), warnings: ws.source(id(req)).warnings, changeSets: ws.changeSets(id(req)).reverse(), skills: ws.skills(id(req)) })
  })
  app.post('/api/projects/:id/skills', (req, res) => { ws.updateSkills(id(req)); res.json(ws.skills(id(req)) ?? null) })
  app.post('/api/projects/:id/manuals', express.raw({ type: () => true, limit: '30mb' }), (req, res) => void res.json({ file: ws.addManual(id(req), text(req.query.name, 'name'), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)) }))
  app.get('/api/projects/:id/manuals/:file', (req, res) => void res.set('X-Content-Type-Options', 'nosniff').sendFile(ws.manual(id(req), String(req.params.file)), { dotfiles: 'allow' }))
  app.delete('/api/projects/:id', (req, res) => void res.json(ws.remove(id(req), { keepFiles: req.query.keep === '1' })))
  app.get('/api/projects/:id/revision', (req, res) => void res.json({ revision: ws.revision(id(req)) }))
  app.post('/api/projects/:id/changes', express.json({ limit: '20mb' }), (req, res) => {
    const { changes, revision } = body(req.body)
    if (!changes || typeof revision !== 'string') return void res.status(400).json({ error: 'changes and revision are required.' })
    res.json({ issues: ws.apply(id(req), changes, { source: 'app', revision }) })
  })
  app.get('/api/projects/:id/changes/:set', (req, res) => void res.json(ws.diff(id(req), String(req.params.set))))
  app.post('/api/projects/:id/undo', express.json(), (req, res) => {
    if (body(req.body).revision !== ws.revision(id(req))) throw new ConflictError('The project changed since you opened it. Reload and try again.')
    res.json(ws.undo(id(req)))
  })
  app.get('/api/projects/:id/export', (req, res) => {
    const r = ws.export(id(req))
    res.json({ rewritten: r.rewritten, cleaned: r.cleaned, total: r.files.size })
  })
  app.use('/api', (_q, res) => void res.status(404).json({ error: 'Not found.' }))

  if (webDir && existsSync(webDir)) {
    app.use(express.static(webDir))
    app.use((_q, res) => void res.sendFile(join(webDir, 'index.html')))
  }

  const onError: ErrorRequestHandler = (e: Error & { status?: number }, _req, res, _next) => {
    const status = e instanceof NotFoundError ? 404 : e instanceof ConflictError ? 409 : e instanceof BlockedError ? 423 : e instanceof InvalidError || e instanceof FormatError ? 422 : (e.status ?? 400)
    res.status(status).json({ error: e.message, ...(e instanceof InvalidError ? { issues: e.issues } : {}), ...(e instanceof BlockedError ? { code: e.code } : {}) })
  }
  app.use(onError)
  return app
}
