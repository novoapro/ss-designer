---
name: soundswitch-project
description: Read and change a light show project (autoloops, static looks, positions, attribute cues, banks) in its readable JSON form with the ssd command. Use whenever a task involves inspecting, creating, editing, renaming, moving or deleting autoloops, static looks, positions or attribute cues, or setting button colours or button modes (toggle or press) of loops and looks.
---

# Working on a light show project

The project is a set of readable JSON files with a schema. `ssd` shows them, checks every change against the schema and the fixtures, and saves it. Those files are all you work with: the schema says what can be written, and `ssd describe` says what this project has. Change them only through `ssd`, never by hand.

**What `ssd` shows is the whole project.** Work from that, the user's request, and what you research about the listed fixtures. If something is not in `ssd describe`, it does not exist: create it if it is a cue or position, and do not go looking for an old one. Of the other folders here, open only `manuals/`, for the files `describe` names, and `.claude/`, for these instructions. The rest belongs to the app, and so does everything outside this folder.

To design something new or restyle it, also load the `light-designer` skill (`../light-designer/SKILL.md`).

Run it as `./ssd` in the project folder. `./ssd --help` lists every command. Follow the project's `CLAUDE.md` and `.claude/rules/`, which say what may be changed.

On Windows `./ssd` works the same in PowerShell and Git Bash. In PowerShell, leave double quotes out of a request, and write changes files with your file tool: `>` and pipes can damage letters such as é, so never apply what they wrote.

## Steps

1. `ssd describe`: fixtures and what each can do, positions, attribute cues, banks, free slots, the room with where everything in it is, and the user's AI Context. Always start here. If there is no `./ssd` where you are, ask the user to open the project in the app and start you with the command shown there under Work with Claude.
   Then `ssd plan`: the show as a whole. Its goal, what each loop and look does for it, the positions and cues by role with their purpose, and what is missing.
2. `ssd list [text]` and `ssd show <id>`: read what exists, with the AI Context of each. If there are loops, look at one before writing your first.
3. `ssd begin "<the user's request>"`: starts a change set. Once per request.
4. Write a changes file in a temporary folder and run `ssd apply <file>`. It is all or nothing. On `ERROR`, fix what it names and apply again; `allowed:` lists valid values. Read every `WARNING` and fix it unless it is intended.
5. `ssd sheet <loop id>` shows what every fixture does in each bar, venue by venue. Read it for every loop you made or changed.
6. `ssd diff`: it names the beats that changed; confirm that only what was asked for changed. `ssd undo` reverts the whole change set.
7. Tell the user what changed, in plain words. Your work ends with the project saved here. Getting it into SoundSwitch is the user's step, with Export in the app: do not do it, check it or plan around it. If they ask you to, point them there.

## What `apply` asks of you

A show is only one show if everything in it has a reason. `apply` therefore gives an `ERROR` when:

- you add a loop or look and **the show has no goal** (`contextOn` with the id `show:goal`);
- a **new loop or look** has no `about.context`, or a new loop no `about.energy` (`low`, `mid`, `high`, `peak`);
- a **new position or cue** has no `context`, or no `colour` with a meaning from the table below;
- something you make or change **starts to use a position or cue without AI Context**. Give it one with `contextOn`, from its name, its values and where the beams land, or ask the user.

It gives a `WARNING` when a new position or cue is used by nothing, or a new loop leaves out the movement, strobe or smoke its energy calls for. All of it may be in one file. Write the real reason: a line that only gets past the check helps nobody.

## Changes file

Every key is optional. `ssd schema changes` prints the full schema.

```json
{
  "autoloops": [ { ...loop, "bank": 1 } ],
  "staticLooks": [ { ...look } ],
  "positions": [ { "name": "Balcony", "aim": [ { "fixture": "fx-31", "pan": 30, "tilt": 70 } ], "context": "Over the crowd", "colour": "#FF7AC6" } ],
  "attributeCues": [ { "name": "MH - Star Prism", "settings": [ { "fixture": "fx-31", "attribute": "Gobo", "value": 86 } ], "context": "For big moments", "colour": "#A97BFF" } ],
  "movementColours": { "circle": "#4CD97B" },
  "replace": { "<old position or cue id>": "<new id or name, or null>" },
  "learned": { "fx-31": { "model": "Gobo: 0 open, 86 star (told by the user)", "context": "Left of the booth", "mount": "hanging" } },
  "rename": { "loop-004": "New name" },
  "buttonColours": { "loop-004": "#FF00FF", "look-007": "#FFFFFF" },
  "buttonModes": { "look-007": "press" },
  "contextOn": { "show:goal": "A winter wedding. Elegant until the first dance, then a party that peaks at midnight", "loop-004": "Slow and warm for the first dance. The heads lead, the washes only breathe" },
  "move": [ { "loop": "loop-004", "bank": 2, "position": 1 } ],
  "moveLooks": [ { "look": "look-007", "slot": 33 } ],
  "banks": [ { "number": 2, "name": "Party" } ],
  "delete": [ "look-007" ]
}
```

- **Create:** choose a new id (lowercase words with hyphens) and omit `slot`. A new loop needs `bank`.
- **Edit:** `ssd show <id>`, change only what is needed, and send the **whole** loop or look back with the same id. Anything you leave out is removed. Keep `slot` as shown; leave out `bank` unless the loop should move. Keep `about` as it is unless the idea of the loop changed; then bring its `context` up to date.
- **AI Context:** every loop, look, position and cue can have it: what it is for, for the user and for the next agent. See AI Context below.
- **Button colour:** every loop and look has a button in SoundSwitch and on the user's MIDI controller. **Give each one you create** a `buttonColour` in its `about`; the `light-designer` skill says how to choose it. For ones that exist, use `buttonColours` above, which needs no resending, and only when the user asks. It changes no lights. Black is refused, because SoundSwitch takes it as "no colour". `list` shows the colour each button has now. One you set none for keeps it.
- **Button mode, static looks only:** `toggle` switches the look on and, pressed again, off; `press` shows it only while the button is held. **Give each look you create** a `buttonMode` in its `about`; the `light-designer` skill says which. For ones that exist, use `buttonModes` above, only when the user asks. `list` shows the mode each look has now, last on its line. Without a `buttonMode`, a button keeps that; a new look starts as `press`. When you turn a look into a different one, choose its mode, colour and the rest of `about` again. If the user says a button works wrongly but its mode here is already right, change nothing: tell them so, and that SoundSwitch gets it when they use Export in the app. Autoloops have no mode.
- **Rename, move, delete:** use the keys above; do not resend the content. `rename` and `delete` also take position and cue ids.
- A bank holds 32 loops. If it is full, tell the user and ask what should make room. Never delete to make room on your own. One changes file can swap loops between full banks: only the final result has to fit.
- **Sort looks:** `moveLooks` gives looks a new slot, all at once, so two looks switch places when each gets the slot of the other. `list` shows the slots. Only when the user asks: they know their pads by place.
- **`learned`** adds a line to the AI Context, and can record how a head is mounted. Use `model` for what is true for every light of the same brand and model, such as what a channel's values do: give it once, on any one of them. Use `context` for what is true only for that light, such as where it stands or a fault. Use it for confirmed facts only: what the user told you, or a DMX chart that matches the fixture. It never replaces what is there. `manual` records the web address of a manual whose DMX map matches, if the model has none.
- **`context`** replaces **all** AI Context and settings of the project's lights and room, so use it only for what `learned` cannot do, such as the setup of a moving head, and only when the user asked for that correction. Read `project/context.json` right before, change only those fields in a copy, send the whole object as `context`, and check with `ssd diff` that nothing else changed. `ssd schema context` lists the fields.
- **`memory`** keeps, renews or removes (`null`) your own version of a long AI Context. See Memory below.
- **What a light looks like**, for the pictures and the 3D view of the app, is in `context` too and changes no real light. `models.<model>.body` is its build: size, beam angle, LEDs on the front. `models.<model>.channels` says what the values of a channel do (`does` and `ranges`, by the attribute's name); `describe` prints it under the model, and it counts as much as the DMX map. `fixtures.<id>.place` and `rooms.<venue id>` say where lights and things stand, in metres. A truss or T-stand there carries the lights in its `holds`, left to right, where two can share a spot (`shares`), one above the other; `describe` prints this with each light, and the order is useful for chases. When the user asks you to fill these in from a manual, use `context` as above, and leave out what the manual does not say.

## Positions and attribute cues

These are shared building blocks: changing one changes every loop and look that uses it.

- **Create:** leave out `id`. A loop or look in the same file can use the new one by its exact name. Create the ones a design needs, unless `describe` already lists one that does the job.
- **Edit:** give the `id` and only what changes. For a position, list only the heads that move. For a cue, `settings` is the complete new list.
- **Delete:** one that is in use is refused until `replace` says what takes its place (`null` removes those events).
- **Position:** pan and tilt in percent of the motor's range, for every moving head. `describe` turns them into an estimated direction, which depends on how each head is mounted (hanging or standing); treat it as unconfirmed where it says so. Get values from `ssd aim`, which turns a direction as seen from the room into pan and tilt: `ssd aim all=0/-30`, or per head `ssd aim fx-1=-25/15 fx-2=25/15`. It prints an `aim` list to paste.
- **When the room is modelled, aim at what is in it:** `ssd aim all=@crowd`, `ssd aim fx-1=@booth:left fx-2=@booth:right` (parts: `:left`, `:right`, `:front`, `:back`, `:top`), or a point in metres, `fx-1=@1.5,4,0`. Every head gets values of its own from where it stands. It says when something is in the way. See The room below. Either way, tell the user to check it on the real lights: the model is only as exact as what they entered.
- **When the user says the directions or pictures of a head are wrong, but the real lights are right**, leave the positions alone: the setup of the head is wrong. It is in the settings of the fixture: `mount`, `frontPan` (the pan percent that faces the room), `panRange` and `tiltRange` in degrees (540 and 270 are assumed when missing, and `describe` does not say so), and `panReversed`.
  - Find the cause by comparing the names and AI Context of the positions with the directions in `describe`. Matching heads that share the same pan in positions where both point one way face the same way, so their `frontPan` should be equal. Floor positions that read as "up" suggest a `tiltRange` that is too large. "Wide" that crosses and "Cross" that opens suggest that left and right are swapped in the names of the heads: ask which one is on which side, seen from the room.
  - Take the ranges from the manual for the model, never from a similar light.
  - Correct it with `context` (above), or point the user to **The picture points the wrong way?** on the Venue page of the app. Then read the directions in `describe` again. It moves no light, but changes what `ssd aim` gives from now on.
- **Attribute cue:** raw 0-255 values. What a number does depends on the fixture. Look in the AI Context of its model and of the fixture, and in existing cues, then in the DMX map or manual the user gave for the model (`describe` shows them), then in its DMX chart on the web. The channels of a map must match the ones in `describe`. If none has it, ask the user and wait. Never use a guessed value. Save the answer with `learned`. A cue that switches something on needs a partner that switches it off.
- Read their AI Context before choosing one. If existing ones have none, their name and values are all you know.

## The room

The user can model the space in the app (**Live show**, **Arrange the room**). `describe` then prints THE ROOM, always up to date: its size and AI Context, the lights grouped by the truss or T-stand they are on (in order, with which is above which) or on their own, the other things, how all of these stand relative to each other, and from each moving head the turn, height and distance to every thing. All in metres and as seen from the audience: x to the right of the middle, y from the back wall towards the audience, z up. Behind each position it says what the beam lands on.

- **Design positions from it.** Choose what a head should reach and get the values with `ssd aim ...=@...`. A name such as "Balcony" or "Bar" should match a thing or a point there.
- **Read the distances.** A near target gives a small, bright spot and a far one a wide, dim one. Two heads at different distances from the same target differ in both, and in how fast a movement of the same size crosses it.
- **Mind what is in between and beyond.** A target that is behind something will stay dark, and a beam that misses goes on to what is behind it: keep people, screens and mirrors in mind. `@crowd` aims at the chest; anything at the height of the eyes that lingers is glare.
- **Follow the AI Context of the room and of the things in it**, such as "keep beams off the mirror". It outranks what the numbers would allow.
- Lights marked "(assumed)" have not been placed by the user, and "not modelled yet" means you know no distances: use directions, and ask where things are if the design depends on it. Suggest modelling the room once, when it would help; do not insist.
- The room belongs to the user. Change it only when they ask, with `context`.

## AI Context: what each one is for

AI Context is where the next round of changes starts. It is kept with the project only and never reaches SoundSwitch, so write it for whoever works on this next.

- **Where:** `about.context` in a loop or look, `context` on a position or cue. `list` and `describe` show them at the end of the line, `show` in full. For one that exists, `contextOn` sets it without resending the rest, and takes the id of any of the four, or `show:goal` for the goal of the whole show.
- **Before you change something, read its AI Context** and take it as the goal, unless the user now says otherwise. If it has none, work out the goal from the name, `about` and the content.
- **Write it for everything you create**, in 2 to 4 plain sentences: the goal (which moment, how it should feel), the idea that carries it (who leads, what is held back), and what must stay when it is changed. For a position or cue: what it looks like, when to use it, and the cue that ends it. Do not list events, beats or values: those can be read from the content. `request` is what the user asked for, the context is what you made of it.
- **After a change, bring it up to date** when the goal or idea changed, and add what the user told you about it ("too busy for dinner"), as that is worth the most next time. Send the complete text, since it replaces the old one. Keep what the user wrote that still holds. Leaving `context` out keeps the old one; an empty text removes it.
- Do not add AI Context to things the request is not about, unless the user asks for it. A position or cue you use is part of the request.

### Memory: a long context, made short for agents

The user writes in their own way, and a long text is read by every agent, every time. When you have worked with one, you can keep a **memory** of it: the same in the form that serves the next agent best. From then on `describe`, `list`, `show` and `sheet` give the memory, marked as such, instead of the text. The user still sees and edits their own text, and can view and reset your memory in the app.

- **Only where it saves something.** Most AI Context is short and clear, and needs none. `describe` ends with a list of long ones without a memory. Make one for those you had to read closely for this request, not for all of them.
- **Work from the original**, with `ssd context <id>`, never from an older memory. Without an id it lists everything that has AI Context.
- **Lose nothing that matters:** every fact, value, limit, "never" and "only when", and who said it when it says so. Drop repetition, politeness and what any agent knows. Add nothing: no guesses, no ideas of your own, no facts from elsewhere. New facts go into the context itself, with `learned` or `contextOn`.
- **Write it as short lines, one fact each**, in the words the project uses for its channels and things. If it would not come out clearly shorter, or something is unclear or contradicts itself, make none and ask the user.
- **Save it** in the same change set: `"memory": { "model:Chauvet Kinta FX ILS": "Laser: 10-49 red\n..." }`. The id is that of a loop, look, position, cue or fixture, or `show:goal`, `general`, `model:<brand and model>` or `room:<venue id>`, as `describe` prints them.
- **For a room**, it covers the text on the room and on all things in it. Leave out places and distances: `describe` always gives the current ones.
- **It ends by itself when the text changes**, whoever changes it, also with your own `learned` or `contextOn`. A `memory` in the same file is stored after those, so write it for the new text.
- If the user says an agent misunderstood something, compare the two with `ssd context <id>`. A wrong memory is removed with `null`, or replaced.

## Colours on the timeline

In the app, the user reads a loop by shape and colour: a pin is a position, a hexagon an attribute cue, a capsule a movement, stripes a strobe. Each position, cue and movement shape has one colour, the same in every loop, and **the colour says what it is for**. It is kept with the AI Context, never reaches SoundSwitch, and is neither a colour of light nor a button colour.

| Colour | Means | Use it for |
|---|---|---|
| Red `#FF4D4D` | Peak | the biggest moments: drops, strobes, hits |
| Orange `#FF8A3D` | Build | tension that rises towards a peak |
| Yellow `#FFD23F` | Accent | a short highlight within a steady part |
| Green `#4CD97B` | Groove | steady motion that keeps a loop going |
| Cyan `#3FD0E0` | Calm | soft and slow, for quiet parts |
| Blue `#5B8CFF` | Base | the resting state a loop returns to |
| Violet `#A97BFF` | Texture | gobos, prisms, patterns and colour effects |
| Pink `#FF7AC6` | People | aimed at the crowd, the couple or the stage |
| Grey `#9AA3AD` | Off | ends or resets something |

- **Give every position and cue you create** a `colour` from this table, by its job in the show and not by the light it makes: a red gobo is still texture. When two fit, take the one that says when to use it. The cue that switches something off is grey, whatever it ends.
- **Read them as intent.** `describe` shows them as `{timeline #FF4D4D Peak}`. One without it has none yet: the app shows an automatic, muted colour that means nothing. Use the exact values above, as another colour has no meaning to anyone.
- For ones that exist, set `colour` with only the `id`, or `movementColours` for shapes, when the user asks for it. `null` goes back to automatic. Never change one the user chose unless they ask.
- **Codes:** the user sees every position and cue as a code of three characters, such as D7K, on the timeline and in the lists. It belongs to the position or cue, not to one event: it is the same in every loop and wherever it is used. `describe` prints it after the id, and `ssd show D7K` finds what it stands for. When the user names a code, look it up there. In your answers give the name with the code and the bar: "Balcony (D7K) at bar 5". In a changes file use the id, never the code. Movements and strobes have no code: name them by shape or speed, and bar.

## Autoloop

```json
{
  "schema": "autoloop/v1", "id": "gold-pulse", "name": "Gold Pulse", "bank": 1, "lengthBeats": 64,
  "about": { "context": "Elegant gold for the hour before midnight: rich, never frantic. The washes pulse, one head answers in white from the middle on. Keep it free of other colours.", "request": "elegant gold", "energy": "mid", "tags": ["nye"], "buttonColour": "#FFB000" },
  "main": {
    "intensity": [ { "beat": 0, "percent": 100 }, { "beat": 2, "percent": 40 }, { "beat": 4, "percent": 100 } ],
    "colour": [ { "from": 0, "to": 32, "start": "#FFD700", "end": "#FF9000" }, { "from": 32, "to": 64, "start": "#FF9000", "end": "#FFD700" } ],
    "strobe": [ { "from": 62, "to": 64, "start": 80, "end": 80 } ],
    "positions": [ { "beat": 0, "position": "<position id>" } ],
    "movements": [ { "from": 2, "to": 64, "shape": "circle", "speed": { "start": 40, "end": 40 }, "size": { "start": 50, "end": 50 } } ],
    "cues": [ { "beat": 0, "cue": "<attribute cue id>" } ]
  },
  "tracks": [
    { "fixture": "fx-31", "colour": [ { "from": 0, "to": 64, "start": "#FFFFFF", "end": "#FFFFFF" } ],
      "intensity": { "active": [ { "from": 32, "to": 64 } ], "points": [ { "beat": 32, "percent": 100 }, { "beat": 64, "percent": 60 } ] } }
  ]
}
```

- `lengthBeats` is 32, 64, 128, 256 or 512 (8, 16, 32, 64 or 128 bars). Use 64 unless the request suggests otherwise. Lengthening an existing loop leaves the new part empty until you fill it; when shortening, remove what no longer fits. It follows the music's tempo, so think in beats, never seconds. Beat 0 is the first beat; bar N starts at beat (N-1)*4.
- **`main` drives every fixture**, including the laser and the light on an LED smoke machine. To keep one dark, give it a track that is active for the whole loop with points at 0 percent. A fixture in `tracks` overrides it: colour, strobe and movement wherever it has a block, intensity and positions only inside their `active` ranges. Everywhere else it follows `main` (or its group's track first), so write only what differs: never copy the pattern of `main` into tracks, and leave out a track that would do the same.
- **Intensity ramps** from point to point. For a sudden change put two points on the same beat: `{"beat":4,"percent":0},{"beat":4,"percent":100}`. For a steady level, one point at 0 and one at the end.
- **Colour** fades from `start` to `end`; repeat the colour for a solid block. Blocks must be in time order and not overlap.
- **White, amber and UV** are LEDs that some lights have next to red, green and blue. `describe` lists them under `can do` ("white with the colour"). They belong to the colour: add `startExtra` and `endExtra` to a block, or `colourExtra` to a light in a look, with `white`, `amber` and `uv` from 0 to 255: `{ "from": 0, "to": 16, "start": "#FF0000", "end": "#000000", "startExtra": { "white": 120 }, "endExtra": { "uv": 255 } }`.
  - One that is left out is off. They fade, and follow intensity, like the rest of the colour. For only the LED, use `#000000` with it: UV alone is `#000000` with `{ "uv": 255 }`.
  - `#FFFFFF` is red, green and blue mixed, not the white LED. A light without the LED ignores the value, so a block on `main` with `#000000` and only `uv` leaves every other light dark. Put it on the tracks of the lights that have it.
  - **Read the channel name in `describe`.** SoundSwitch goes by the kind of channel, and a profile can use the white channel for something else: "white with the colour (channel 8, "Laser Strobe")" means that white in the colour drives the laser's strobe. Give such a light a colour track of its own without white.
  - These channels are also listed as attributes. In a loop, set them with the colour: SoundSwitch's playback takes them from there.
- **Strobe** on `main` reaches every fixture. In a track, `"strobe"` takes the same blocks and replaces it there for that light or group. A block cannot switch the main strobe off, so to strobe only some lights, leave it off `main`. `start` and `end` are the speed in percent; different values make it speed up or slow down. Every light makes its own rate of that: as a guide, 100 is about 20 flashes a second, so anything above 15 is more than 3 a second.
- **Attribute cues** exist only on `main`. A cue reaches the fixtures `describe` lists for it and stays in force until another cue changes the same attribute, so set a starting state at beat 0 and end smoke with its OFF cue.
- **Positions** on `main` move all moving heads. A head or a group can have its own in its track, which count only inside `active`: `"positions": { "active": [ { "from": 32, "to": 48 } ], "points": [ { "beat": 32, "position": "<position id>" } ] }`. Put a point at the start of every range; after it the head goes back to `main`. **Movements** draw a shape around the current position, so set a position first. **Never let a movement run while the position changes**: end it on or before that beat, and start the next one at least 1 beat after it, once the heads have arrived. At beat 0 as well. They go on `main` for all heads, or in the track of one head, which then overrides `main`. `"reverse": true` draws the shape the other way round: give it to one head of a pair to mirror them. Shapes: circle, scan-horizontal, scan-vertical, oval-horizontal, oval-vertical, figure-8-horizontal, figure-8-vertical, square, triple-8-horizontal, triple-8-vertical.
- Some existing loops have events just past the end. Leave them as they are unless asked.
- **The loop repeats**: make the last beat lead back into beat 0. End `main.intensity` with a point at `lengthBeats` on the level of the first point, and the last colour fade on the first colour. A big step there is only right as one of the loop's own hits, or after a cut to dark in the last bar. `validate` warns about any other; fix those in every loop you make or change.

## Several venues, and groups of lights

Most projects have one venue and no groups; `describe` then does not mention them, and this section does not matter.

- **Venues.** One project can hold the rigs of several places. `describe` lists them under VENUES and says for each light which one it is in. Only the lights of one venue are ever used at the same time.
  - **Loops are shared:** the same loop plays in every venue. `main` drives the lights of whichever venue is in use, and `tracks` holds the lights of all of them side by side. When you edit a loop for one venue, keep the tracks of the others exactly as `show` gives them. `sheet` shows what the loop does in each venue; read every part that you touched, including `main`, which touches all.
  - **Static looks belong to one venue** and use only its lights. Give a new one its `venue`, by name; it can be left out when `fixtures` names lights, as those say it. Each venue has its own slots.
  - **Positions and attribute cues are shared by name, with values for the lights of each venue.** A new position needs an `aim` for every moving head of each venue it is for, and `apply` refuses it otherwise. In a venue it has no `aim` for at all, the heads stay where they are. Editing a position changes only the heads you list. A cue's `settings` is the complete list for all venues, so keep the entries of the others. `ssd aim all=0/-30 --venue <name>` aims the heads of one venue.
  - If the request does not say which venue it is for, and it matters, ask.
- **Groups.** `describe` lists them under GROUPS. A group can hold lights and other groups. In a loop, `tracks` takes a group's id in `fixture`, just like a light's: `{ "fixture": "gr-2", "colour": [ ... ] }`. A light follows its own track first, then its group, then the group around that, then `main`; colour, strobe, movements, and intensity and positions inside `active`, are each looked up separately. Use a group's track when its lights do the same, and tracks of single lights for what differs. A static look, position or cue names single lights, never a group.
- **A light that can do "only its attributes"**, such as an on/off smoke machine, has nothing to put on a track, and the app shows no track for it, also inside a group. Switch it with attribute cues on `main`.
- **Changing groups**, only when the user asks for it: `"groups": [{ "name": "Front", "members": ["fx-10", "fx-13"] }]` makes one, and its name works as `fixture` in loops of the same file. With an `id` it changes that group: `name`, `members` or both. `members` is the complete list, lights and groups of one venue. What is taken in leaves the group it was in, and a group that ends up empty has to be listed under `delete` as well.
- Deleting a group keeps its lights but takes its tracks out of every loop. Say how many loops that affects before you do it. Moving a light to another group also changes what it follows in every loop that has a track for either group.
- The parts of one light stay together. The whole light can go into a group.
- Venues are made in SoundSwitch and are read-only here. If a design would be easier with a group that is not there, use one track per light, or suggest the group.

## Static look

```json
{ "schema": "static-look/v1", "id": "warm-dinner", "name": "Warm Dinner", "about": { "context": "Warm light for dinner and speeches. Faces stay visible and nothing moves.", "buttonColour": "#FF8000", "buttonMode": "toggle" },
  "fixtures": [
    { "fixture": "fx-51", "intensity": 60, "colour": "#FFB060" },
    { "fixture": "fx-31", "intensity": 40, "colour": "#FFA500", "position": "<position id>", "attributes": { "Gobo": 0 } } ] }
```

A look only sets what it lists; everything else keeps running. `strobe` is 0-100 percent. `attributes` are raw 0-255 values. Find out what they do in the same way as for attribute cues.

SoundSwitch shows looks in 4 banks of 32: slots 1-32 are bank 1, 33-64 bank 2, 65-96 bank 3, 97-128 bank 4. A new look takes the first free slot; give a `slot` only to put it in a certain bank. `describe` says how many are free. Projects from before SoundSwitch 2.11 have bank 1 only. Fades, movement effects and the names of look banks can only be set in SoundSwitch.

## Limits

- A look listed as "(empty)" does nothing. Ignore it unless the user asks for it.
- Fixtures, venues and the DMX patch are read-only. If a request needs a fixture that is not there, say so and offer the closest thing the rig can do. Never invent an id.
- If `describe` shows a fixture as "information only", its DMX map was typed in by hand and it cannot be controlled.
- The AI Context of fixtures, the room and the venue in `describe` comes from the user, also where a memory stands for it. Follow it.
- **`max 60%` and `DO NOT STROBE`** in `describe` are limits the user set. `apply` does not warn when `main` takes a light above its maximum: give that light its own intensity track that stays below it. For a light that must not strobe, leave strobe off `main` and put it on the tracks of the others.
- **`control group`** in `describe` is SoundSwitch's own switch for turning lights on and off by hand. It is information only: a track cannot use it. Tracks take the ids under GROUPS.
