import { Workspace } from '@ssd/model'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { cpSync, existsSync, mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'

const root = mkdtempSync(join(tmpdir(), 'ssd-server-'))
let server: Server, base: string
beforeAll(async () => { await new Promise<void>((ok) => { server = createApp(new Workspace(root)).listen(0, '127.0.0.1', () => ok()) }); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/projects` })
afterAll(() => { server.close(); rmSync(root, { recursive: true, force: true }) })
const post = (url: string, body: BodyInit, type = 'application/json', extra = { 'x-ssd': '1' } as Record<string, string>) => fetch(url, { method: 'POST', body, headers: { 'content-type': type, ...extra } })

it('opens a project, edits, refuses stale saves and exports into it', async () => {
  process.env.SSD_SOUNDSWITCH_CLOSED = '1'
  const path = join(root, 'Home.ssproj'), api = base.replace('projects', 'soundswitch')
  cpSync(join(import.meta.dirname, '../../../../Home.ssproj'), path, { recursive: true })
  expect(await (await post(`${api}/glance`, JSON.stringify({ path }))).json()).toMatchObject({ name: 'Home', autoloops: 108, hasWork: false })
  const made = await post(`${api}/open`, JSON.stringify({ path }))
  expect(made.status).toBe(200)
  const url = `${base}/${(await made.json()).id}`
  const { revision } = await (await fetch(url)).json()
  const save = () => post(`${url}/changes`, JSON.stringify({ revision, changes: { delete: ['loop-001'] } }))
  expect((await save()).status).toBe(200)
  expect((await save()).status).toBe(409)
  expect((await post(`${url}/soundswitch/export`, JSON.stringify({ revision }))).status).toBe(409)
  expect(existsSync(join(path, 'SSAutoLoop1.ssfile'))).toBe(true)
  const now = (await (await fetch(`${url}/revision`)).json()).revision
  expect((await post(`${url}/soundswitch/export`, JSON.stringify({ revision: now }))).status).toBe(200)
  expect(readdirSync(path).filter((f) => /^SSAutoLoop\d+\.ssfile$/.test(f))).toHaveLength(107)
})
it('rejects other folders and requests from elsewhere', async () => {
  const open = await post(base.replace('projects', 'soundswitch/open'), JSON.stringify({ path: root }))
  expect([open.status, (await open.json()).error]).toEqual([400, expect.stringMatching(/ends in .ssproj/)])
  expect((await post(base, '{}', 'application/json', {})).status).toBe(403)
  expect((await fetch(`${base}/nope`)).status).toBe(404)
  const u = new URL(base)
  const status = await new Promise((ok) => request({ host: u.hostname, port: u.port, path: u.pathname, headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode) }).end())
  expect(status).toBe(403)
})
