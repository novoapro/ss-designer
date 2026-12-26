# Random patterns

For "random colours", "make it unpredictable", "shuffle these", "something different every bar", or whenever a loop should feel alive without a pattern people can count. You make these yourself, for anything a loop can hold: colours, fades, levels, strobes, positions, movements, cues, and which light does what.

**Good random is chosen, then dealt.** You decide what may happen, where, how often and what never changes. Chance only decides the order. That is the difference between a loop that surprises and one that looks broken.

## Decide first

| Question | If the user did not say |
|---|---|
| **What** varies? | One layer, two at most. The others hold a steady pattern, so there is something to be surprised against |
| **From what?** | A short list: 2 to 4 colours, 2 to 5 positions that belong together, a range of levels. Use exactly what the user listed, nothing else |
| **Where?** | The bars they named. Otherwise the whole loop, or one phrase if the rest works |
| **How often?** | In bars: 1 bar = 4 beats, 1/2 = 2, 1/4 = 1, 1/8 = 0.5, 1/16 = 0.25. Calm: 2 to 8 bars. Groove: 1/2 to 1 bar. Peak: 1/4 bar. Shorter only in bursts |
| **Even or mixed?** | Even reads as a groove, mixed lengths as restless. In a mix, start each step on a multiple of its own length, so changes still land on beats |

## Roll with code, not in your head

A sequence you invent is not random: it repeats itself and avoids what chance would do. Write a small script in a temporary folder, use a **seed**, and put the seed in the loop's AI Context, so "the same but calmer" and "another one" are both possible. This is a start to adapt, not the only form:

```js
// ./ssd run random.mjs > changes.json
let seed = 7
const random = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const pick = (list) => list[Math.floor(random() * list.length)]
/** Deals like cards: everything has its turn before anything comes back, and never the same twice in a row. */
const deck = (list) => { let hand = [], last; return () => { if (!hand.length) { hand = [...list]; for (let i = hand.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [hand[i], hand[j]] = [hand[j], hand[i]] } if (hand.length > 1 && hand[0] === last) hand.push(hand.shift()) } return (last = hand.shift()) } }
/** Cuts beats into steps of these lengths. Every step starts on a multiple of its own length. */
const steps = (from, to, sizes) => { const out = []; for (let at = from; at < to;) { const fits = sizes.filter((s) => (at - from) % s === 0 && at + s <= to), end = Math.min(to, at + (fits.length ? pick(fits) : Math.min(...sizes))); out.push({ from: at, to: end }); at = end } return out }

const LENGTH = 64, LIGHTS = ['fx-1', 'fx-2']

// Colours: fades that join, over steps of 1 or 2 bars, ending where they began.
const colour = deck(['#0030FF', '#8000FF', '#FF00C8']), first = colour()
let now = first
const fades = steps(0, LENGTH, [4, 8]).map((s, i, all) => { const end = i === all.length - 1 ? first : colour(), block = { ...s, start: now, end }; now = end; return block })

// Levels: every beat one light is dealt the hit, at its own strength. The other rests.
const turn = deck(LIGHTS), hits = steps(0, LENGTH, [1]).map((s) => ({ ...s, light: turn(), top: pick([60, 80, 100]) }))
const tracks = LIGHTS.map((fixture) => ({ fixture, intensity: { active: [{ from: 0, to: LENGTH }], points: hits.flatMap((h) => (h.light === fixture ? [{ beat: h.from, percent: h.top }, { beat: h.to, percent: 0 }] : [{ beat: h.from, percent: 0 }, { beat: h.to, percent: 0 }])) } }))

console.log(JSON.stringify({ autoloops: [{ schema: 'autoloop/v1', id: 'dealt-hits', name: 'Dealt Hits', bank: 1, lengthBeats: LENGTH, about: { context: 'The hit lands on a random wash every beat, while the colour drifts. Seed 7.', request: 'random washes', energy: 'high', tags: ['random'], buttonColour: '#8000FF' }, main: { colour: fades }, tracks }] }))
```

## What each layer needs

- **Colours, solid:** `start` and `end` the same. **Joined fades:** each starts on the colour where the last ended. **Separate gradients:** each block is its own pair of colours. **Mixed:** some hold, some fade. When it fills the whole loop, end on the first colour. White, amber and UV can be dealt like any colour: deal pairs of a colour and its extra, and write the extra as `startExtra` and `endExtra`.
- **On a colour wheel** take only colours that `describe` lists for it, and use solid blocks: the wheel cannot fade.
- **Levels:** make each clearly different from the last, by a quarter of the range or more, or it looks like a fault. Hold, glide, or fall like a pulse (sync.md), but one shape per phrase. Two points on one beat make a jump.
- **Strobes:** on `main` they reach every light. To strobe only some, or to deal the burst to another light each time, leave `main` without strobe and put the blocks on their tracks. Speeds can be dealt too, and can change within a burst. Give one step in three or four a burst of up to a beat, not every step.
- **Positions and movements:** positions every 1 to 4 bars, from a family that travels well. Heads can be dealt their own, in the `positions` of their tracks. A movement still ends before the position changes and starts again after the heads arrive.
- **Cues:** deal from looks that are complete in themselves, so none leaves something on from the one before. Never deal smoke: place it by hand, with its OFF cue.
- **Which light:** often the best thing to leave to chance. The rhythm stays steady and only the place is a surprise.

## Keep it a design

- **Keep an anchor**: a steady pulse, one colour that always returns, or a big line at the half where everything turns together.
- **Relate the lights.** Deal once and share it: twins get the same roll, a mirrored one, or take turns from one deck. A separate roll for every light on every layer is noise.
- **Roll several, keep one.** Try 5 to 10 seeds and choose by the sheet: the strongest contrast near the end of a phrase, no long run in one place, a seam that closes. Swapping two steps by hand is fine.
- **It repeats.** The loop plays the same roll every time. For more variety make it longer, or make two or three with different seeds.
- **Count flashes on the worst bar**, not on average, over the whole room. The limit under Energy in SKILL.md holds here too: steps of 1/8 or 1/16 bar pass it at most tempos, so use them for a few beats only, or as fades. AI Context such as "never strobe" and level limits narrow what you deal from.
- **Replacing part of a loop:** leave the rest exactly as it is, and cut what crosses the edge (Changing existing work in SKILL.md).

Then check it like any other loop. "Something changes at bar" may list nearly every bar here, because the user asked for it; the lead, the rest and the seam still have to be there. Tell the user what was left to chance, what was not, and that you can roll again.
