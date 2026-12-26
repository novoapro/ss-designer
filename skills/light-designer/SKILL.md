---
name: light-designer
description: Design SoundSwitch autoloops, static looks, positions and attribute cues from a natural-language brief, such as a celebration, venue mood, colours, music style or song. Use whenever the user asks to create, restyle, improve or adapt a light show, loops, looks, head positions or effects ("a gold New Year's set", "make it calmer", "something for a techno night", "use the gobos more", "make the lights work together", "random colours every bar", "shuffle these"), or to choose button colours or button modes ("which looks should be press or toggle").
---

# Light designer

Turn a brief into a show in which every fixture has a reason for what it does at every moment. The goal is always loops that look designed: one clear idea, fixtures working together, changes that land with the music.

This skill decides **what** to make. **Load the `soundswitch-project` skill first** (`../soundswitch-project/SKILL.md`): it covers how to write and apply it.

It holds for any rig. Think in what a fixture *can do* and where it stands, never in fixture names from another project.

**Goal first, then building blocks, then loops.** Everything serves the goal of the show: a cue or position exists for a purpose, and a loop or look is put together from those with a reason. `./ssd apply` refuses what does not say what it is for.

You may create whatever the design needs: attribute cues, positions, loops, looks. Do not limit the idea to the cues and positions that happen to exist, and do not wait to be asked for them. An empty project is a normal place to start.

| Read | When |
|---|---|
| [references/artistry.md](references/artistry.md) | **Before finding the idea.** Visual rules, darkness, forms, composing the picture, shaping a night |
| [references/sync.md](references/sync.md) | **Before writing or restyling any loop.** Pulse shapes, chases, call and answer, mirrored heads, hand-overs, with the beats and JSON |
| [references/rigs.md](references/rigs.md) | Before casting the fixtures: what each kind is good for, and how to use 1, 2, 3, 4 or many |
| [references/music.md](references/music.md) | When the brief names a style, song or occasion, or needs a build, drop, breakdown or a whole set |
| [references/random.md](references/random.md) | When something should be random, shuffled or unpredictable: colours, fades, levels, strobes, positions, or which light plays |

## Eight principles

1. **One idea, one rule.** Say the loop in one sentence, and give it one visual rule it may not break, such as "the washes only ever answer". An event that does not serve them goes out.
2. **The eye goes to the strongest contrast**: the brightest thing against dark, the one that moves among still ones, the odd colour. Decide where people look in each phrase, then make that the only strong contrast. Two at once cancel out.
3. **Peaks are made by what came before.** Bright needs dark, fast needs slow, wide needs narrow. To make a moment bigger, first take something away before it.
4. **Hold something back.** Write down what is saved for the peak (white, strobe, prism, full level, widest position, unison) and do not spend it earlier.
5. **Light is a translation of the music, not a metronome.** Each layer follows a different part of it: the pulse follows the kick, accents the snare, movement the melody, colour the harmony and section. If everything follows the kick, nothing is musical.
6. **Fixtures relate.** At every moment two groups are in unison, taking turns, answering, mirrored or in contrast, on purpose. Two groups that merely run at the same time look random.
7. **Repeat, then change.** People must recognise a pattern before a change means anything. State it, repeat it, vary it, break it. **Choose the form for the idea** (artistry.md): a new layer every 4 bars is only one of many, and gives every loop the same skeleton.
8. **Darkness and stillness are material.** Decide what is dark before what is lit. A resting fixture makes the working one stronger, and has somewhere to go next. The usual failure is every group lit in every bar, the washes above all: rest them too.

## Steps

1. **See what there is.** `./ssd describe`, then `./ssd plan`: the goal of the show, what each loop and look does for it, the building blocks by role, and the gaps. The fixtures it lists are the whole rig; if it lists several venues, each venue is a rig of its own, and you design for the one the user means. Groups it lists were made by the user: they often are the casting already. Their AI Context, and the project's `CLAUDE.md`, outrank this guide. **Turn all of it into design decisions** (below). If it shows THE ROOM, draw it for yourself: who is where, what surfaces there are, and which light reaches what.
2. **Read the brief**, and when it is about something that exists, its AI Context: that is the goal so far, and what the user says now corrects it. Occasion, mood, colours, music, how many loops and looks. Creative choices are yours: make them and say what you chose. Ask only when the answer is the user's to give, such as a couple's colours.
   **Settle the goal of the show** before anything else: what it is for, how it should feel, how it goes from start to end, and what is saved for the peak. If `plan` has none, write it from the brief, the venue's AI Context and what exists, save it with `"contextOn": { "show:goal": "..." }`, and tell the user what you wrote. If there is one, serve it; change it only when the user says something that changes it.
3. **Cast the rig**: sort the fixtures into groups by ability and place, and give each group its job (below).
4. **Find the idea** for each loop. First its job: which moment of the show it serves, and what comes before and after it. Then the idea in one sentence, its visual rule and its form (artistry.md), then write its score: who leads, supports and rests in each phrase, how the groups relate, and what is held back (below).
5. **Get the facts it needs** about the fixtures: AI Context, then the manual the user gave, then the web, then ask the user and wait (below).
6. **Build the palette before any loop** (below): the positions and attribute cues the scores call for, each with a purpose and a role. Reuse what fits by its purpose, and create what is missing.
7. **Write the loops**, and apply everything as one change set. Fill in `about` for each loop and look, with a `context` that says what it is meant to achieve: the sentence from step 4, the moment it is for and what must stay. Give every new position and cue its AI Context as well, and a timeline `colour` that says its role (peak, build, accent, groove, calm, base, texture, people or off; the table is in the `soundswitch-project` skill). Then look at the loop as the user will see it: the colours should tell its story, calm to peak, before anything is played. Give every loop and look a button colour, and every look a button mode (both below).
8. **Check each loop** with `./ssd sheet <loop id>` and `scripts/tally.mjs`, score it and improve it (below). Do not skip this: it is how you see the loop.
9. **Tell the user** in plain words: what each loop looks like and when to use it, what you created, how their AI Context shaped it, which fixture facts came from where and that you saved them, and what to check on the real lights.

## Use the AI Context to the full

The user writes AI Context in the app about the venue, the room and things in it, models, single lights, positions and cues. They know the room and have seen the lights; you have not. It is the best design material there is, not only a list of limits. Before the first idea, read **all** of them and write this table for yourself, one row per light or model, position family and cue family:

| AI Context says | So it is best at | So I will | Never |
|---|---|---|---|
| "Beautiful when the RGB modes are used tastefully" | Texture on the washes | Give the pattern its own phrase, alone, at a slow speed | Leave the washes on plain colour throughout, or run patterns throughout |
| "Its output is a lot for my parties" | One short puff before beams | Use the low cue, once, off after 2 beats | Repeat it, or raise it |
| "Over the bar, people stand there" | Slow and dim | Keep it for calm loops | Strobe or fast movement there |

- **Praise is a brief.** What the user calls beautiful, special or "the main one" should be the star of at least one loop or phrase in a set.
- **Every ability it describes is used somewhere in the set, or left out for a reason you can give.** Not all in one loop: spread them, so each loop shows off something different.
- **"Use when" and "save for" are instructions.** Follow them for positions and cues. A cue whose context names its partner is ended with that partner.
- **It beats a label, a name and an "assumed"** in `describe`. If two contradict each other, ask.
- **Look for lights that were forgotten.** For every light, check that the starting cue and the positions you use reach it. A light added later is often missing from all of them: it keeps old gobos or points straight down. Make a new cue or position that includes it, or keep it dark, and tell the user.
- **Gaps are worth a question.** If a light has none and the design leans on it, ask what it looks like and what the user likes about it. Save the answer with `learned`.

## Know the fixtures: AI Context, then the manual, then the web, then ask

`describe` gives each fixture's make, name and channel order, but not what a value does: it says "Gobo", not which number is the star. List what the design needs to know (which gobos, what turns the prism, what a pattern looks like, what switches it off), then find each answer in this order:

1. **The AI Context** of its brand and model (true for every light of that model) and of the fixture itself (only that one; it wins where they differ), and the existing cues with theirs. What the user wrote beats any chart. If the answer is there, use it and stop looking.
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
4. **Ask the user, and wait for the answer** before building anything that depends on it. If nobody can answer, build only what needs no unknown fact, and put the questions first in your report.

**Never fill a gap with a guess**, not even one labelled "untested", and do not quietly leave a feature out because you could not find it.

How to ask:

- Ask everything in one go, after the research and before writing any cue, position or loop. Use the question tool if you have one; otherwise end your turn with the questions.
- Name the fixture by its label or type and DMX address, say what you looked for and why the design needs it, and ask in terms of what they can see: "Which Gobo values do you know, and what does each look like?"
- Offer ways to answer: type the values, add the manual's link, DMX text or a photo of the page under Brand and model on the app's Venue page, make a few test cues so they can watch the light and say what each does, or leave that feature out this time. Make test cues only if they choose that.
- Ask only about what this design needs. Do not ask about anything the AI Context, the manual, the web or `describe` already answers, and do not ask permission to be creative.
- If a head's mounting is "assumed" and the design uses positions, ask in the same go whether it hangs or stands.
- **Where fixtures stand is a fact too.** If the design mirrors, crosses or alternates left and right, and neither the room in `describe` nor a label, location or AI Context says which fixture is on which side as seen from the room, ask. Do not assume it from the DMX address or the order of the list.

**Save what you learn** in the same change set, with `learned` in the changes file: under `model` once if it holds for every light of that model, under `context` if it is about one light. Save the user's answers, and facts from a chart that matched, with where they came from: "Gobo: 0 open, 86 star, 50 cross (told by the user)". Next time step 1 answers it.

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
- `main` drives every fixture at once. Put the shared base there, then use tracks to give fixtures their own part, or 0% to rest them. A loop in which no fixture ever differs from `main` has no design.
- **Never copy `main` into a track.** What a track leaves out follows its group's track, if it has one, and then `main`. So write only what differs:
  - **Per layer:** a head with its own colour but the shared pulse gets `colour` and no `intensity`. The same goes for `strobe`, `positions` and `movements`. Attribute cues are on `main` only.
  - **Per phrase:** a fixture that differs only in bars 9-12 gets colour, strobe and movement blocks and `active` ranges for those bars, and nothing for the rest.
  - **Nothing differs:** no track at all. An empty track is right, not unfinished.
  - The one reason to repeat `main` in a light's track is to get it back from a group track that does something else.

## Synchronise

Recipes with exact beats are in [references/sync.md](references/sync.md). The rules behind them:

- **One clock, several speeds.** Give layers different periods that divide each other, so they always meet again on the big line: pulse 1 beat, accent 4, position 16, colour 32. All at one speed is a wall. Periods that do not divide the loop, such as 3 or 6 beats, break at the repeat.
- **Changes land on lines**: small ones every 4 or 8 beats, big ones every 16 or 32. An event near a line but not on it looks like a mistake.
- **Layers turn together at the big line.** At the main change, colour, position, effect and level all go at once; a movement shape waits until the heads have arrived. Between big lines change one layer only.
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
- **Travel first, then move. Never both at once.** A movement shape must not run while the heads change position. End the movement on or before the beat of the new position, let the heads arrive, then start the next movement: 1 beat later at the earliest, 2 after a wide swing. This holds at beat 0 too. Beats in sync.md.
- **Movement needs a reason.** Heads take about a beat to travel, so either show the swing as part of the phrase or hide it: 0% on the last beat before the change, new position there, back up on the line. Fast movement, fast colour and fast pulses together cancel out: one fast, the others slow.
- **Effects belong to a moment.** A gobo reads when the beam is slow or still. Prism turns one beam into many: open it at the peak. Set both back afterwards.
- **Close the circle.** The last beat leads into beat 0. Compare the last point of `main.intensity` with the first; more than 50 points apart needs one of these, or the loop looks broken every time it repeats:
  - **Lead back** (calm loops, builds, anything that fades): over the last bar, go to the level of beat 0. A build from 10 to 100% that ends on 100 must come down to 10 again, or be a loop that starts high.
  - **A hit**: the loop already makes the same step on its own beats, such as a pulse of 100 falling to 25%. Then beat 0 is simply the next one.
  - **A blink**: cut to 0% (two points on one beat) in the last bar, and hit on beat 0. A slow fade to dark followed by full light is not a blink.

  The last colour fade ends on the colour of beat 0. Set every attribute you use at beat 0, or it stays on from the previous pass.

## Write the score

Before any JSON. Idea: *"one beam searches a dark room, and the room answers when it is found"*. Rule: the washes only ever answer. Form: long wait, 16 bars. Held back: white, prism, width, unison.

| Bars | Base and pulse (washes) | Lead (heads) | Texture (effect light) | Dark | Relationship | Why |
|---|---|---|---|---|---|---|
| 1-8 | Rest at 0%. One soft blue swell in bars 4 and 8 | Left head alone, cyan 60%, slow and low. The right one waits at 0% | Rest | Everything but one beam | Call and answer, far apart | One thing to look at, and a question |
| 9-12 | Swells answer every 2 beats, blue, up to 50% | Both, mirrored, rising to 80%, drawing closer | Rest | The effect light; the room between swells | Same, twice as close | The answer comes nearer |
| 12, last 2 beats | 0% | 0%, travelling to wide and high | Out | The whole room | None | The blink |
| 13-15 | Magenta, every beat | White, prism, wide | In | Nothing | Unison | Found: everything held back arrives |
| 16 | Out | Left head alone, back to cyan, low | Out | Everything but one beam | Hand-over | Leads into bar 1 |

This is one form of many: do not copy it. Pick yours in artistry.md. Always fill in the "Dark" column.

If two rows could swap places without anyone noticing, the loop has no direction: give it one.

## The palette: building blocks with a purpose

Go through the roles and the score together. For each role the show needs, name the block that fills it, or make one:

| Role | Position | Attribute cue |
|---|---|---|
| Base | Where the heads rest and return to | "Clean": every special channel neutral |
| Calm | Low, slow, close together | A soft gobo, a slow pattern |
| People | The couple, the booth, the crowd's chest | |
| Groove | A pair or family to travel between | |
| Build | Rising, narrowing | The effect that hints at the peak; **smoke on**, before the beams that need it |
| Accent | One odd place | One short hit |
| Texture | | Gobo, prism, laser, built-in patterns |
| Peak | The widest or highest picture | Strobe or white hit, prism turning |
| Off | | The partner that ends each effect, **smoke off** above all |

- **Choose by purpose, never by name or because it is there.** If you cannot say why this position belongs in this phrase, it does not.
- **A block without a purpose cannot be used in something new.** Work it out from its name, its values and what its beams land on, or ask, and save it with `contextOn`. Do that only for the ones you use.
- **The same block means the same thing in every loop.** That is what makes loops one show: people learn that this picture is the chorus and that white is the peak.
- A block nobody uses is clutter. Make it with the loop that needs it.

## Movement, strobe and smoke

A rig that has them should show them, each where it means something. `apply` warns when a loop leaves one out that its energy calls for, and `plan` lists what no loop uses.

| Energy | Movement of the heads | Strobe | Smoke |
|---|---|---|---|
| low | Still, or one slow small shape | None | None, or one soft puff if the user likes it |
| mid | Yes: slow to medium, in the phrase the heads lead | None unless asked | Seldom |
| high | Yes: a shape that suits the phrase, mirrored | One short burst at the end of a phrase | One burst in some loops of the set |
| peak | Yes, or a held picture that breaks into movement | The hit that marks the peak | One burst 4 to 8 beats before the peak, off again in the same loop |

- **Movement** goes in `movements`, always around a position chosen for it, after the heads have arrived. Vary shape, size and speed between loops: a circle in every loop is no choice.
- **Strobe** goes in `strobe`, or a cue on a light with its own strobe channel. Keep it under the flash limit below.
- **Smoke** is a pair of cues, on and off. If the rig has a machine and no such pair, make it. Not in every loop: a room fills up, and loops repeat.
- **What the user says wins**: "never strobe", a room without smoke, a head that should stay still. Then leave it out and say so in the loop's AI Context.

## Positions

A position says where **each** head points, so it is a composition, not a coordinate. Decide the picture, then get the numbers with `./ssd aim`: `./ssd aim fx-1=-25/15 fx-2=25/15` (turn, then height, in degrees as seen from the room). When the user has modelled the room, aim at what is in it instead, so each head gets the angle that is right from where it stands: `./ssd aim all=@crowd`, `fx-1=@booth:left`, `fx-2=@1.5,4,0`. Design a family of positions around the real things there (the people, the booth, a white wall, the bar), check with `describe` what each beam lands on, and heed "BLOCKED". Never invent pan and tilt values.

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

A cue is a named state of a fixture's special channels. Name it by what is seen ("Heads - Star, prism turning"), and put in its AI Context what it looks like, when to use it, and where the values came from (a manual or the user).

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
| peak: drop, midnight | All, for 4 to 8 bars at most | Beat pulses, 100 to 0 or 20%; half-beat pulses for up to 4 beats | Changes every 1 to 4 beats | New position every 4 beats without shapes, or one position held with a shape at speed 70 to 100 | Strobe up to 8 beats, a smoke burst, gobo or prism changes |

The table gives the ceiling of a loop, not its every bar. Even a peak loop needs a quieter phrase, or its peak is only loud. Take the fastest value in one or two columns, not all of them.

**Flashing** can harm people with photosensitive epilepsy: more than 3 flashes a second is the risky range. Count what the **room** sees, all fixtures added up: flashes per beat x BPM / 60. One per beat is safe up to 180 BPM; two per beat only up to 90. Two groups on opposite half beats make two per beat, even if each does only one. Large areas and saturated red are worse, so do not flash the whole rig in red. A strobe block passes the limit above about 15% speed (100% is roughly 20 flashes a second, and every light differs), so treat nearly every strobe as a short burst. Keep strobe and fast pulses short, leave breaks between them, and use none at low or mid energy unless asked.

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
- **White, amber and UV LEDs**, where `describe` lists them, are colours of their own. The white LED is cleaner and brighter than mixed `#FFFFFF`: keep it for hits, or add a little (30 to 80) to wash a colour out to a pastel. Amber warms skin and gold, and makes candlelight that red and green cannot. UV looks dark by itself but makes white clothes and decoration glow: use it under blue or violet, or alone for a surprise. How to write them, and what to check first, is in the `soundswitch-project` skill.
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
- **`press`**, on only while held: a hit, or anything that must not be left on by accident. Strobes, blinders, full white, smoke, a blackout named as a short hold.
- A blackout is `toggle`, unless its name or the request says it is a short one to hold through a drop: then `press`.
- A name that says how to use it decides, such as "hold" or "flash" for `press`.
- Looks of one family get the same mode, or the user has to remember which is which.
- Tell the user in one line which looks are `press`.

## Check it before you finish

`./ssd sheet <loop id>` shows what every fixture does in each bar. Read it as someone standing in the room, and answer each question with the bars that prove it:

1. **Idea**: can you say it, and its rule, from the sheet alone? Is the rule kept?
2. **Lead**: in each phrase, who is it? If two groups qualify, lower one.
3. **Relationship**: name it for each phrase. "They are all on" is not one.
4. **Lines**: do the big changes fall on the same bar in every group? "Something changes at bar" should list mostly phrase lines. If it lists nearly every bar, there is no pattern to recognise: merge changes.
5. **Contrast**: which bar is the peak, and what is lower, slower, narrower or darker just before it?
6. **Held back**: does each saved thing appear first at the peak?
7. **Rest**: does every group go dark for a phrase somewhere? Read it from the tally, not from memory. Is one dark or identical to its twin throughout without a reason?
8. **Seam**: does the last bar lead into the first, in level and colour? `./ssd validate` must not say that this loop "ends at" one level "but starts at" another, or that its last fade ends on another colour. Fix it in the loop; never leave it for the user. Is any effect left on?
9. **Safety**: flashes per second in the room, smoke off, beams out of eyes, the user's AI Context followed.

10. **Heads**: does every movement end before a new position, and start only after the heads arrive? `MUST FIX` in the tally names each one that does not.
11. **AI Context**: does each light do what it says the light is best at, and does every cue and position reach every light that is lit?
12. **Goal**: does every position, cue, movement, strobe and puff of smoke in it have a reason that serves this loop's moment, and the loop one that serves the show? Are the warnings about movement, strobe and smoke fixed, or explained in its AI Context?
13. **No duplicates**: in `./ssd show <loop id>`, does any track repeat what `main` already does in the same beats? Take that layer or stretch out; the light looks the same without it.

**Count it.** The eye forgives too much in a table, so measure. The script is in this skill's folder, and takes the groups you cast:

```bash
./ssd show my-loop > "$TMPDIR/my-loop.json"
./ssd run .claude/skills/light-designer/scripts/tally.mjs heads=fx-1,fx-2 washes=fx-3,fx-4 laser=fx-5 -- "$TMPDIR/my-loop.json"
```

In PowerShell, write `$env:TEMP` instead of `$TMPDIR`.

It shows the level of each group per bar, how many groups are lit, how long each rests, how long the room is dark, and `LOOK:` where a loop leaves the budget in artistry.md. Fix each one, or name the visual rule that asks for it. For several loops, give all the files at once: it also lists loops with the **same form**. Redo those until the set has different skeletons, not only different colours.

Apart from that heads check, the tally reads intensity only. **White hits, strobes and patterns started by cues are not in its flash count: add them yourself.** A light whose AI Context says it has no dimmer may stay lit where the tally shows dark: check how its cues or colour switch it off.

**What the sheet cannot show:** it counts pulses per bar but not on which beats they fall, and it leaves out `reverse` and the speed of a strobe. Twins that alternate on different beats, or mirror each other, can therefore be listed as doing "exactly the same". Do not undo good work because of that line: confirm the beats and `reverse` with `./ssd show <loop id>`. The same goes for questions 3 and 9: groups that hit on different half beats add up.

Fix every "no" and look again. The first version is a draft: expect to change it at least once, and the usual fix is to **take something out**. Then `./ssd diff`.

What usually goes wrong:

| Looks | Because | Do |
|---|---|---|
| Messy | Several leads, or unrelated rhythms | One lead; periods that divide each other |
| Flat | All at the same level from start to end | Lower the support; empty the bar before the big line |
| Tiring | Everything pulses on every beat | Pulse on one group; let the others hold or breathe |
| Random, and nobody asked for it | A change nearly every bar | Hold for a phrase, then change several layers at once. Wanted: random.md |
| Small | Twins do the same all the time | Alternate, mirror or chase; save unison |
| Like the last one | Same form, same pulse, new colours | Another visual rule and form (artistry.md) |
| Cheap | Rainbow colours, constant strobe, effects always on | Two colours; effects only in their phrase |

## Changing existing work

Change what was asked, and keep the rest exactly.

- **Calmer:** remove strobe, make pulses slower and shallower, lengthen fades, lower movement speed. **More energetic:** the reverse.
- **More interesting:** usually not more events. Give the fixtures different jobs, hold something back, and line the changes up.
- **Part of a loop:** ramps and long colour blocks can cross the boundary. Put a point there with the value the ramp had, and split the colour block at its colour there, so the untouched part stays the same.
- Changing a cue or position changes every loop that uses it. If only one loop should change, create a new one instead.
