#!/usr/bin/env -S npx tsx
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { attributesOf } from '@ssd/codec'
import { APP_DATA, aimAt, aimInRoom, contextOf, cueSheet, distance, directionText, eventCodes, findTarget, findVenue, fixtureId, forAgent, GENERAL, hasContextFor, groupsOf, guessType, headSetup, landsOn, memoryOf, modelContext, modelled, planText, SHOW, roomContext, roomText, poseOf, rangeText, InvalidError, isPackaged, LOOP_SLOTS, LOOPS_PER_BANK, MANUALS, meaningOf, modelKey, MOVEMENT_SHAPES, said, readFolder, readText, TRASH, venueOf, venuesOf, WINDOWS, Workspace, writeFolder, type Changes, type Choice, type Issue, type Project } from '@ssd/model'

const HELP = `ssd - work on SoundSwitch projects in readable form

  ssd open <project.ssproj>      Work on a SoundSwitch project; its readable files go in ss-designer/ inside it
                                 --copy <new.ssproj>: make a working copy first and work on that instead
  ssd projects                   List opened projects
  ssd remove <id>                Move a project's readable files and history to the Trash; SoundSwitch files stay
                                 --keep-files: only take it off the list 
  ssd describe                   Fixtures, abilities, positions, cues, banks, free slots, the room and
                                 where everything in it is, AI Context
  ssd plan                       The show as a whole: its goal, what each loop and look does for it, what they are made of, gaps
  ssd list [text]                Loops and looks, optionally only names containing the text
                                 With the colour of each button, toggle or press for looks, and the AI Context of each
  ssd show <id>                  Print one loop, look, position or attribute cue as JSON, also by its code on the timeline
  ssd sheet <loop id>            What every fixture does in a loop, bar by bar, and what to look at
  ssd context <id>               The AI Context of anything as the user wrote it, and the memory agents made of it. The id of
                                 a loop, look, position, cue or fixture, or show:goal, general, model:<brand and model>, room:<venue id>
                                 Without an id: everything that has one, and which have a memory
  ssd aim <who>=<turn>/<height>  Pan and tilt for a direction, for every head (all=0/-30) or each one
                                 (fx-1=-25/10 fx-2=25/10). Degrees as seen from the room: turn + is right, height + is up
                                 Or at something in the room: all=@crowd, fx-1=@booth:left (or :right, :front, :back, :top),
                                 fx-1=@1.5,4,0 (metres right of the middle, from the back wall, height)
                                 --venue <name>: only the heads of that venue
  ssd schema <name>              JSON Schema: changes, autoloop, static-look, banks, context
  ssd begin "<request>"          Start a change set (required before apply)
  ssd apply <file.json>          Validate and apply changes, all or nothing ("-" reads stdin)
  ssd validate                   Check the whole project
  ssd diff [change set]          What the latest (or given) change set did
  ssd run <script.mjs> [...]     Run a JavaScript file, for who has no Node.js; the rest of the line goes to the script
  ssd rules                      Show the rules for working on this project
  ssd undo                       Revert the latest change set
  ssd update-skills              Replace this project's AI skills and rules with the latest recommended ones
  ssd status                     Whether the SoundSwitch project this lives in has newer or older content
  ssd export                     Write everything into that SoundSwitch project, cleaned, after making a backup
                                 --overwrite: also when it was changed in SoundSwitch
  ssd import                     Bring in what was changed in SoundSwitch, and keep the work done here
                                 --keep both|mine|soundswitch: for things that were changed on both sides

Options: --project <id> (not needed inside a project folder, or when only one project is open)`

/** Inside a project, mostly read by agents: only what works on the readable project. The other commands still work there for a person who knows them. */
const HELP_INSIDE = (() => {
  let shown = true
  return HELP.split('\n').filter((l) => { const name = /^  ssd ([\w-]+)/.exec(l)?.[1]; if (name) shown = !['open', 'projects', 'remove', 'status', 'export', 'import'].includes(name); else if (!l.startsWith('   ')) shown = true; return shown && !l.startsWith('Options:') })
    .join('\n').replace('work on SoundSwitch projects in readable form', 'work on this light show project').trimEnd()
})()

/** The desktop app has this command as one file, next to the skills and rules. */
const HERE = isPackaged(import.meta.dirname) ? import.meta.dirname : resolve(import.meta.dirname, '../../..')
const DATA = process.env.SSD_DATA ?? (isPackaged(HERE) ? APP_DATA : join(HERE, 'data'))
const cwd = process.env.INIT_CWD ?? process.cwd()
/** Set when ssd was started through the link inside a project folder. */
const inside = process.env.SSD_HERE && resolve(process.env.SSD_HERE)
const ws = new Workspace(inside ? dirname(inside) : DATA, HERE)

/** The app's own list, for commands that are not about the project this was started in. */
const home = () => new Workspace(DATA, HERE)

const { values, positionals } = (() => { try { return parseArgs({ args: process.argv.slice(2, process.argv[2] === 'run' ? 4 : undefined), allowPositionals: true, options: { project: { type: 'string', short: 'p' }, help: { type: 'boolean', short: 'h' }, force: { type: 'boolean' }, overwrite: { type: 'boolean' }, keep: { type: 'string' }, venue: { type: 'string' }, 'keep-files': { type: 'boolean' }, copy: { type: 'string' } } }) } catch (e) { console.error(`ERROR ${(e as Error).message}`); return process.exit(1) } })()
const [command, arg] = positionals

const need = (what: string): string => { if (!arg) throw new Error(`Missing ${what}. Run "ssd --help".`); return arg }
function project(): string {
  if (values.project) return values.project
  if (inside) return basename(inside)
  const all = ws.list()
  const current = all.find((p) => cwd === p.path || cwd.startsWith(p.path + '/'))
  if (current) return current.id
  if (all.length === 1) return all[0]!.id
  throw new Error(all.length ? `Several projects are open; add --project with one of: ${all.map((p) => p.id).join(', ')}` : 'No project is open yet. Run "ssd open <project.ssproj>".')
}
function printIssues(issues: Issue[]) {
  for (const i of issues) {
    console.log(`${i.level.toUpperCase()} ${i.file}${i.path ? ` ${i.path}` : ''}: ${i.message}`)
    if (i.allowed) console.log(`  allowed: ${i.allowed.join('; ')}`)
  }
}

/** The colour something has on the timeline of the app, with what it says, when it was given one. */
const toned = (p: Project, id: string) => { const c = p.context.eventColours?.[id], m = meaningOf(c); return c ? `  {timeline ${c}${m ? ` ${m.word}` : ''}}` : '' }
/** From this length on, a context is worth a memory: it is read again and again. */
const LONG = 600
/** The AI Context at the end of the line of what it is about, or the memory of it. */
const noted = (p: Project, id: string) => { const text = forAgent(p, id); return text ? `  - ${text.replaceAll('\n', '; ')}${marked(p, id)}` : '' }
const marked = (p: Project, id: string) => (memoryOf(p, id) ? ' {memory}' : '')
/** Everything that can have AI Context, with what to call it. */
const contexts = (p: Project): [id: string, name: string][] => [[SHOW, 'the goal of the show'], [GENERAL, 'the venue, the crowd and the style'], ...venuesOf(p.venue).map((v) => [roomContext(v.id), `the room of ${v.name}`] as [string, string]), ...[...new Set(p.venue.fixtures.map(modelKey))].map((k) => [modelContext(k), `every ${k}`] as [string, string]), ...[...p.venue.fixtures, ...p.venue.positions, ...p.venue.attributeCues, ...p.autoloops, ...p.staticLooks].map((x) => [x.id, x.name] as [string, string])]

function describe(p: Project, channels: Map<string, string>, folder: string): string {
  const v = p.venue, out: string[] = v.venues ? [] : [`Venue: ${v.name}`], inIt = (x: { venue?: string | undefined }) => (v.venues ? `  in ${venueOf(v, x).name}` : '')
  const named = (id: string) => { const g = v.groups?.find((x) => x.id === id); return g ? `${id} (${g.name})` : id }
  if (v.venues) {
    out.push('VENUES (each has its own lights and static looks; loops, positions and cues are shared, with values of their own for each)')
    for (const x of v.venues) out.push(`  ${x.name}  ${x.id}  ${v.fixtures.filter((f) => f.venue === x.id).length} fixtures, ${p.staticLooks.filter((l) => l.venue === x.id).length} static looks`)
  }
  out.push(`Goal of the show (${SHOW})${marked(p, SHOW)}: ${forAgent(p, SHOW) ?? 'none yet; it comes before the first loop'}`)
  if (p.context.general) out.push(`AI Context${marked(p, GENERAL)}: ${forAgent(p, GENERAL)}`)
  out.push('', 'BRANDS AND MODELS (the name to search the web for; the AI Context here is true for every light of that model)')
  for (const key of new Set(v.fixtures.map(modelKey))) {
    const of = v.fixtures.filter((f) => modelKey(f) === key), m = p.context.models[key], maker = m?.brand || (of[0]!.manufacturer === 'Unknown' ? 'brand unknown' : of[0]!.manufacturer)
    out.push(`  ${key}  (${maker}${m?.model ? `, model ${m.model}` : ''})  ${of.map((f) => f.id).join(', ')}`)
    if (m?.context) out.push(`      AI Context: ${forAgent(p, modelContext(key))!.replaceAll('\n', '; ')}${marked(p, modelContext(key))}`)
    if (m?.dmxMap) out.push('      DMX map from the user:', ...m.dmxMap.trimEnd().split('\n').map((l) => `        | ${l}`))
    if (m?.dmxMapFiles) out.push(`      pictures of the DMX map, from the user (open them): ${m.dmxMapFiles.map((f) => relative(cwd, join(folder, MANUALS, f)).replaceAll(WINDOWS ? '\\' : '/', '/')).join(', ')}`)
    if (m?.manual) out.push(`      manual: ${m.manual}`)
    for (const [name, use] of Object.entries(m?.channels ?? {})) out.push(`      ${name} does: ${use.does}${use.ranges?.length ? `; ${use.ranges.map(rangeText).join(', ')}` : ''}`)
  }
  out.push('', 'FIXTURES')
  for (const f of v.fixtures) {
    const c = f.capabilities, n = p.context.fixtures[f.id]
    const can = [c.colour === 'rgb' ? 'any colour' : c.colour === 'wheel' ? 'wheel colours only' : '', ...(f.colourExtras ?? []).map((x) => `${x.part === 'uv' ? 'UV' : x.part} with the colour (channel ${x.channel}, "${x.name}")`), c.dimmer && 'intensity', c.strobe && 'strobe', c.position && 'positions and movements'].filter(Boolean)
    out.push(`  ${f.id}  ${n?.label ? `${n.label} - ` : ''}${f.name}  (${n?.type ?? guessType(f)}, model: ${modelKey(f)})  DMX ${f.dmx.start}-${f.dmx.start + f.dmx.channels - 1}${inIt(f)}${groupsOf(v, f.id).map((g) => `, in group ${named(g.id)}`).join('')}${f.controlGroup ? `, control group ${f.controlGroup}` : ''}`, `      can do: ${can.join(', ') || 'only its attributes'}`)
    if (f.wheelColours) out.push(`      wheel: ${f.wheelColours.map((w) => `${w.name} ${w.colour}`).join(', ')}`)
    out.push(`      attributes (cues and static looks, 0-255): ${f.attributes.map((a) => a.name).join(', ') || 'none'}`, `      channels: ${channels.get(f.id)}`)
    const head = c.position ? headSetup(v, p.context, f.id) : undefined
    if (head) out.push(`      mounted: ${head.mount === 'hanging' ? 'hanging upside down' : 'standing on its base'}${n?.mount ? '' : ' (assumed, not confirmed by the user)'}; faces the room at pan ${head.frontPan}%${n?.mount ? '' : ' (estimated)'}`)
    const facts = [n?.location, n?.role, n?.context && `${forAgent(p, f.id)!.replaceAll('\n', '; ')}${marked(p, f.id)}`, n?.noStrobe && 'DO NOT STROBE', n?.maxIntensity !== undefined && `max ${n.maxIntensity}%`].filter(Boolean)
    if (facts.length) out.push(`      AI Context of this one: ${facts.join('; ')}`)
  }
  for (const m of p.context.manualFixtures) out.push(`  (information only) ${m.name}  DMX ${m.dmxStart}: ${m.channels.map((c) => `${c.channel}=${c.function}`).join(', ')}`)
  if (v.groups) {
    out.push('', 'GROUPS (A loop can have a track for one, which its lights follow unless their own track says otherwise)')
    for (const g of v.groups) out.push(`  ${g.id}  ${g.name}${inIt(g)}: ${g.members.map(named).join(', ') || 'empty'}`)
  }
  for (const x of venuesOf(v)) out.push('', `THE ROOM${v.venues ? ` OF ${x.name}` : ''} (${roomContext(x.id)}; metres, as the audience sees it: x right of the middle, y from the back wall, z height)`, ...roomText(p, x.id))
  const codes = eventCodes(v), rooms = new Map<string, ReturnType<typeof modelled>>() // what the user sees on the timeline
  const lands = (a: { fixture: string; pan: number; tilt: number }) => { const on = landsOn(p, a.fixture, a, rooms); return on ? `, lands on ${on}` : '' }
  out.push('', 'POSITIONS (id, its code on the timeline, name; moving heads: pan/tilt in percent, then the estimated direction, left and right as seen from the room, and what the beam lands on when the room is modelled)')
  for (const q of v.positions) out.push(`  ${q.id}  ${codes.get(q.id)}  ${q.name}  ${q.aim.map((a) => `${a.fixture} ${a.pan}/${a.tilt} (${directionText(poseOf(headSetup(v, p.context, a.fixture), a)).toLowerCase()}${lands(a)})`).join('; ')}${toned(p, q.id)}${noted(p, q.id)}`)
  if (!v.positions.length) out.push('  none yet; create the ones your design needs')
  out.push('', 'ATTRIBUTE CUES (id, its code on the timeline, name)')
  if (!v.attributeCues.length) out.push('  none yet; create the ones your design needs')
  for (const c of v.attributeCues) out.push(`  ${c.id}  ${codes.get(c.id)}  ${c.name}  [${[...new Set(c.settings.map((s) => s.fixture))].join(', ')}: ${[...new Set(c.settings.map((s) => `${s.attribute} ${s.value}`))].join(', ')}]${toned(p, c.id)}${noted(p, c.id)}`)
  const shapes = MOVEMENT_SHAPES.filter((s) => p.context.eventColours?.[s])
  if (shapes.length) out.push('', `TIMELINE COLOURS OF MOVEMENTS: ${shapes.map((s) => `${s}${toned(p, s)}`).join(', ')}`)
  if (p.context.palette.length) out.push('', `THE USER'S COLOURS: ${p.context.palette.map((c) => `${c.name} ${said(c.colour, c.extra)}`).join(', ')}`)
  out.push('', 'BANKS')
  for (const b of p.banks.banks) out.push(`  ${b.number}  ${b.name}  ${b.loops.length}/${LOOPS_PER_BANK} loops`)
  out.push('', `Free slots: ${LOOP_SLOTS - p.autoloops.length} autoloops, ${venuesOf(v).map((x) => `${x.lookSlots - p.staticLooks.filter((l) => venueOf(v, l).id === x.id).length} static looks${v.venues ? ` in ${x.name}` : ''}`).join(', ')}`)
  const long = contexts(p).filter(([id]) => (contextOf(p, id)?.length ?? 0) >= LONG && !memoryOf(p, id))
  if (long.length) out.push('', `LONG AI CONTEXT WITHOUT A MEMORY: ${long.map(([id, name]) => `${id} (${name})`).join(', ')}. Once you have worked with one, save a memory of it: see "Memory" in the soundswitch-project skill.`)
  return out.join('\n')
}

function run() {
  if (values.help || !command) return console.log(inside ? HELP_INSIDE : HELP)
  switch (command) {
    case 'open': { const all = home(), from = resolve(cwd, need('a SoundSwitch project folder')), id = values.copy ? all.copy(from, resolve(cwd, values.copy)) : all.open(from); return console.log(`Opened as "${id}". Its readable files are in ${all.path(id)}`) }
    case 'status': {
      const s = ws.soundSwitch(project())
      if (!s) return console.log('This project is not inside a SoundSwitch project.')
      return console.log(`SoundSwitch project: ${s.path}\n${s.changed ? 'It was changed in SoundSwitch since it was opened or last exported here.' : s.unsaved ? 'Changes here have not been exported to it yet.' : 'It is up to date.'}${s.repair ? '\nThe files there were written by an older version of this app and need another export: movements may be ignored.' : ''}${s.running ? '\nSoundSwitch is running; quit it before exporting.' : ''}`)
    }
    case 'export': {
      if (arg) throw new Error('Export always writes into the SoundSwitch project this one lives in. For a separate one, start with: ssd open <project.ssproj> --copy <new.ssproj>')
      const r = ws.save(project(), { changed: values.overwrite === true }); return console.log(`Exported to ${r.path}: ${r.written} files written, ${r.deleted} deleted, ${r.buttons} buttons recoloured or switched to another mode.${r.note ? `\n${r.note}` : ''}\nThe previous version is in ${r.backup}`) }
    case 'import': {
      const id = project(), found = ws.incoming(id), keep = values.keep as Choice | undefined
      if (!found) return console.log('SoundSwitch has nothing new.')
      if (keep && !['both', 'mine', 'soundswitch'].includes(keep)) throw new Error('--keep must be both, mine or soundswitch.')
      console.log('Changed in SoundSwitch:')
      for (const x of [...found.fixtures, ...found.changes.map((c) => `${c.kind} ${c.type} "${c.name}"${c.details.length ? `: ${c.details.join('; ')}` : ''}`)]) console.log(`  ${x}`)
      for (const c of found.conflicts) console.log(`  CHANGED ON BOTH SIDES ${c.type} "${c.name}": here ${c.mine}, in SoundSwitch ${c.soundSwitch}`)
      const full = found.conflicts.some((c) => !c.suggested)
      if (found.conflicts.length && !keep) throw new Error(`Nothing was imported. Say what to keep with ${full ? '' : '--keep both, '}--keep mine or --keep soundswitch, or choose one by one in the app.${full ? ' Every slot is used, so there is no room to keep both versions of everything.' : ''}`)
      const notes = ws.import(id, Object.fromEntries(found.conflicts.flatMap((c) => { const what = keep && c.choices.includes(keep) ? keep : c.suggested; return what ? [[c.key, what] as const] : [] })))
      for (const n of notes) console.log(`  note: ${n}`)
      return console.log('Imported. "ssd undo --force" takes it back.')
    }
    case 'remove': {
      const keepFiles = values['keep-files'] === true, r = home().remove(need('the project id, as "ssd projects" lists it'), { keepFiles })
      console.log(keepFiles ? `Taken off the list. Its files are still in ${r.path}` : `Moved to the ${TRASH}: ${r.path}`)
      return r.soundSwitch ? console.log(`The SoundSwitch project was not changed: ${r.soundSwitch}`) : undefined
    }
    case 'projects': return home().list().forEach((p) => console.log(`${p.id}  ${p.name}  ${p.path}${p.problem ? `  CANNOT BE OPENED: ${p.problem}` : ''}`))
    case 'describe': {
      const id = project(), { venues } = ws.source(id)
      const channels = new Map(venues.flatMap((venue) => venue.fixtures.map((f) => [fixtureId(venue, f.row), attributesOf(venue, f).flatMap((a) => [[a.channel, a.name] as const, ...(a.fineChannel !== a.channel ? [[a.fineChannel, `${a.name} fine`] as const] : [])]).sort((a, b) => a[0] - b[0]).map(([c, n]) => `${c + 1} ${n}`).join(', ')] as const)))
      if (ws.skills(id)?.outdated) console.log('NOTE: the AI skills and rules in this project are out of date. Tell the user they can update them in the app, or with "./ssd update-skills", and then start a new Claude session.\n')
      return console.log(describe(ws.load(id), channels, ws.path(id)))
    }
    case 'plan': return console.log(planText(ws.load(project())))
    case 'list': {
      const p = ws.load(project()), shown = ws.shownButtons(project()), hit = (n: string) => !arg || n.toLowerCase().includes(arg.toLowerCase())
      const button = (l: { id: string }) => { const set = [shown.colours[l.id], shown.modes[l.id]].filter(Boolean); return set.length ? `  button ${set.join(' ')}` : '' }
      const colours = (o: object) => [...new Set(JSON.stringify({ ...o, about: undefined }).match(/#[0-9A-F]{6}|(?<=")(white|amber|uv)(?=":)/g) ?? [])].slice(0, 8).join(' ')
      for (const b of p.banks.banks) for (const id of b.loops) {
        const l = p.autoloops.find((x) => x.id === id)
        if (l && hit(l.name)) console.log(`${l.id}  bank ${b.number}  ${l.lengthBeats / 4} bars  ${l.name}  ${colours(l)}${button(l)}${noted(p, l.id)}`)
      }
      for (const l of p.staticLooks) if (hit(l.name)) console.log(`${l.id}  look, slot ${l.slot}${l.venue ? ` in ${venueOf(p.venue, l).name}` : ''}  ${l.name}  ${l.fixtures.length ? colours(l) : '(empty)'}${button(l)}${noted(p, l.id)}`)
      return
    }
    case 'show': {
      const p = ws.load(project()), asked = need('an id'), id = [...eventCodes(p.venue)].find(([, code]) => code === asked.toUpperCase())?.[0] ?? asked, hit = [...p.autoloops, ...p.staticLooks, ...p.venue.positions, ...p.venue.attributeCues].find((x) => x.id === id)
      if (!hit) throw new Error(`There is no loop, look, position or attribute cue "${id}".`)
      // A memory is shown apart from the JSON: sent back inside it, it would replace what the user wrote.
      const memory = memoryOf(p, id), context = p.context.positions[id] ?? p.context.attributeCues[id]
      if (memory) console.error(`AI Context (memory; leave "context" out when you send this back, and what the user wrote stays): ${memory}`)
      const { about, ...rest } = hit as { about?: Project['autoloops'][number]['about'] }, { context: _c, ...left } = about ?? {}, shown = memory && about ? { ...rest, ...(Object.keys(left).length ? { about: left } : {}) } : hit
      return console.log(JSON.stringify({ ...shown, ...(context && !memory ? { context } : {}) }, null, 2))
    }
    case 'context': {
      const p = ws.load(project())
      if (!arg) { for (const [id, name] of contexts(p)) { const text = contextOf(p, id); if (text) console.log(`${id}  ${name}  ${text.length} characters${memoryOf(p, id) ? ', has a memory' : ''}`) } return }
      if (!hasContextFor(p, arg)) throw new Error(`There is nothing called "${arg}" that can have AI Context. "ssd context" lists what has one.`)
      const text = contextOf(p, arg), memory = memoryOf(p, arg)
      return console.log(text ? `WRITTEN BY THE USER OR AN AGENT:\n${text}\n\n${memory ? `MEMORY (what agents read instead):\n${memory}` : 'No memory of it.'}` : 'It has no AI Context.')
    }
    case 'sheet': {
      const p = ws.load(project()), id = need('a loop id'), loop = p.autoloops.find((l) => l.id === id)
      if (!loop) throw new Error(`There is no loop "${id}".`)
      return console.log(cueSheet(p, loop))
    }
    case 'aim': {
      need('a direction, such as all=0/-30')
      const p = ws.load(project()), at = values.venue === undefined ? undefined : findVenue(p.venue, values.venue)
      if (values.venue !== undefined && !at) throw new Error(`There is no venue "${values.venue}". Venues: ${venuesOf(p.venue).map((v) => v.name).join(', ')}.`)
      const heads = p.venue.fixtures.filter((f) => f.capabilities.position && (!at || venueOf(p.venue, f).id === at.id))
      const aim = positionals.slice(1).flatMap((x) => {
        const [, seen, target] = /^([\w-]+)=@(.+)$/.exec(x) ?? [], [, plain, turn, height] = /^([\w-]+)=(-?[\d.]+)\/(-?[\d.]+)$/.exec(x) ?? [], who = seen ?? plain
        if (!who || !target && Math.abs(Number(turn)) > 180 || Math.abs(Number(height)) > 90) throw new Error(`"${x}" is not a direction. Use all=0/-30 or fx-1=-25/10: turn -180 to 180, height -90 to 90. Or something in the room: all=@crowd.`)
        const chosen = who === 'all' ? heads : heads.filter((f) => f.id === who)
        if (!chosen.length) throw new Error(`"${who}" is not a moving head. Moving heads: ${heads.map((f) => f.id).join(', ') || 'none'}.`)
        return chosen.map((f) => {
          const setup = headSetup(p.venue, p.context, f.id)
          if (target) {
            const here = modelled(p, venueOf(p.venue, f).id)
            if (!here) throw new Error('The user has not modelled the room yet, so it is unknown where things are. Give a direction such as all=0/-30, or ask them to build it in the app: Live show, then Arrange.')
            const from = here.places.get(f.id)!, goal = findTarget(here.room, target), got = aimInRoom(setup, here.room, from, goal)
            if (!got) throw new Error(`${f.id} cannot reach ${target}.`)
            console.log(`${f.id}: ${directionText(poseOf(setup, got.aim))}, ${Math.round(distance(from, goal) * 10) / 10} m${got.blocked ? `. BLOCKED: it meets ${got.blocked} first` : ''}`)
            return { fixture: f.id, ...got.aim }
          }
          const to = aimAt(setup, Number(turn), Number(height))
          if (!to) throw new Error(`${f.id} cannot reach ${turn}/${height}.`)
          console.log(`${f.id}: ${directionText(poseOf(setup, to))}`)
          return { fixture: f.id, ...to }
        })
      })
      return console.log(`"aim": ${JSON.stringify(aim)}`)
    }
    case 'schema': return console.log(readFileSync(join(ws.path(project()), 'project/schema', `${basename(need('a schema name'))}.json`), 'utf8'))
    case 'begin': { need('the request, in quotes'); const s = ws.begin(project(), positionals.slice(1).join(' ')); return console.log(`Change set ${s.id} started.`) }
    case 'apply': {
      const from = need('a JSON file')
      const changes = JSON.parse(readText(from === '-' ? 0 : resolve(cwd, from))) as Changes
      printIssues(ws.apply(project(), changes, { purpose: true }))
      return console.log('Applied. Run "ssd diff" to review.')
    }
    case 'validate': {
      const issues = ws.validate(project()), errors = issues.filter((i) => i.level === 'error').length
      printIssues(issues)
      console.log(`${errors} errors, ${issues.length - errors} warnings`)
      if (errors) process.exitCode = 1
      return
    }
    case 'diff': {
      const id = project(), sets = ws.changeSets(id), set = arg ? sets.find((s) => s.id === arg) : sets.at(-1)
      if (!set) return console.log(arg ? `There is no change set ${arg}.` : 'No changes yet.')
      console.log(`Change set ${set.id}: ${set.request}`)
      const d = ws.diff(id, arg)
      for (const x of d) console.log(`  ${x.kind} ${x.type} ${x.id} "${x.name}"${x.details.length ? `: ${x.details.join('; ')}` : ''}`)
      if (!d.length) console.log('  nothing changed')
      return
    }
    case 'run': {
      const script = resolve(cwd, need('a JavaScript file'))
      if (!existsSync(script)) throw new Error(`There is no file ${script}.`)
      process.argv = [process.argv[0]!, script, ...process.argv.slice(4)]
      return void import(pathToFileURL(script).href)
    }
    case 'rules': {
      const dir = join(ws.path(project()), '.claude/rules')
      for (const f of existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')).sort() : []) console.log(readFileSync(join(dir, f), 'utf8'))
      return
    }
    case 'update-skills': {
      const { edited = [] } = ws.skills(project()) ?? {}
      ws.updateSkills(project())
      return console.log(`Updated to version ${ws.skills(project())!.latest.version}. Start a new Claude session to use it.${edited.length ? `\nReplaced files that were edited here: ${edited.join(', ')}` : ''}`)
    }
    case 'undo': {
      const last = ws.changeSets(project()).at(-1)
      if (last?.source === 'app' && !values.force) throw new Error(`The latest change was made by the user in the app: ${last.request}. Undo it only if they asked for that, with "ssd undo --force".`)
      const s = ws.undo(project()); return console.log(`Reverted change set ${s.id}: ${s.request}`)
    }
    default: throw new Error(`Unknown command "${command}". Run "ssd --help".`)
  }
}

try { run() } catch (e) {
  console.error(`ERROR ${(e as Error).message}`)
  if (e instanceof InvalidError) printIssues(e.issues)
  process.exitCode = 1
}
