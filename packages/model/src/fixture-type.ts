/** What kind of light a fixture is. Decides its picture in the app and tells an agent what it is good for. */
export const FIXTURE_TYPES = ['moving-head', 'wash', 'spot', 'led-bar', 'panel', 'strobe', 'blinder', 'derby', 'laser', 'smoke', 'other'] as const
export type FixtureType = (typeof FIXTURE_TYPES)[number]

/** Used until the user picks a type. */
export function guessType(f: { name: string; profile: string; capabilities: { position: boolean; colour: string }; colourExtras?: unknown[] }): FixtureType {
  const n = `${f.name} ${f.profile}`.toLowerCase()
  if (f.capabilities.position) return 'moving-head'
  if (/smoke|fog|haze/.test(n)) return 'smoke'
  if (/kinta|derby/.test(n)) return 'derby'
  if (/laser/.test(n)) return 'laser'
  if (/\bbar\b|strip|batten/.test(n)) return 'led-bar'
  if (/panel|\d+ leds/.test(n)) return 'panel'
  if (/blinder/.test(n)) return 'blinder'
  if (/strobe/.test(n)) return 'strobe'
  return f.capabilities.colour === 'none' && !f.colourExtras?.length ? 'other' : 'wash'
}

/** The name the AI Context of a brand and model is kept under. SoundSwitch says "Unknown" for many fixtures it has no brand for. */
export const modelKey = (f: { manufacturer: string; profile: string }) => { const maker = f.manufacturer.trim(); return !maker || maker === 'Unknown' || f.profile.startsWith(`${maker} `) ? f.profile : `${maker} ${f.profile}` }
