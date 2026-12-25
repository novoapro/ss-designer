import { bodyOf } from '../../../../packages/model/src/body.ts'
import { useState } from 'react'
import type { Changes, Fixture, Project } from '../api'
import { groupsOf, isOneLight, membersOf, parentOf, treeOf, type Branch } from '../../../../packages/model/src/rig.ts'
import { ask, Dialog } from '../dialog'
import { dmxRange, fixtureLabel, Icon, type ScreenProps } from '../ui'
import { FixtureWidget, headPose, typeOf } from '../widgets'

const Light = ({ project, fixture: f }: { project: Project; fixture: Fixture }) => <FixtureWidget type={typeOf(f, project.context)} body={bodyOf(f, project.context)} glow={{ level: 85, colour: f.capabilities.colour === 'none' ? undefined : '#F2D59B', pose: f.capabilities.position ? headPose(project, f.id) : undefined }} />
const count = (n: number) => `${n} light${n === 1 ? '' : 's'}`

/** The groups of the venue on the screen: what is in each, and everything that can be done with them. */
export function Groups({ project, whole, save, pick }: ScreenProps & { pick: (fixture: string) => void }) {
  const { venue, context } = project, groups = venue.groups ?? [], [editing, setEditing] = useState<string | true>()
  const light = (id: string) => venue.fixtures.find((f) => f.id === id)
  const remove = async (id: string, name: string) => {
    const n = whole.autoloops.filter((l) => l.tracks.some((t) => t.fixture === id)).length
    if (await ask({ title: `Ungroup "${name}"?`, body: <p>Its lights stay, with everything they have of their own. {n ? `${n} loop${n === 1 ? ' has' : 's have'} a track for this group, and that track goes. Undo brings it back.` : 'No loop has a track for it.'}</p>, ok: 'Ungroup', danger: true })) void save({ delete: [id] }, { keep: true })
  }
  const card = ({ target: g, inside }: Branch) => <li key={g.id} className="group-card" aria-label={g.name}>
    <header><b>{g.name}</b><small>{isOneLight(venue, g.id) ? `one light with ${g.members!.length} parts` : count(g.members!.length)}</small>
      <button onClick={() => setEditing(g.id)} aria-label={`Edit group ${g.name}`}>Edit</button>
      {!isOneLight(venue, g.id) && <button onClick={() => void remove(g.id, g.name)} aria-label={`Ungroup ${g.name}`}>Ungroup</button>}</header>
    <div className="group-lights">{inside.filter((b) => !b.target.members).map((b) => { const f = light(b.target.id)!; return <button key={f.id} className="plain" title={`DMX ${dmxRange(f)}`} onClick={() => pick(f.id)}><Light project={project} fixture={f} /><span>{fixtureLabel(f, context)}</span></button> })}</div>
    {inside.some((b) => b.target.members) && <ul>{inside.filter((b) => b.target.members).map(card)}</ul>}
  </li>
  return <section className="groups" aria-label="Groups">
    <div className="row between"><h2>Groups</h2><button onClick={() => setEditing(true)}><Icon name="plus" />New group</button></div>
    <p className="muted">In a loop, a group has a track that its lights follow, unless a light has something of its own. SoundSwitch gets these groups when you export.</p>
    {groups.length ? <ul>{treeOf(venue).filter((b) => b.target.members).map(card)}</ul> : <p>No groups yet.</p>}
    {editing && <GroupDialog key={String(editing)} project={project} id={editing === true ? undefined : editing} save={save} close={() => setEditing(undefined)} />}
  </section>
}

function GroupDialog({ project, id, save, close }: { project: Project; id: string | undefined; save: ScreenProps['save']; close: () => void }) {
  const { venue, context } = project, groups = venue.groups ?? [], group = groups.find((g) => g.id === id), fixed = !!group && isOneLight(venue, group.id)
  const [name, setName] = useState(group?.name ?? ''), [members, setMembers] = useState<string[]>(group?.members ?? []), [busy, setBusy] = useState(false)
  const around = group ? groupsOf(venue, group.id).map((g) => g.id) : []
  const inIt = (g: string) => membersOf(venue, groups.find((x) => x.id === g)!)
  const toggle = (item: string, isGroup: boolean) => setMembers((now) => {
    if (now.includes(item)) return now.filter((x) => x !== item)
    // A whole group brings everything in it along.
    const covered = isGroup ? new Set([...inIt(item).map((f) => f.id), ...groups.filter((g) => groupsOf(venue, g.id).some((o) => o.id === item)).map((g) => g.id)]) : new Set<string>()
    return [...now.filter((x) => !covered.has(x)), item]
  })
  /** Groups that lose their last light to this one. They cannot stay, so they go in the same step. */
  const emptied = () => {
    const gone: string[] = [], taken = new Set(members)
    for (let more = true; more;) { more = false; for (const g of groups) if (g.id !== id && !gone.includes(g.id) && !taken.has(g.id) && g.members.every((m) => taken.has(m) || gone.includes(m))) { gone.push(g.id); more = true } }
    return gone
  }
  const gone = emptied(), changed = !group || name.trim() !== group.name || members.length !== group.members.length || members.some((m) => !group.members.includes(m))
  const submit = async () => {
    setBusy(true)
    const same = group && members.length === group.members.length && members.every((m) => group.members.includes(m))
    const changes: Changes = { groups: [{ ...(group ? { id: group.id } : {}), ...(name.trim() !== group?.name ? { name: name.trim() } : {}), ...(same ? {} : { members }) }], ...(gone.length ? { delete: gone } : {}) }
    const done = await save(changes, { keep: true })
    setBusy(false)
    if (done) close()
  }
  const row = ({ target: t, inside }: Branch, deep: number, covered: boolean): React.ReactNode => {
    // What is in this group already stands at its own place. The groups around it cannot go into it.
    if (t.id === id) return inside.map((b) => row(b, deep, covered))
    const f = t.members ? undefined : venue.fixtures.find((x) => x.id === t.id)!, on = members.includes(t.id), parent = parentOf(venue, t.id), holds = around.includes(t.id)
    const from = parent && parent.id !== id && !covered && on ? ` · leaves ${parent.name}` : ''
    return <div key={t.id}>
      {holds ? <p className="choose-head" style={{ '--deep': deep } as React.CSSProperties}>{t.name}</p> : <label className="check choose" style={{ '--deep': deep } as React.CSSProperties}>
        <input type="checkbox" checked={on || covered} disabled={covered || (!!f?.parts)} onChange={() => toggle(t.id, !f)} />
        {f ? <Light project={project} fixture={f} /> : <Icon name="overview" />}
        <span>{f ? fixtureLabel(f, context) : t.name}</span><small>{f ? `DMX ${dmxRange(f)}` : isOneLight(venue, t.id) ? `one light with ${t.members!.length} parts` : `group of ${t.members!.length}`}{from}</small></label>}
      {inside.map((b) => row(b, deep + 1, covered || on))}
    </div>
  }
  return <Dialog wide={!fixed} busy={busy} title={group ? `Edit "${group.name}"` : 'New group'} onCancel={close} onSubmit={() => void submit()} actions={<button className="primary" disabled={busy || !name.trim() || !members.length || !changed}>{group ? 'Save group' : 'Create group'}</button>}>
    <label className="field"><span>Name</span><input value={name} maxLength={64} placeholder="Front wash" onChange={(e) => setName(e.target.value)} /></label>
    {fixed ? <p className="muted">These are the parts of one light, so they stay together. To group it with others, make a group with this light in it.</p>
      : <fieldset className="picks"><legend>What is in it</legend>{treeOf(venue).map((b) => row(b, 0, false))}</fieldset>}
    {gone.length > 0 && <p className="muted">{gone.map((g) => `"${groups.find((x) => x.id === g)!.name}"`).join(', ')} will have no lights left, so {gone.length > 1 ? 'those groups go' : 'that group goes'}, with {gone.length > 1 ? 'their' : 'its'} tracks in loops. Undo brings {gone.length > 1 ? 'them' : 'it'} back.</p>}
  </Dialog>
}
