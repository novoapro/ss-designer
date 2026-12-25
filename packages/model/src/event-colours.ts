import type { AiContext } from './schema.ts'

/** What a colour says about a position, attribute cue or movement in this app. The same for every project, so the user and every agent read a timeline alike. */
export const MEANINGS = [
  { name: 'Red', colour: '#FF4D4D', word: 'Peak', means: 'the biggest moments: drops, strobes, hits' },
  { name: 'Orange', colour: '#FF8A3D', word: 'Build', means: 'tension that rises towards a peak' },
  { name: 'Yellow', colour: '#FFD23F', word: 'Accent', means: 'a short highlight within a steady part' },
  { name: 'Green', colour: '#4CD97B', word: 'Groove', means: 'steady motion that keeps a loop going' },
  { name: 'Cyan', colour: '#3FD0E0', word: 'Calm', means: 'soft and slow, for quiet parts' },
  { name: 'Blue', colour: '#5B8CFF', word: 'Base', means: 'the resting state a loop returns to' },
  { name: 'Violet', colour: '#A97BFF', word: 'Texture', means: 'gobos, prisms, patterns and colour effects' },
  { name: 'Pink', colour: '#FF7AC6', word: 'People', means: 'aimed at the crowd, the couple or the stage' },
  { name: 'Grey', colour: '#9AA3AD', word: 'Off', means: 'ends or resets something' },
] as const
export const meaningOf = (colour: string | undefined) => MEANINGS.find((m) => m.colour === colour?.toUpperCase())

/** Without a colour of its own, something gets one of these by its place in the list: only to tell it from its neighbours. Muted, so none looks like one with a meaning. */
const AUTOMATIC = ['#7FA39A', '#B59A7A', '#8C93B8', '#A8A96F', '#B08398', '#6F9DB0', '#9C8BB0', '#8FAE7E', '#B58878', '#7C8FA6', '#A39480', '#88A6A8']
export const automatic = (place: number) => AUTOMATIC[Math.max(0, place) % AUTOMATIC.length]!
/** `id` is that of a position or cue, or the shape of a movement; `list` is all of its kind. */
export const eventColour = (context: Pick<AiContext, 'eventColours'>, id: string, list: readonly string[]) => context.eventColours?.[id] ?? automatic(list.indexOf(id))
