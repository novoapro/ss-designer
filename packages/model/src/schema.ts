import { z } from 'zod'
import type { Part } from './extra.ts'
import { Body, ChannelUse } from './body.ts'
import { FIXTURE_TYPES } from './fixture-type.ts'
import { Place, Room } from './room.ts'

export const BEATS_PER_BAR = 4
/** The lengths SoundSwitch offers for a new autoloop. */
export const LOOP_BARS = [8, 16, 32, 64, 128]
export const LOOP_SLOTS = 128
export const LOOPS_PER_BANK = 32
/** Index = the number SoundSwitch stores. Order taken from its Movement Effects dialog. */
export const MOVEMENT_SHAPES = [
  'circle', 'scan-horizontal', 'scan-vertical', 'oval-horizontal', 'oval-vertical',
  'figure-8-horizontal', 'figure-8-vertical', 'square', 'triple-8-horizontal', 'triple-8-vertical',
] as const

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use lowercase words joined by hyphens').max(80)
/** Longer than SoundSwitch shows well, but one that is there already must not make the project unreadable. */
export const NAME_LIMIT = 255
const name = z.string().trim().min(1).max(NAME_LIMIT), newName = z.string().trim().min(1).max(64)
const beat = z.number().describe('Beats from the start of the loop; 0 is the first beat')
const percent = z.number().min(0).max(100)
const colour = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'use #RRGGBB').transform((s) => s.toUpperCase())
const amount = z.int().min(0).max(255).optional()
const extra = z.strictObject({ white: amount, amber: amount, uv: amount }).optional()
  .describe('White, amber and UV on top of the red, green and blue, 0 to 255 each, on lights that have such LEDs. One left out is off. For only UV, use #000000 with "uv"')
const range = { from: beat, to: beat }

const IntensityPoint = z.strictObject({ beat, percent })
const ColourBlock = z.strictObject({ ...range, start: colour, end: colour, startExtra: extra, endExtra: extra }).describe('Fades from start to end; use the same colour twice for a solid block')
const StrobeBlock = z.strictObject({ ...range, start: percent, end: percent }).describe('Strobe speed in percent')
const Movement = z.strictObject({
  ...range, shape: z.enum(MOVEMENT_SHAPES), reverse: z.boolean().optional(),
  speed: z.strictObject({ start: percent, end: percent }), size: z.strictObject({ start: percent, end: percent }),
}).describe('A shape drawn around the current position by moving heads')

export const FixtureTrack = z.strictObject({
  fixture: z.string().describe('Id of a fixture, or of a group (gr-...). What a fixture has no track for comes from its group, and then from the main track'),
  intensity: z.strictObject({
    active: z.array(z.strictObject(range)).describe('Where this fixture ignores the main intensity and follows its own points'),
    points: z.array(IntensityPoint),
  }).optional(),
  colour: z.array(ColourBlock).optional().describe('Overrides the main colour wherever a block exists'),
  strobe: z.array(StrobeBlock).optional().describe('Overrides the main strobe wherever a block exists; elsewhere the main strobe still reaches it'),
  positions: z.strictObject({
    active: z.array(z.strictObject(range)).describe('Where this moving head ignores the main positions and follows its own points'),
    points: z.array(z.strictObject({ beat, position: z.string() })),
  }).optional(),
  movements: z.array(Movement).optional().describe('Overrides the main movement wherever a block exists'),
})

const buttonColour = z.string().regex(/^#(?!000000)[0-9A-Fa-f]{6}$/, 'must be a colour such as #FF0000, and not black: SoundSwitch takes black as "no colour"')
  .describe('Colour of its button in SoundSwitch and on a MIDI controller, so the user recognises it. The lights do not change. Not black. Without it, the button keeps the colour it has')

export const Autoloop = z.strictObject({
  schema: z.literal('autoloop/v1'),
  id,
  slot: z.int().min(1).max(LOOP_SLOTS),
  name,
  lengthBeats: z.int().min(4).multipleOf(BEATS_PER_BAR).describe(`Length in beats, 4 per bar. SoundSwitch offers ${LOOP_BARS.join(', ')} bars, so ${LOOP_BARS.map((b) => b * BEATS_PER_BAR).join(', ')} beats; 64 is the usual choice`),
  about: z.strictObject({
    context: z.string().optional().describe('AI Context: what it is meant to achieve, how it should feel and when to use it: where the next round of changes starts from. Only for this app and agents; SoundSwitch never gets it. Leaving it out keeps the one there is; an empty text removes it'),
    request: z.string().optional().describe('What the user asked for when it was made'), energy: z.enum(['low', 'mid', 'high', 'peak']).optional(), tags: z.array(z.string()).optional(),
    buttonColour: buttonColour.optional() }).optional(),
  main: z.strictObject({
    intensity: z.array(IntensityPoint).optional().describe('Level ramps between points; two points on the same beat make a jump'),
    colour: z.array(ColourBlock).optional(),
    strobe: z.array(StrobeBlock).optional(),
    positions: z.array(z.strictObject({ beat, position: z.string() })).optional(),
    movements: z.array(Movement).optional(),
    cues: z.array(z.strictObject({ beat, cue: z.string() })).optional().describe('Attribute cues; each stays in force until another cue changes the same attribute'),
  }).describe('Applies to every fixture unless a fixture track overrides it'),
  tracks: z.array(FixtureTrack),
})

const buttonMode = z.enum(['toggle', 'press']).describe('How its button works in SoundSwitch: "toggle" switches the look on and, pressed again, off; "press" shows it only while the button is held. Without it, the button keeps the mode it has')

export const StaticLook = z.strictObject({
  schema: z.literal('static-look/v1'),
  id,
  slot: z.int().min(1),
  venue: z.string().optional().describe('Id of the venue the look belongs to, in a project with several. A look only holds lights of its own venue'),
  name,
  about: z.strictObject({ ...Autoloop.shape.about.unwrap().shape, buttonMode: buttonMode.optional() }).optional(),
  fixtures: z.array(z.strictObject({
    fixture: z.string(),
    intensity: percent.optional(), strobe: percent.optional(), colour: colour.optional(), colourExtra: extra, position: z.string().optional(),
    attributes: z.record(z.string(), z.int().min(0).max(255)).optional().describe('Attribute name to DMX value'),
  })),
})

export const Banks = z.strictObject({
  schema: z.literal('banks/v1'),
  banks: z.array(z.strictObject({ number: z.int().min(1), name, loops: z.array(z.string()).max(LOOPS_PER_BANK) })),
})

const FixtureContext = z.strictObject({
  type: z.enum(FIXTURE_TYPES).optional().describe('What kind of light it is; guessed when missing'),
  label: z.string().optional(), location: z.string().optional(), role: z.string().optional(), context: z.string().optional(),
  noStrobe: z.boolean().optional(), maxIntensity: percent.optional(),
  mount: z.enum(['hanging', 'standing']).optional().describe('Moving heads: hanging upside down, or standing on its base'),
  panRange: z.number().min(90).max(720).optional().describe('Degrees the head turns over the whole pan channel; 540 when missing'),
  tiltRange: z.number().min(90).max(360).optional().describe('Degrees the head tilts over the whole tilt channel; 270 when missing'),
  frontPan: percent.optional().describe('Pan value at which the head faces the room; estimated when missing'),
  panReversed: z.boolean().optional().describe('More pan turns the other way than usual'),
  place: Place.optional(),
})
const link = z.string().regex(/^https?:\/\/\S+$/i, 'must be a web address that starts with https:// or http://')
const ModelContext = z.strictObject({
  brand: z.string().optional().describe('The real brand, when SoundSwitch does not know it or has it wrong'),
  model: z.string().optional().describe('The real model name, as printed on the light or in its manual'),
  context: z.string().optional().describe('What is true for every light of this model, such as what the gobo values show'),
  manual: link.optional().describe('Web address of the user manual that has the DMX map'),
  dmxMap: z.string().optional().describe('The DMX map as the manual gives it, as text'),
  dmxMapFiles: z.array(z.string().regex(/^[a-z0-9-]+\.(png|jpg|gif|webp|pdf)$/, 'must be the name of a file in manuals/')).optional().describe('Pictures or PDFs of the DMX map, in manuals/ next to the project folder'),
  body: Body.optional(),
  channels: z.record(z.string(), ChannelUse).optional().describe('Attribute name to what its values do, from the DMX map. The preview and the 3D view show gobos, prisms, white LEDs, built-in programs, motors, lasers and smoke by it'),
})
export const AiContext = z.strictObject({
  schema: z.literal('context/v1'),
  general: z.string(),
  show: z.string().optional().describe('What the show is for, how it should feel and how it goes from start to end. Every loop, look, position and cue serves it'),
  models: z.record(z.string(), ModelContext).default({}).describe('Brand and model, as "ssd describe" names them, to what is true for every light of that model'),
  fixtures: z.record(z.string(), FixtureContext).describe('Fixture id to what is true for that one light only'),
  positions: z.record(z.string(), z.string()).describe('Position id to what it looks like in the room'),
  attributeCues: z.record(z.string(), z.string()).default({}).describe('Attribute cue id to what it looks like and when to use it'),
  palette: z.array(z.strictObject({ name, colour, extra })).default([]).describe("The user's own colours"),
  eventColours: z.record(z.string(), colour).optional().describe('Position id, attribute cue id or movement shape to its colour on the timeline of this app. Never a colour of light'),
  fixtureOrder: z.array(z.string()).default([]).describe('Fixture ids in the order the app shows them; any others follow'),
  rooms: z.record(z.string(), Room).optional().describe('Venue id to the room for the 3D view'),
  manualFixtures: z.array(z.strictObject({
    name, dmxStart: z.int().min(1).max(512),
    channels: z.array(z.strictObject({ channel: z.int().min(1).max(512), function: z.string().min(1) })),
  })).describe('DMX maps typed in for fixtures the project file could not describe. Information only: they cannot be controlled.'),
})

const guid = z.string().regex(/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/, 'must be an id from this project')
const Aim = z.strictObject({ fixture: z.string(), pan: percent, tilt: percent })
const Setting = z.strictObject({ fixture: z.string(), attribute: z.string(), value: z.int().min(0).max(255) })
export const VenueLists = z.object({
  positions: z.array(z.strictObject({ id: guid, name, aim: z.array(Aim) })),
  attributeCues: z.array(z.strictObject({ id: guid, name, settings: z.array(Setting) })),
})
const context = z.string().optional().describe('AI Context: what it looks like and when to use it; an empty text removes it')
const eventColour = colour.nullable().optional().describe('Its colour on the timeline of this app, which says what it is for: see "Colours on the timeline" in the soundswitch-project skill. Not a colour of light. null goes back to an automatic one')

/** What an agent or the app may submit in one step. */
export const Changes = z.strictObject({
  positions: z.array(z.strictObject({ id: guid.optional().describe('Leave out to create a new one'), name: newName.optional(), aim: z.array(Aim).optional().describe('Pan and tilt in percent. A new position needs every moving head of each venue it is for; an edit only those that change'), context, colour: eventColour })).optional(),
  attributeCues: z.array(z.strictObject({ id: guid.optional().describe('Leave out to create a new one'), name: newName.optional(), settings: z.array(Setting).optional().describe('The complete list; it replaces the old one'), context, colour: eventColour })).optional(),
  movementColours: z.partialRecord(z.enum(MOVEMENT_SHAPES), colour.nullable()).optional().describe('The same for the shapes of movements'),
  replace: z.record(z.string(), z.string().nullable()).optional().describe('Swap every use of a position or attribute cue (id) for another of the same kind (id or name), or null to remove the uses. Needed before deleting one that is in use'),
  autoloops: z.array(z.strictObject({ ...Autoloop.shape, slot: Autoloop.shape.slot.optional(), bank: z.int().optional().describe('Bank for a new loop, or to move an existing one') })).optional(),
  staticLooks: z.array(z.strictObject({ ...StaticLook.shape, slot: StaticLook.shape.slot.optional() }).describe('In a project with several venues, a new look goes to the venue of its lights')).optional(),
  groups: z.array(z.strictObject({ id: z.string().optional().describe('Leave out to create a new one'), name: newName.optional(), members: z.array(z.string()).min(1).optional().describe('Everything directly in it: ids of fixtures and groups, all of one venue. The complete list; it replaces the old one. What is taken in leaves the group it was in') })).optional().describe('Groups of lights. A group that is left empty has to be deleted in the same file'),
  rename: z.record(z.string(), newName).optional().describe('Loop, look, position, attribute cue or group id to new name'),
  buttonColours: z.record(z.string(), buttonColour.nullable()).optional().describe('Loop or look id to the colour of its button, without sending the whole loop or look; null to stop setting it'),
  buttonModes: z.record(z.string(), buttonMode.nullable()).optional().describe('Static look id to the mode of its button, without sending the whole look; null to stop setting it'),
  contextOn: z.record(z.string(), z.string()).optional().describe('Loop, look, position or attribute cue id, or "show:goal" for the goal of the whole show, to its AI Context, without sending the rest. It replaces the one there is; an empty text removes it'),
  move: z.array(z.strictObject({ loop: z.string(), bank: z.int(), position: z.int().min(1).optional() })).optional().describe('One after the other. To let two loops switch places, move each to the place of the other'),
  moveLooks: z.array(z.strictObject({ look: z.string(), slot: z.int().min(1) })).optional().describe('The new slot of static looks, all at once: only the result has to fit. To let two looks switch places, give each the slot of the other'),
  banks: z.array(z.strictObject({ number: z.int(), name: newName })).optional().describe('Rename banks'),
  delete: z.array(z.string()).optional().describe('Loop, look, position, attribute cue or group ids. The lights of a deleted group stay; its tracks in loops go'),
  learned: z.record(z.string(), z.strictObject({ context: z.string().trim().min(1).optional().describe('True for this one light, such as where it stands. Added as a new line to its AI Context; nothing is replaced'), model: z.string().trim().min(1).optional().describe('True for every light of the same brand and model, such as what a gobo value shows. Added as a new line to the AI Context of the model'), manual: link.optional().describe('Web address of the manual whose DMX map matches the fixture, when the model has none yet'), mount: FixtureContext.shape.mount })).optional()
    .describe('Fixture id to confirmed facts about it, from the user or a manual, so nobody has to ask again'),
  context: AiContext.optional(),
  memory: z.record(z.string(), z.string().trim().min(1).nullable()).optional().describe('Id of what an AI Context is about to the memory of it: the same context in the form that serves agents best, which they then read instead of the text of the user. The id is that of a loop, look, position, attribute cue or fixture, or "general", "show:goal", "model:<brand and model>" or "room:<venue id>", as "ssd describe" shows them. It is stored after every other change here and ends by itself when that text changes. null removes it'),
})

/** By what the context is about: what an agent made of it, and which text it was made from. */
export const Memory = z.record(z.string(), z.strictObject({ text: z.string(), of: z.string() }))
export const MemoryFile = z.strictObject({ schema: z.literal('memory/v1'), memory: Memory })
export type Memory = z.infer<typeof Memory>

export type Autoloop = z.infer<typeof Autoloop>
export type FixtureTrack = z.infer<typeof FixtureTrack>
export type StaticLook = z.infer<typeof StaticLook>
export type LookFixture = StaticLook['fixtures'][number]
export type Banks = z.infer<typeof Banks>
export type AiContext = z.infer<typeof AiContext>
export type Changes = z.input<typeof Changes>
export type VenueLists = z.infer<typeof VenueLists>

export interface Fixture {
  id: string; name: string; profile: string; manufacturer: string
  dmx: { start: number; channels: number }
  capabilities: { colour: 'rgb' | 'wheel' | 'none'; dimmer: boolean; strobe: boolean; position: boolean }
  wheelColours?: { name: string; colour: string }[]
  /** White, amber and UV LEDs. They follow the colour. `name` is what the user or SoundSwitch calls the channel, which can tell that it does something else on this light. */
  colourExtras?: { part: Part; name: string; channel: number }[]
  attributes: { name: string; channel: number }[]
  /** Only in a project with several venues: the one this light stands in. */
  venue?: string
  /** How many parts the light has that this is one of. Two lights on the same DMX address are not parts of one. */
  parts?: number
  /** SoundSwitch's control group, 1 to 4, for switching these lights on and off together by hand. */
  controlGroup?: number
}
/** `tag` is what the ids of its lights, groups and looks have in them. The first venue has none, and a venue keeps its tag whatever happens to the others. */
export interface VenueName { id: string; name: string; lookSlots: number; tag?: string }
/** A group of lights, or a light with several parts. `members` are the fixtures and groups directly in it. */
export interface FixtureGroup { id: string; name: string; venue?: string; members: string[] }
export interface VenueInfo {
  schema: 'venue/v4'
  id: string; name: string
  fixtures: Fixture[]
  positions: VenueLists['positions']
  attributeCues: VenueLists['attributeCues']
  lookSlots: number
  groups?: FixtureGroup[]
  /** Every venue, the main one first, in a project with several. The main one is also what `id` and `name` say. */
  venues?: VenueName[]
}
export interface Project { venue: VenueInfo; context: AiContext; banks: Banks; autoloops: Autoloop[]; staticLooks: StaticLook[]; /** What agents made of the AI Context; see `context.ts`. */ memory?: Memory }

export const jsonSchemas = () => ({
  autoloop: z.toJSONSchema(Autoloop, { io: 'input' }),
  'static-look': z.toJSONSchema(StaticLook, { io: 'input' }),
  banks: z.toJSONSchema(Banks, { io: 'input' }),
  context: z.toJSONSchema(AiContext, { io: 'input' }),
  changes: z.toJSONSchema(Changes, { io: 'input' }),
})
