import type { Banks, Changes, ChangeSet, Choice, Difference, Glance, Incoming, Issue, KitStatus, Project, ProjectSummary, SoundSwitchStatus } from '@ssd/model'
export type * from '@ssd/model'
export type Bank = Banks['banks'][number]

export interface Loaded { project: Project; /** By loop or look id. Only looks have a mode. */ buttons: { colours: Record<string, string>; modes: Record<string, 'toggle' | 'press'> }; revision: string; issues: Issue[]; warnings: string[]; changeSets: ChangeSet[]; skills?: KitStatus }
export interface ExportPreview { rewritten: string[]; cleaned: { item: string; removed: string[] }[]; total: number }

export class ApiError extends Error {
  status: number; issues: Issue[]; code: string | undefined
  constructor(message: string, status: number, issues: Issue[], code?: string) { super(message); this.status = status; this.issues = issues; this.code = code }
}
async function call<T>(path: string, init?: RequestInit, base = '/api/projects'): Promise<T> {
  let r: Response
  try { r = await fetch(`${base}${path}`, { ...init, headers: { 'x-ssd': '1', ...(init?.headers as Record<string, string>) } }) }
  catch { throw new ApiError('The app server is not running. Start it with "npm start".', 0, []) }
  const data = await r.json()
  if (!r.ok) throw new ApiError(data.error ?? 'Something went wrong.', r.status, data.issues ?? [], data.code)
  return data
}
const post = <T,>(path: string, body: unknown, base?: string) => call<T>(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }, base)

/** Sorts by the order the user dragged the fixtures into; ones that were never placed keep their order at the end. */
export const inOrder = <T,>(items: T[], id: (x: T) => string, order: string[]): T[] => {
  const rank = (x: T) => { const i = order.indexOf(id(x)); return i < 0 ? order.length : i }
  return [...items].sort((a, b) => rank(a) - rank(b))
}
/** Done once on load, so every screen lists fixtures alike. */
const arranged = (l: Loaded): Loaded => {
  const { venue, context } = l.project
  return { ...l, project: { ...l.project, venue: { ...venue, fixtures: inOrder(venue.fixtures, (f) => f.id, context.fixtureOrder), positions: venue.positions.map((p) => ({ ...p, aim: inOrder(p.aim, (a) => a.fixture, context.fixtureOrder) })) } } }
}

export const api = {
  list: () => call<ProjectSummary[]>(''),
  load: (id: string) => call<Loaded>(`/${id}`).then(arranged),
  remove: (id: string, keep: boolean) => call<{ path: string }>(`/${id}${keep ? '?keep=1' : ''}`, { method: 'DELETE' }),
  updateSkills: (id: string) => post<KitStatus>(`/${id}/skills`, {}),
  addManual: (id: string, f: File) => call<{ file: string }>(`/${id}/manuals?name=${encodeURIComponent(f.name || 'manual')}`, { method: 'POST', body: f }),
  manual: (id: string, file: string) => `/api/projects/${id}/manuals/${file}`,
  revision: (id: string) => call<{ revision: string }>(`/${id}/revision`),
  change: (id: string, revision: string, changes: Changes) => post<{ issues: Issue[] }>(`/${id}/changes`, { revision, changes }),
  diff: (id: string, set: string) => call<Difference[]>(`/${id}/changes/${set}`),
  undo: (id: string, revision: string) => post<ChangeSet>(`/${id}/undo`, { revision }),
  glance: (path: string) => post<Glance>('/glance', { path }, '/api/soundswitch'),
  copy: (path: string, folder: string, name: string) => post<{ id: string }>('/copy', { path, folder, name }, '/api/soundswitch'),
  found: () => call<Glance[]>('', undefined, '/api/soundswitch'),
  choose: (prompt: string) => post<{ path?: string }>('/choose', { prompt }, '/api/soundswitch'),
  open: (path: string) => post<{ id: string }>('/open', { path }, '/api/soundswitch'),
  soundSwitch: (id: string) => call<SoundSwitchStatus | null>(`/${id}/soundswitch`),
  saveTo: (id: string, revision: string, allow: { running?: boolean; changed?: boolean }) => post<{ path: string; backup: string; written: number; deleted: number; buttons: number; note?: string }>(`/${id}/soundswitch/export`, { revision, ...allow }),
  exportCopy: (id: string, revision: string, folder: string, name: string) => post<{ path: string; note?: string }>(`/${id}/soundswitch/copy`, { revision, folder, name }),
  incomingMark: (id: string) => call<{ mark: string | null }>(`/${id}/soundswitch/mark`),
  incoming: (id: string) => call<Incoming | null>(`/${id}/soundswitch/incoming`),
  importFrom: (id: string, revision: string, choices: Record<string, Choice>) => post<{ notes: string[] }>(`/${id}/soundswitch/import`, { revision, choices }),
  exportPreview: (id: string) => call<ExportPreview>(`/${id}/export`),
}

export const slug = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'item'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}
