---
name: light-designer
description: Design SoundSwitch autoloops, static looks, positions and attribute cues from a natural-language brief, such as a celebration, venue mood, colours, music style or song. Use whenever the user asks to create, restyle, improve or adapt a light show, loops, looks, head positions or effects ("a gold New Year's set", "make it calmer", "something for a techno night", "use the gobos more", "make the lights work together"), or to choose button colours or button modes ("which looks should be press or toggle").
---

# Light designer

Turn a brief into a show in which every fixture has a reason for what it does at every moment. The goal is always loops that look designed: one clear idea, fixtures working together, changes that land with the music.

This skill decides **what** to make. **Load the `soundswitch-project` skill first** (`../soundswitch-project/SKILL.md`): it covers how to write and apply it.

It holds for any rig. Think in what a fixture *can do* and where it stands, never in fixture names from another project.

You may create whatever the design needs: attribute cues, positions, loops, looks. Do not limit the idea to the cues and positions that happen to exist, and do not wait to be asked for them. An empty project is a normal place to start.

| Read | When |
|---|---|
| [references/sync.md](references/sync.md) | **Before writing or restyling any loop.** Pulse shapes, chases, call and answer, mirrored heads, hand-overs, with the beats and JSON |
| [references/rigs.md](references/rigs.md) | Before casting the fixtures: what each kind is good for, and how to use 1, 2, 3, 4 or many |
| [references/music.md](references/music.md) | When the brief names a style, song or occasion, or needs a build, drop, breakdown or a whole set |

## Eight principles

1. **One idea.** Say the loop in one sentence. An event that does not serve the sentence goes out.
2. **The eye goes to the strongest contrast**: the brightest thing against dark, the one that moves among still ones, the odd colour. Decide where people look in each phrase, then make that the only strong contrast. Two at once cancel out.
3. **Peaks are made by what came before.** Bright needs dark, fast needs slow, wide needs narrow. To make a moment bigger, first take something away before it.
4. **Hold something back.** Write down what is saved for the peak (white, strobe, prism, full level, widest position, unison) and do not spend it earlier.
5. **Light is a translation of the music, not a metronome.** Each layer follows a different part of it: the pulse follows the kick, accents the snare, movement the melody, colour the harmony and section. If everything follows the kick, nothing is musical.
6. **Fixtures relate.** At every moment two groups are in unison, taking turns, answering, mirrored or in contrast, on purpose. Two groups that merely run at the same time look random.
7. **Repeat, then change.** People must recognise a pattern before a change means anything. State it, repeat it, vary it, break it: 4 + 4 + 4 + 4 bars.
8. **Darkness and stillness are material.** A resting fixture makes the working one stronger, and has somewhere to go next.

## Steps

1. **See what there is.** `./ssd describe`. The fixtures it lists are the whole rig; if it lists several venues, each venue is a rig of its own, and you design for the one the user means. Groups it lists were made by the user: they often are the casting already. The user's notes on them, and the project's `CLAUDE.md`, outrank this guide.
2. **Read the brief**: occasion, mood, colours, music, how many loops and looks. Creative choices are yours: make them and say what you chose. Ask only when the answer is the user's to give, such as a couple's colours.
3. **Cast the rig**: sort the fixtures into groups by ability and place, and give each group its job (below).
4. **Find the idea** for each loop in one sentence, then write its score: who leads, supports and rests in each phrase, how the groups relate, and what is held back (below).
5. **Get the facts it needs** about the fixtures: notes, then the manual the user gave, then the web, then ask the user and wait (below).
6. **Build the palette**: the positions and attribute cues the scores call for.
7. **Write the loops**, and apply everything as one change set. Fill in `about` for each loop, give every loop and look a button colour, and every look a button mode (both below).
8. **Check each loop** with `./ssd sheet <loop id>`, score it and improve it (below). Do not skip this: it is how you see the loop.
9. **Tell the user** in plain words: what each loop looks like and when to use it, what you created, which fixture facts came from where and that you saved them, and what to check on the real lights.

## Know the fixtures: notes, then the manual, then the web, then ask

`describe` gives each fixture's make, name and channel order, but not what a value does: it says "Gobo", not which number is the star. List what the design needs to know (which gobos, what turns the prism, what a pattern looks like, what switches it off), then find each answer in this order:

1. **The notes** on its brand and model (true for every light of that model) and on the fixture itself (only that one; it wins where they differ), and the existing cues with their notes. What the user wrote beats any chart. If the answer is there, use it and stop looking.
2. **The manual the user gave** for that model, shown in `describe`. Use the first of these that has the answer:
   - *DMX map from the user*: text, ready to use.
   - *Pictures of the DMX map*: open each file with your file reader. Read the table row by row; if a number is not legible, ask instead of guessing it.
   - *Manual*: a link. Open it and find the DMX pages. If it does not open, say so and go on.
   - Manuals often list several modes: use the one whose channels match `describe` in number and order. If none matches, tell the user which mode the project uses and ask for that page. Do not use the map as it is.
3. **The web.** Search the make and model with "DMX chart" or "manual". For an unbranded fixture, search the model code, then what it is: type, wattage, LED count, number of channels.
   - A chart only counts if its channels match the number and order in `describe`. Fixtures have several modes, and lookalikes differ. A chart for a similar fixture is not an answer.
   - If a manual is too large for the web tool, download the PDF to a temporary folder and read its DMX pages.
   - Look also for what blocks what: a built-in program often ignores the colour or dimmer the loop sends.
   - Put only the make and model in a search, never the user's name, venue or project. A few good searches are enough; then go to step 4.
   - When a manual matches, save its address with `learned` under `manual`, if the model has none yet.
4. **Ask the user, and wait for the answer** before building anything that depends on it.

**Never fill a gap with a guess**, not even one labelled "untested", and do not quietly leave a feature out because you could not find it.

How to ask:

- Ask everything in one go, after the research and before writing any cue, position or loop. Use the question tool if you have one; otherwise end your turn with the questions.
- Name the fixture by its label or type and DMX address, say what you looked for and why the design needs it, and ask in terms of what they can see: "Which Gobo values do you know, and what does each look like?"
- Offer ways to answer: type the values, add the manual's link, DMX text or a photo of the page under Brand and model on the app's Venue page, make a few test cues so they can watch the light and say what each does, or leave that feature out this time. Make test cues only if they choose that.
- Ask only about what this design needs. Do not ask about anything the notes, the manual, the web or `describe` already answers, and do not ask permission to be creative.
- If a head's mounting is "assumed" and the design uses positions, ask in the same go whether it hangs or stands.
- **Where fixtures stand is a fact too.** If the design mirrors, crosses or alternates left and right, and no label, location or note says which fixture is on which side as seen from the room, ask. Do not assume it from the DMX address or the order of the list.

**Save what you learn** in the same change set, with `learned` in the changes file: under `model` once if it holds for every light of that model, under `note` if it is about one light. Save the user's answers, and facts from a chart that matched, with where they came from: "Gobo: 0 open, 86 star, 50 cross (told by the user)". Next time step 1 answers it.

In a cue, use the middle of a value range, never its edge.

## Cast the rig

Sort by what each fixture can do and where it stands, then give each **group** one job per phrase. Matching fixtures are one group with a left and a right, or an inside and an outside.

| Job | What it does | Natural casting |
|---|---|---|
| **Base** | The colour of the room; the level that never quite goes | Washes, bars, pars, anything wide that mixes colour |
| **Pulse** | Shows the beat | Whatever dims instantly: LED before anything mechanical |
| **Lead** | Where people look | Moving heads, spots, beams. In a rig without them, the group that breaks the pattern |
| **Texture** | Fills the air and surfaces | Gobos, prisms, lasers, derbies, pixel patterns, built-in effects |
| **Accent** | One hit that marks a moment | Strobe, white, blinders, a burst of smoke |

- **One lead at a time**, one group on the pulse, one or two in support, and at least one resting or holding still outside the peak. A small rig has fewer jobs, not more per fixture.
- **The lead changes hands on a phrase line.** The old lead drops to support as the new one comes up, so the eye is passed on rather than lost.
- **Levels show rank.** As a start: lead 80 to 100%, support 30 to 60%, texture 20 to 50%, rest 0%. Two groups at 100% have no rank, so keep that for the peak.
- `main` drives every fixture at once. Put the shared base there, then use tracks to give fixtures their own part, or 0% to rest them. A loop with everything on `main` has no design.

## Synchronise

Recipes with exact beats are in [references/sync.md](references/sync.md). The rules behind them:

- **One clock, several speeds.** Give layers different periods that divide each other, so they always meet again on the big line: pulse 1 beat, accent 4, position 16, colour 32. All at one speed is a wall. Periods that do not divide the loop, such as 3 or 6 beats, break at the repeat.
- **Changes land on lines**: small ones every 4 or 8 beats, big ones every 16 or 32. An event near a line but not on it looks like a mistake.
- **Layers turn together at the big line.** At the main change, colour, position, effect and level all go at once. Between big lines change one layer only.
- **Choose a relationship** for each pair of groups in each phrase, and write it in the score:

| Relationship | Looks like | Use for |
|---|---|---|
| Unison | All as one | The peak, hits. Strongest, so rarest |
| Alternate | Twins take turns | Steady drive |
| Chase | It travels through the group in order | Direction, momentum, builds |
| Call and answer | One group speaks, another replies | Grooves, verses |
| Mirror | Left and right as reflections | Elegance, width |
| Contrast | One slow and deep, one fast and small | Depth, tension |
| Hand-over | One fades as the next rises | Changing the lead |

- **Tie groups by something shared.** Different in one property, equal in another: same colour in different rhythms, or same rhythm in different colours. Nothing shared is chaos. Everything shared is one big lamp.
- **Keep a relationship for at least a phrase**, then change it. Alternate, then chase, then unison is a build without a single new colour.
- **Movement needs a reason.** Heads take about a beat to travel, so either show the swing as part of the phrase or hide it: 0% on the last beat before the change, new position there, back up on the line. Fast movement, fast colour and fast pulses together cancel out: one fast, the others slow.
- **Effects belong to a moment.** A gobo reads when the beam is slow or still. Prism turns one beam into many: open it at the peak. Set both back afterwards.
- **Close the circle.** The last beat leads into beat 0: matching colour and level, or a deliberate hit. Set every attribute you use at beat 0, or it stays on from the previous pass.

## Write the score

Before any JSON. Idea: *"the room breathes blue until the heads break it open"*, 16 bars. Held back: white, prism, width, unison.

| Bars | Base and pulse (washes) | Lead (heads) | Texture (effect light) | Relationship | Why |
|---|---|---|---|---|---|
| 1-4 | Deep blue, 4-beat breath | Rest at 0%, already aimed low and narrow | Rest | Left and right alternate | States the pattern |
| 5-8 | Same | Cyan 40%, still, soft gobo | Rest | Contrast: washes breathe, heads hold | One new layer |
| 9-12 | Blue to magenta, 2-beat pulse, down to 50% | 90%, open wide and high, slow movement | Rest | Heads mirror; washes answer | Big line: lead changes hands, colour, position and level turn together |
| 13-15 | Magenta, every beat | White, prism, crossed | In | Unison | Everything held back arrives |
| 16 | Fades to blue | 0%, back to low and narrow | Out | Hand-over to the washes | Leads into bar 1 |

If two rows could swap places without anyone noticing, the loop has no direction: give it one.

## Positions

A position says where **each** head points, so it is a composition, not a coordinate. Decide the picture, then get the numbers with `./ssd aim`: `./ssd aim fx-1=-25/15 fx-2=25/15` (turn, then height, in degrees as seen from the room). Never invent pan and tilt values.

Build a small family that loops can travel between:

| Picture | Aim | Feels |
|---|---|---|
| Centre | All heads to one point, 25 to 40° down for hanging heads | Focus, first dance, intro |
| Narrow | Parallel, slightly up | Calm, held tension |
| Wide | Mirrored outwards, 10 to 30° up | Open, release |
| Crossed | Mirrored inwards so the beams cross in the air | Energy, density |
| High | Steep up, close together | Lift before a drop |
| Split | One low, one high | Asymmetry, unease |
| Fan (3 or more heads) | Turn spread in equal steps, the middle straight on: -40, -20, 0, 20, 40 | Width, a finished picture |

- Going from narrow to wide, or low to high, reads as growth. The reverse reads as settling.
- **Symmetry is the default**, because it makes a few lights look like a rig. Break it for one phrase, on purpose, and come back.
- Movements draw around the position: leave room for them, use small slow shapes for calm, larger ones for energy. Mirror the heads (sync.md) instead of letting all of them draw the same shape the same way.
- Use beams above people's heads for anything bright and moving. Avoid holding a beam level or slightly down into faces.
- `aim` depends on how the heads are mounted. If `describe` says that is assumed, ask, and save the answer. Always tell the user to check new positions on the real lights.

## Attribute cues

A cue is a named state of a fixture's special channels. Name it by what is seen ("Heads - Star, prism turning"), and put in its note what it looks like, when to use it, and where the values came from (a manual or the user).

- Create cues in pairs: each effect and the state that ends it. A single "Clean" cue that puts every attribute you use to neutral makes a good beat 0.
- Set things that belong together in one cue, such as gobo and prism, or a pattern and its speed. Give matching fixtures the same values, or different ones when they should answer each other.
- Built-in patterns run on their own clock, not the music's. Use them as texture under something that follows the beat.
- Leave reset, sound-active and self-running show channels alone.

## Energy

Energy comes from level, density (how many groups work, how often things change), speed and width. Colour sets the mood and the identity, but do not rely on it for energy: red alone does not make a loop exciting.

| Energy | Groups working | Main intensity | Colour | Movement | Strobe and effects |
|---|---|---|---|---|---|
| low: dinner, first dance | 1 or 2 | Steady, 40 to 80% | 16 to 32 beat fades | One position or slow, small shapes (speed 10 to 25) | None |
| mid: warm-up, pop | 2 or 3 | Gentle dips to 50 to 60% every 2 to 4 beats | 8 to 16 beat fades | New position every 16 beats, speed 30 to 50 | Slow gobo |
| high: dance floor | 3, one resting | Beat pulses, 100 to 30% | Changes every 4 to 8 beats | New position every 8 beats, speed 50 to 75 | Strobe up to 4 beats at the end of a phrase, such as beats 28-32 or 60-64 |
| peak: drop, midnight | All, for 4 to 8 bars at most | Beat pulses, 100 to 0 or 20%; half-beat pulses for up to 4 beats | Changes every 1 to 4 beats | New position every 4 beats, speed 70 to 100 | Strobe up to 8 beats, a smoke burst, gobo or prism changes |

The table gives the ceiling of a loop, not its every bar. Even a peak loop needs a quieter phrase, or its peak is only loud. Take the fastest value in one or two columns, not all of them.

**Flashing** can harm people with photosensitive epilepsy: more than 3 flashes a second is the risky range. Count what the **room** sees, all fixtures added up: flashes per beat x BPM / 60. One per beat is safe up to 180 BPM; two per beat only up to 90. Two groups on opposite half beats make two per beat, even if each does only one. Large areas and saturated red are worse, so do not flash the whole rig in red. Keep strobe and fast pulses short, leave breaks between them, and use none at low or mid energy unless asked.

## Length

Loops follow the tempo on their own, so design the feel. Music moves in phrases of 32 beats: put the main change there, halfway through a 16-bar loop.

| Bars | Good for |
|---|---|
| 8 | One pulse idea or a short build |
| 16 | The usual choice: one idea, one big change |
| 32 | A verse or chorus, or a story in 3 or 4 stages |
| 64, 128 | Long evenings, where a short loop would look repetitive. Plan stages of 8 or 16 bars that differ in colour, position or level |

Styles, builds and drops, songs and whole sets are in [references/music.md](references/music.md).

## Colour

- **2 or 3 colours per loop**: a dominant one for the base (about two thirds of what is seen), a second for support, an accent for the lead. White is kept for hits.
- **Neighbours** (blue, magenta) feel smooth; **opposites** (blue, orange) feel strong, best as base against lead. Two equally strong opposites on the same surface mix to a muddy white.
- **Warm against cool gives depth**: a cool base with a warm lead, or the reverse, separates the layers.
- **Colour is a structure marker.** One palette per section, changed at the big line. New colours every few beats are a rhythm effect: use them as one, at the peak.
- Equal percentages are not equally bright: deep blue and red look darker than white, yellow, cyan or green. Raise the dark ones or lower the bright ones to keep the rank you planned.
- Match the parts to what they can do: when washes mix any colour and heads have a wheel, choose the heads' colour from the wheel first, then tune the washes to it.
- Prefer the user's own colours when they fit. Saturated colours look best on LED. Gold on a colour wheel is its yellow or orange.

Starting points, not rules: Christmas `#FF0000` `#00A030` with `#FFD700`; New Year `#141E64` `#FFB000` with white; Halloween `#FF6A00` `#7A00FF`; romantic `#FF6077` `#FFB070`; Latin `#FF9000` `#FF0060` with `#00C8FF`; house and techno `#0030FF` `#FF00C8` with white; hip-hop `#8000FF` with `#FFB400`; chill `#00B4B4` with `#FF9664`.

## Button colours

The colour of a loop's or look's button, on screen and on the user's controller. In a dark booth it is how they find the right one, so it must **say what pressing it does**.

1. **It has a colour of its own:** use the one people will remember. For a look, what fills the room; for a loop, its dominant colour, or the lead's if that is what makes it special. White looks get white.
2. **It has none** (blackout, strobe, smoke, gobo, prism, movement): one colour per function, the same everywhere in the project. Follow the code the project already has; `list` shows it.
3. **Neighbours that would look the same:** take each one's second colour, so the red-and-blue loop next to the red one becomes blue. Never pick a colour the loop or look does not contain only to be different.

- Pads show few shades. Use clear, bright ones: `#FF0000` `#FF6000` `#FFC000` `#00FF00` `#00FFFF` `#0000FF` `#8000FF` `#FF00FF` `#FFFFFF`. A dark or pale shade of the show becomes its clear version: navy is blue, blush is pink.
- Never black, which means no colour. A blackout needs a visible button too.
- Tell the user the code for functions in one line, such as "white is strobe, purple is smoke".

## Button modes of static looks

Ask: **would the user want to let go of the button?**

- **`toggle`**, on until pressed again: anything that stays a while. Scenes, colours, positions, gobos, a fixture's program or speed, a light switched off for part of the night.
- **`press`**, on only while held: a hit, or anything that must not be left on by accident. Strobes, blinders, full white, smoke, a short blackout.
- A blackout is `press` for a drop and `toggle` for a speech or a break. Go by its name and request; if neither says, choose `press`, because letting go always brings the light back.
- A name that says how to use it decides, such as "hold" or "flash" for `press`.
- Looks of one family get the same mode, or the user has to remember which is which.
- Tell the user in one line which looks are `press`.

## Check it before you finish

`./ssd sheet <loop id>` shows what every fixture does in each bar. Read it as someone standing in the room, and answer each question with the bars that prove it:

1. **Idea**: can you say it from the sheet alone?
2. **Lead**: in each phrase, who is it? If two groups qualify, lower one.
3. **Relationship**: name it for each phrase. "They are all on" is not one.
4. **Lines**: do the big changes fall on the same bar in every group? "Something changes at bar" should list mostly phrase lines. If it lists nearly every bar, there is no pattern to recognise: merge changes.
5. **Contrast**: which bar is the peak, and what is lower, slower, narrower or darker just before it?
6. **Held back**: does each saved thing appear first at the peak?
7. **Rest**: does every group rest or hold still somewhere? Is one dark or identical to its twin throughout without a reason?
8. **Seam**: does the last bar lead into the first? Is any effect left on?
9. **Safety**: flashes per second in the room, smoke off, beams out of eyes, the user's notes followed.

**What the sheet cannot show:** it counts pulses per bar but not on which beats they fall, and it leaves out `reverse`. Twins that alternate on different beats, or mirror each other, can therefore be listed as doing "exactly the same". Do not undo good work because of that line: confirm the beats and `reverse` with `./ssd show <loop id>`. The same goes for questions 3 and 9: groups that hit on different half beats add up.

Fix every "no" and look again. The first version is a draft: expect to change it at least once, and the usual fix is to **take something out**. Then `./ssd diff`.

What usually goes wrong:

| Looks | Because | Do |
|---|---|---|
| Messy | Several leads, or unrelated rhythms | One lead; periods that divide each other |
| Flat | All at the same level from start to end | Lower the support; empty the bar before the big line |
| Tiring | Everything pulses on every beat | Pulse on one group; let the others hold or breathe |
| Random | A change nearly every bar | Hold for a phrase, then change several layers at once |
| Small | Twins do the same all the time | Alternate, mirror or chase; save unison |
| Cheap | Rainbow colours, constant strobe, effects always on | Two colours; effects only in their phrase |

## Changing existing work

Change what was asked, and keep the rest exactly.

- **Calmer:** remove strobe, make pulses slower and shallower, lengthen fades, lower movement speed. **More energetic:** the reverse.
- **More interesting:** usually not more events. Give the fixtures different jobs, hold something back, and line the changes up.
- **Part of a loop:** ramps and long colour blocks can cross the boundary. Put a point there with the value the ramp had, and split the colour block at its colour there, so the untouched part stays the same.
- Changing a cue or position changes every loop that uses it. If only one loop should change, create a new one instead.
