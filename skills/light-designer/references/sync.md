# Making fixtures work together

Recipes in beats. `A`, `B`, `C` are fixtures or groups in the order they stand in the room, as seen from it. If you do not know that order, find it in the room, labels and AI Context, or ask.

## What can differ per fixture

| Layer | Where it lives | To give each fixture its own part |
|---|---|---|
| Intensity | `main`, or a track inside its `active` ranges | Its own points |
| Colour | `main`, or a track | Its own blocks |
| Movement shape | `main`, or a head's track | Its own shape, size, speed, `reverse` |
| Position | `main`, or a head's track inside its `active` ranges | A position already aims **each** head, so first make positions in which the heads differ. Use a track when one head should change at another time, or stay while the others go |
| Attribute cues | `main` only | A cue can hold different values per fixture, or name only one |
| Strobe | `main`, which reaches all, or a track | Its own blocks. To strobe only some, leave `main` without strobe and put it on their tracks |

A fixture without a dimmer, or one running a built-in program, may ignore 0%. Switch it off with its cue.

## Pulse shapes

The shape says more than the speed. `P` is the period in beats.

| Shape | Points for one period | Feels |
|---|---|---|
| **Hit** | 100 at 0, falling to 25 at P, jump to 100 | Punchy, on the kick. The standard dance pulse |
| **Swell** | 20 at 0, rising to 100 at P, jump to 20 | Pulls towards the next beat. Builds |
| **Gate** | 100 from 0 to P/2, 0 from P/2 to P | Hard, mechanical. Techno, short use |
| **Breath** | 40 at 0, 90 at P/2, 40 at P. P = 4 to 16 | Alive but calm |
| **Offbeat** | The hit, moved by half a beat | Hi-hat, disco, house |
| **Backbeat** | Hits on beats 1 and 3 of each bar counted from 0, that is on 2 and 4 as musicians count | Snare, clap |

A hit every beat, 100 to 25%:

```json
[ { "beat": 0, "percent": 100 }, { "beat": 1, "percent": 25 }, { "beat": 1, "percent": 100 }, { "beat": 2, "percent": 25 }, { "beat": 2, "percent": 100 } ]
```

Depth is energy too: 100 to 70% is a groove, 100 to 0% is a blow. Write long patterns with a small script, not by hand, and check the last point.

In this file beats count from 0: beat 0 is the "one", and beats 1 and 3 are the snare.

## Chase: the same thing, shifted

The basis of nearly every good effect: all do the same, each a little later.

**Shift = cycle / number of groups.** Group number `k` (from 0) starts at `k x shift`.

| Groups | 4-beat cycle starts at | 8-beat cycle starts at |
|---|---|---|
| 2 | 0, 2 | 0, 4 |
| 3 | 0, 1, 2, and all or none on 3 | 0, 2, 4, and all or none on 6 |
| 4 | 0, 1, 2, 3 | 0, 2, 4, 6 |
| 8 | 0, 0.5, 1 ... 3.5 | 0, 1, 2 ... 7 |

- Three groups do not fit four beats: use the spare step as a rest or a hit by all, never a 3-beat cycle.
- **Overlap** decides the character. Each off before the next is on: sharp, a runner. Falling while the next rises: a wave, and the room never goes dark.
- **Order** decides the direction: left to right, there and back, centre out (opens, release), outside in (closes, tension), odd against even (drive). For centre out, treat mirrored pairs as one group: with 6 fixtures the order is 3+4, 2+5, 1+6.
- **Keep one direction for a phrase**, then turn it round as the variation.
- **Speed up to build**: an 8-beat cycle, then 4, then 2, then all together on the line. Mind the flash count.
- A shift works on every layer: colour blocks that start 2 beats later per fixture make a colour wave.

Two washes alternating hits, one per beat in the room, for 4 beats. Repeat to the end of the phrase:

```json
"tracks": [
  { "fixture": "A", "intensity": { "active": [ { "from": 0, "to": 4 } ], "points": [ { "beat": 0, "percent": 100 }, { "beat": 1, "percent": 15 }, { "beat": 2, "percent": 15 }, { "beat": 2, "percent": 100 }, { "beat": 3, "percent": 15 }, { "beat": 4, "percent": 15 } ] } },
  { "fixture": "B", "intensity": { "active": [ { "from": 0, "to": 4 } ], "points": [ { "beat": 0, "percent": 15 }, { "beat": 1, "percent": 15 }, { "beat": 1, "percent": 100 }, { "beat": 2, "percent": 15 }, { "beat": 3, "percent": 15 }, { "beat": 3, "percent": 100 }, { "beat": 4, "percent": 15 } ] } }
]
```

## Call and answer

Two groups share a bar or two, and leave each other room.

- **Kick and snare**: washes hit on beats 0 and 2, heads on 1 and 3. When one speaks, the other is at 20% or lower.
- **Sentence and reply**: washes move for 4 beats while heads hold still; then heads sweep for 4 while washes hold. Better at slow tempos.
- **Three and one**: a quiet pattern for 3 bars, the answer in bar 4. The most useful of all: it gives every 4-bar phrase an ending.
- The reply should share the colour, or the shape, of the call. That is what makes it a reply.

## Heads as a pair

`main` movement makes every head draw the same shape in the same direction. For a mirrored pair give each head its own track, one with `reverse`:

```json
"tracks": [
  { "fixture": "A", "movements": [ { "from": 2, "to": 32, "shape": "circle", "speed": { "start": 30, "end": 30 }, "size": { "start": 40, "end": 40 } } ] },
  { "fixture": "B", "movements": [ { "from": 2, "to": 32, "shape": "circle", "reverse": true, "speed": { "start": 30, "end": 30 }, "size": { "start": 40, "end": 40 } } ] }
]
```

- Same speed, size and range on both, or they drift apart. Aim them with a mirrored position (Wide, Crossed).
- `scan-horizontal` with one reversed opens and closes like scissors: the clearest mirror. `scan-vertical` with one reversed is a see-saw. `circle` with one reversed turns inwards or outwards.
- With 4 or more heads, reverse the whole right half, or every second head for a weave.
- `sheet` does not print `reverse` and may call the pair identical: check it with `./ssd show`. Ask the user to check it on the real lights, or in the app's preview.
- **A shape runs at its own speed and is not promised to meet the beat.** Movement that must land on a beat is a change of position. Use shapes for flow between those.
- Let `size` or `speed` grow from `start` to `end` through a phrase: tension without a new event.

**Position, then movement: one after the other.** A shape is drawn around the position, so running it while the position changes blurs both. Going to a new picture at beat 32:

| Beats | Heads |
|---|---|
| 2-31 | Shape around the first position. The movement ends at 31 or earlier |
| 31 | New position. No movement on any head, on `main` or on a track. Dark, if the travel should not be seen |
| 32 | Arrived: the picture stands still, a moment worth seeing |
| 33 | The next movement starts |

Leave at least 1 beat between a position and the movement after it, 2 for a wide swing. At beat 0 the heads may come from another loop, so start the first movement at beat 1 or 2. When positions follow each other every 2 or 4 beats, use no shapes there: the changes are the movement.

**Heads one after the other.** Give each head that should move later its own `positions` for just that stretch: `main` goes to the new picture at beat 32, and head B holds the old one with `active` 32 to 34. When the range ends it follows `main` again, so it travels 2 beats later. No extra positions are needed, however many heads there are. The rule about movements holds for each head by itself: none on it while it travels.

## Hiding and showing changes

- **Moving in the dark**: 0% on the last beat before the line, the new position on that beat, full on the line. Do the same for gobo changes and for colour wheels, which run past other colours on the way.
- **Cover**: while the heads travel dark, give the washes a hit or a swell, so the gap looks meant.
- **Showing it**: a visible sweep is a gesture. Start it one or two beats before the line, so that it *arrives* on the line.
- **Mechanical parts are late, LEDs are not.** Position about a beat, colour wheel, gobo and prism a fraction of one. If they must land together, start the mechanical one earlier, in the dark.
- **Smoke is later still.** It needs a few beats to spread: give the burst 4 to 8 beats before the beams that need it.
- **Hit and hold**: the group that hits stays up while the others are cut. The eye jumps to it: the quickest way to change the lead.

## Passing the lead

Over the last 2 to 4 beats of a phrase the old lead falls to support level, and the new one rises to arrive on the line. One property goes across with it, usually the colour: the washes take the heads' cyan as the heads turn white.

## Building with relationships alone

The same two colours throughout, over 16 bars. This is the "one thing added" form; [artistry.md](artistry.md) has others:

| Bars | Washes | Heads | Room gets |
|---|---|---|---|
| 1-4 | Alternate, 4-beat breath | Rest | Space |
| 5-8 | Alternate, 2-beat hits | Hold still, 40% | A pulse and a second depth |
| 9-12 | Hits on 0 and 2 | Answer on 1 and 3, mirrored slow scan | A conversation |
| 13-15 | Unison, every beat | Unison with them, wide, full | Force |
| 16 | Dark for 2 beats, then a swell | Travel back in the dark | A breath before the repeat |

## Texture with its own clock

Built-in patterns, gobo cycling, laser programs and sound-active modes do not follow the loop.

- Put something that does follow the beat on top of them, at a higher level.
- Start and stop them on phrase lines, so at least their entrance is musical.
- One such texture at a time. Two free clocks look random.
- Shape them with what you control: the fixture's level, or speed cues that step up at each phrase.
- Use matching settings on twins for one wide surface; different speeds only when drifting apart is the idea.
