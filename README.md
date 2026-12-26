<p align="center">
  <img src="assets/logo-readme.png" alt="SS Designer logo: a sound wave enters a prism and leaves as beams of light" width="360">
</p>

<h1 align="center">SS Designer</h1>

<p align="center">Design autoloops, static looks, positions and attribute cues for SoundSwitch in your browser, by hand or with an AI agent.</p>

SS Designer translates a SoundSwitch project into readable, validated JSON, and back. You edit it in a web app that runs on your own computer; an agent such as Claude Code can edit the same project with you, through the `ssd` command and the skills in `skills/`.

![The autoloops of a project: four banks of 32 pads, each with its colours and button colour](assets/Screenshot3.png)

> [!IMPORTANT]
> This is an independent project. It is not made, approved or supported by SoundSwitch. It reads and writes SoundSwitch's own project files, whose format is not published, so a new SoundSwitch version can break it. Start with a working copy (step 4 below), keep a backup of your shows, and try new positions on the real lights before an event.

## What it looks like

**The loop editor**: every fixture on a timeline, with a preview of the rig while the loop plays.

![The loop editor, with a preview of all lights above a timeline of intensity, colour, strobe, positions, movement and attribute cues](assets/Screenshot2.png)

**Positions**: where the moving heads point, with a picture and a description that an agent can read.

![Thirteen positions, each with a drawing of both moving heads, a name and a description](assets/Screenshot1.png)

## What you need

| | |
|---|---|
| A Mac or a Windows PC | On a Mac, macOS 15 or newer is recommended, because removing a project uses its built-in `trash` command. **Windows 10 and 11 are experimental**: not yet tried together with SoundSwitch for Windows, so work on a copy there. Linux is not supported |
| [Node.js](https://nodejs.org) | 22.12 or newer; `node -v` shows yours. It includes `npm` |
| [Git](https://git-scm.com) | Or download the code as a ZIP from GitHub |
| SoundSwitch | With at least one project, whose lights are already set up. Developed with version 2.11.2 |
| [Claude Code](https://code.claude.com/docs) | Optional, for designing with an agent |

## Setup

**1. Get the code.** Put it where it can stay: opened projects remember where it is.

    git clone https://github.com/novoapro/ss-designer.git
    cd ss-designer

**2. Install what it needs.** Only once, and again after an update.

    npm install

**3. Start it.**

    npm start

Wait for `SS Designer is running at http://localhost:4170`, then open <http://localhost:4170> in your browser. Leave the Terminal (on Windows: PowerShell) window open while you work. Ctrl C stops the app; everything you saved stays. To have it as a normal program instead, see [Desktop app](#desktop-app).

**4. Open a project.** The first page lists the projects in `~/Music/SoundSwitch`, on Windows `Music\SoundSwitch` in your user folder. **Choose another folder** opens any other folder that ends in `.ssproj`. For your first try choose **A working copy**, so the original is never changed.

**5. Change something and export it.** Edit a loop, press **Save**, and quit SoundSwitch. Then open **Export to SoundSwitch** in the app and press **Export**. Open the project in SoundSwitch to see the result.

**6. Optional: design with an agent.** [Install Claude Code](https://code.claude.com/docs) and sign in. In the app, press **Work with Claude**, copy the command, and run it in a new Terminal or PowerShell window. See [With an agent](#with-an-agent).

The app only listens on your own computer and does not send your projects anywhere. An agent does send what it reads to its provider. Only open projects from people you trust: a `.ssproj` can contain an `ss-designer/` folder, and an agent follows the instructions in it.

### Updating

Stop the app, then:

    git pull
    npm install
    npm start

When a project has older AI skills, the app offers to update them.

### Settings

Set these in front of the command when you need them, for example `PORT=5000 npm start`. In PowerShell: `$env:PORT=5000; npm start`.

| Variable | What it sets | Normally |
|---|---|---|
| `PORT` | Where the app answers | `4170` |
| `SSD_SOUNDSWITCH_DIR` | The folder whose projects the first page lists | `~/Music/SoundSwitch` |
| `SSD_DATA` | Where the list of opened projects is kept | `data/` in this folder |

### If something does not work

| What you see | What to do |
|---|---|
| `Could not start on port 4170` | The app is already running in another window, or something else uses the port. Stop that, or start with another `PORT` |
| `command not found: npm` | Install Node.js, then open a new Terminal or PowerShell window |
| PowerShell says `running scripts is disabled on this system` | Type `npm.cmd` instead of `npm`: `npm.cmd install`, `npm.cmd start` |
| Your project is not on the first page | Press **Choose another folder**, or paste the path of the `.ssproj` folder |
| Export says SoundSwitch is running | Quit SoundSwitch completely (Cmd Q; on Windows close its window), then export again. On Windows the app tells it apart from the audio device switcher that is also called SoundSwitch; if it still mistakes another program for it, press **Export anyway** |
| Windows says a file is in use | Close editors and File Explorer windows that show the project, then try again |
| `./ssd` in a project says a file is missing | This folder was moved. Start the app once from its new place, then open the project again |

## Where a project is kept

You always open a SoundSwitch project: a folder that ends in `.ssproj`. The first page lists the ones in your SoundSwitch folder, and **Choose another folder** opens any other. It then asks how you want to work:

| | A working copy | This project |
|---|---|---|
| What happens | The whole folder is copied, with a name and place you choose, and you work in the copy | You work in the project you opened |
| Command | `./ssd open <project.ssproj> --copy <new.ssproj>` | `./ssd open <project.ssproj>` |

Either way this app keeps its readable files in one folder inside that project, `ss-designer/`, and exports into that same project.

## Exporting

**Export to SoundSwitch** (`./ssd export`) writes the loop, bank and venue files of the project you are working in. Tracks, videos and settings are not touched, and `ss-designer/` stays with its history. Before each export the old files are copied to `ss-designer/backups/<time>/`; to go back, quit SoundSwitch and copy them over the ones in the `.ssproj`.

Every export is clean. It takes out:

- programming and values for fixtures that are no longer patched
- links to positions and attribute cues that no longer exist
- programming that factory loops carry for venues that are not in the project (every venue that is in it is kept)
- static looks and attribute cues with nothing in them, here as well (Undo brings them back)
- loop files that are in no bank, and bank entries whose loop file is missing

The page lists all of it before you export. It also lists warnings about your loops, looks, positions and cues, each with a button that opens it. **Fix the ending** makes a loop lead back to its start over the last bar, and **Fix the last colour** ends its last fade on the first colour; Undo takes either back.

- It stops if SoundSwitch is running, because SoundSwitch could write its own version back.
- It stops if the project was changed in SoundSwitch since you opened it or last exported. Import those changes first (below), so they are not lost.

**Export as a copy** on the same page makes a separate SoundSwitch project instead, with a name and place you choose. It has everything as it is in the app now, cleaned in the same way, with the tracks, videos and settings of the original. You keep working on the original: its SoundSwitch files stay as they are, and changes you had not exported to it still count as not exported. SoundSwitch may stay open. Changes made there that you have not imported are not in the copy.

## Changes made in SoundSwitch

You can keep working in SoundSwitch on the same project. Save there, and within a few seconds the app shows what changed and offers to import it. If you press **Later**, a bar stays at the top, and opening a loop, look, position or cue asks again. While you have unsaved edits only the bar shows, and the question comes after you save. **Import from SoundSwitch** on the Export page (`./ssd import`) does the same at any time.

- Changes to different things are combined: a loop edited there and another edited here both stay.
- Changes to different parts of the same thing are combined too, such as the colours of one light there and the main cues here. The app says which ones.
- When both sides changed the same part you choose one version, or both: yours then becomes a copy called "(my version)". With every slot used there is no room for a copy, so you choose one of the two.
- Fixtures and DMX addresses always follow SoundSwitch. Programming for a light that was removed or replaced there is left out.
- AI Context, manuals and descriptions stay. Undo takes the whole import back.

Loops may get another slot number on export: SoundSwitch keeps the first 8 loops of each bank in slots 1 to 32. Banks, order and names stay as you made them.

Export refuses to run while there are changes that were not imported. `./ssd export --overwrite` skips that; the backup then has the only copy of them.

`data/projects.json` is only the list of opened projects. If you move or rename a project in Finder or File Explorer, open it again from its new place.

**Removing a project:** press **Remove** on its card on the first page, or run `./ssd remove <id>`. The `ss-designer/` folder goes to the Trash (Recycle Bin on Windows) with its AI Context, history and backups. On a drive without a Recycle Bin, such as a USB stick, nothing is removed and the app tells you. SoundSwitch's own files are never touched. A project can also just be taken off the list (`--keep-files`).

**Coming back later:** run `npm start` in this folder again and open the same address. The first page lists every opened project with its saved changes.

## With an agent

You say what you want in your own words; the agent reads your rig, designs, checks its work and saves it in the project. You need [Claude Code](https://code.claude.com/docs), installed and signed in.

### Your first session

**1. Describe your rig.** On the **Venue** page, give each light a name and say where it stands, such as "left, seen from the dance floor". Say how the moving heads are mounted, and add the manual or a photo of the DMX map under **Brand and model**. The agent asks for what it cannot find, so this saves questions.

**2. Start the agent in the project's own folder.** In the app, press **Work with Claude**, then **Copy command**, and paste it in a new Terminal or PowerShell window. It looks like this:

    cd "/Users/you/Music/SoundSwitch/My Show.ssproj/ss-designer" && claude

**3. Let it look first.** A good first prompt changes nothing:

> Look at this project and tell me which lights I have, what each one can do, and what you still need to know about them. Don't change anything yet.

**4. Ask for something small,** and see whether you like the style:

> Make one 16-bar loop for a warm-up: slow, deep blue and magenta, no strobe. The washes breathe and the moving heads stay low. Put it in a bank with free space.

**5. Look at it in the app.** Open the loop and press play. Everything the agent did is listed under **Changes**, where you can undo it, newest first.

**6. Refine it, or ask for more.** Stay in the same session, so it remembers what you liked:

> I like it, but the heads move too much. Keep them still for the first 8 bars, then open them wide.

**7. Export and try it.** Quit SoundSwitch and use **Export to SoundSwitch** in the app; the agent does not export. Try new positions on the real lights before a show.

### What to ask for

A good prompt says the **occasion or music**, the **mood and colours**, **how many** loops or looks, and **what to avoid**. Leave the rest to the agent, or be as exact as you like.

| You want | Prompt |
|---|---|
| A set | Make an elegant gold New Year's set, 4 loops and 2 looks. Save white and strobe for the midnight loop |
| A style | Make 3 techno loops: dark, mostly red and white, hard pulses, and a clear drop halfway |
| A calm moment | Make four slow gold loops for the first dance. No strobe, no smoke, nothing in people's eyes |
| A variation | Make a calmer version of "Neon Nights" in blue. Leave the original as it is |
| One change | In "Neon Nights", keep the washes dark in the last 4 bars so the heads stand out |
| A static look | Make a warm look for dinner at 40 percent, with a toggle button |
| Positions | Create a position where the beams cross above the dance floor, and one that opens them wide |
| Tidying up | List my loops that use strobe, and suggest clearer names. Don't rename anything yet |
| Advice | Which of my loops look too much alike? Don't change anything |

- **Name the loop** you mean, and say whether to change it or make a new one. Without that, the agent leaves your own loops alone.
- **Tell it facts about your lights** when you know them: "Gobo 86 on the heads is the star". It saves them as AI Context, so you say it only once.
- **For something that always holds**, such as "never use the small smoke machine", ask it to add that to this project's rules. They are in `CLAUDE.md`.
- **If you do not like a result**, say what is wrong, or ask it to undo its last change.

### What is in the project folder

Each project folder contains:

| Item | What it is |
|---|---|
| `CLAUDE.md` | This project's own rules. Edit freely; they win over the shared rules |
| `.claude/rules/shared.md` | This project's copy of `rules/shared-rules.md`, the rules for every project. Add your own `.md` files next to it for more |
| `manuals/` | Pictures and PDFs of DMX maps you added to a brand and model on the Venue page |
| `.claude/skills/` | This project's copy of the skills in `skills/` |
| `ssd` | Starts the command, which works on this project. `./ssd --help` lists what it can do |

Claude finds everything it needs inside the project folder, so it does not ask for access to other folders.

**Updating the skills and rules.** The recommended ones are in this app, in `skills/` and `rules/shared-rules.md`. Their version follows from their content, so any edit there makes a new version. When you open a project with an older one, the app offers to update it; **Refresh AI skills and rules** under **Work with Claude** (or `./ssd update-skills`) does it at any time. An update replaces the copies in the project with the latest. It first tells you if you edited them there. `CLAUDE.md` and skills, rules or files you added yourself are never touched. Start a new Claude session afterwards.

New projects get their `CLAUDE.md` from `rules/project-template.md`.

## Finding your way

- **Cmd K** jumps to any loop, look, position, cue or screen by name.
- The header shows whether SoundSwitch has your latest work: **In sync**, **Ready to export** or **Edited in SoundSwitch**. It opens the Export page.
- **Live show:** plays loops and static looks in a 3D room with your own lights: beams in haze, gobos, prisms, lasers, smoke and built-in programs, from the values the loop sends. Another loop starts at the end of the bar, **Play the bank** goes through a whole bank, and looks lie over the loop. **Positions** turns the moving heads to a position with a plain beam and says what each one hits; it stays on while you arrange the room, so you see the beams follow. **See in 3D** on the Positions page opens the same. **Arrange the room** is for dragging lights, the booth, truss, speakers and more to where they stand (Shift changes the height). Under **Add** there are more trusses and **T-stands**: choose one, pick the lights that go on it and put them in order, left to right. They hang evenly spread and move and turn with it. A light can also be dragged along the bar, off it, or onto another one. Two lights can share a spot, one on top of the bar and one under it: click a light and choose the other under **Shares its spot with**. **Move bit by bit** shifts whatever is chosen in steps of 1 to 50 cm, with its buttons or the arrow keys (Shift for up and down); on a bar, that is from the light's even spot. The loop editor and the editor of a static look or attribute cue show the same room while you edit; the **3D** button above the timeline switches to cards and back. Strobes are drawn as steady light unless you switch real flashes on.
- **How close is it?** Colours, levels, timing and what is lit follow the loop. How bright and wide a beam is, what a gobo looks like and what a built-in program does are assumed from the kind of light until you say so on the Venue page, under **Shape, beam and channels**: its size, beam angle and LEDs, and what each value of a channel does, tried out on the light in 3D. It is a preview, not a measurement: check the real lights.
- **Several venues:** a project can hold more than one. Choose in the header which one you see: its lights, groups and static looks. Autoloops, positions and attribute cues are shared by all venues, with values for each venue's own lights. What a loop has for the others stays as it is.
- **Groups:** a group of lights has a track of its own in every loop, and opens to show the tracks of the lights in it. A light follows its own track first, then its group, then the main track. Besides intensity, colour and movement, a track can have its own strobe and positions if the light can do that. Own positions count inside a "Position override" range, which appears with the first one you add. Make, rename, fill and ungroup them on the Venue page; SoundSwitch gets them with the next export.
- **What the timeline shows:** the bar above it has a switch for each kind of event (intensity, colour, strobe, positions, movement, attribute cues) and a menu with the lights and groups. The arrow beside a kind lists what the loop has of it, such as each cue, movement shape or strobe speed: tick the ones to see. **All**, **None** and **Others** (what is hidden now) are in every list, also that of the lights. **Only what is selected** hides everything that is not like the selected events. Option-click a kind to see only that one. Positions and attribute cues that only affect hidden lights are hidden too. Kinds and lights are remembered for the project, single things for the loop until the page is loaded again. A hidden light is dark in the preview as well, in 3D and as cards, and in the editors of static looks and cues, where the eye beside a light hides or shows it. It never changes the loop, look or cue: SoundSwitch still plays what is hidden here.
- **Finding things in a loop:** the library beside the timeline has a number on every position, cue, movement and colour the loop uses. Click one to select it everywhere it is used, as if you had clicked each place in the timeline: move, copy or delete them together, or change them in the panel. For a colour, click another one to **swap** it: a fade that only starts or ends on it keeps its other end. Click it again, or press Escape, to let go. Drag to add one, or press its **+** to add it at the playhead; for a colour, double-click.
- **Selecting empty beats:** drag over a part of a track where nothing is, and those beats stay selected, by the steps of **Snap** (Alt ignores it). The panel says which bars and beats they are. **Random** then opens for exactly them, a click on a colour fills them, and the **+** of a position, cue or movement puts it there, on that track. Paste goes there too. Escape lets go.
- **Random:** the button above the timeline fills bars with random colours, intensity or strobes. Choose the track, the bars, and how often it changes, from every 8 bars to every 1/16 bar; choose several lengths to mix them. For colours, pick the ones to use, a random order or your own, and whether they jump, fade into each other, are fades of their own, or a mix. For intensity, the lowest and highest level, in steps, ramps or pulses. For strobes, the range of speeds, how many of the steps have one and how long it lasts. **Shuffle** until you like the preview, then **Put in the loop**. It replaces what that track has in those bars and leaves the rest alone, as one step to undo. Select events first to start with their track and bars. Agents make random patterns too, in their own way: ask for "random blues and pinks, a change every half bar, in bars 9 to 16".
- **Positions and cues on the timeline:** each has a code of three characters, such as D7K, that belongs to the position or cue: it is the same wherever it is used, in every loop, and also after a rename. The library, the Positions and Attribute cues screens and `ssd describe` show it too, and searching for it there works. Each kind has its own shape: a pin is a position, a hexagon an attribute cue, a capsule a movement, stripes a strobe. The colour is that of the position, cue or movement shape, the same in every loop. Choose it in its panel by what it means, such as red for a peak or cyan for calm; until then it gets an automatic, muted one. These colours stay in this app and are not colours of light. A mark keeps its size at every zoom; marks that would cover each other get a row of their own. Point at one for its name, or click one to see and edit it beside the loop, with the same panel as on its own screen. **Save position** or **Save cue** changes it everywhere it is used; **Duplicate** makes a copy and uses it in the event you clicked.
- **Strobes on the timeline:** the dashes in a strobe block are its flashes: closer together is faster, and they change along a block whose speed does. SoundSwitch only sends a speed in percent and every light makes its own rate of it, so they are a guide, with 100% taken as 20 flashes a second at the BPM above. Zoomed out, one dash stands for several flashes, the same number in every block; point at a block to read it.
- **Static looks and attribute cues** open in the same kind of editor: the lights on the left, by kind, your room in 3D in the middle, and on the right what the chosen lights do. Choose a whole kind, such as both moving heads, to change all of them at once, or one light to change only that one; Cmd or Ctrl adds more of the same kind. Only what you change goes to all of them, and where they differ it says so. A look can set everything; a cue only what the tracks of a loop cannot, such as gobos and patterns. Lights that get no colour from it are shown with a plain beam, so you still see where they point and what they do. Press **Strobe** above the room to see real flashes.
- **White, amber and UV:** lights that have such LEDs get a slider for each under the colour, in loops and static looks, and the library has them as colours of their own. They are part of the colour, as in SoundSwitch, so they fade and dim with it; a block that uses them shows W, A or UV. The slider says which lights it is for and what the channel is called there, because some light profiles use the white channel for something else. Projects opened with an earlier version get back what SoundSwitch had of them, except where you changed the colour since.
- **A light without a track:** a light with no intensity, colour or movement, such as an on/off smoke machine, has nothing to put on a track, so the timeline leaves it out, also inside its group. Switch it with attribute cues on the main track.
- Ticks and menus on a pad appear when you point at it.
- Animations follow the system setting for reduced motion.

## What you can change

| | |
|---|---|
| All lists | Tick several items to delete, duplicate or rename them together, and to move loops to another bank |
| Order of loops and looks | Drag one onto another pad, and what is in between moves up. Drop it on a bank to move it there; when that bank is full, you choose the pad to switch with, and what was there comes back to the pad you left. The menu of each pad does the same without dragging |
| Autoloops | Everything, in lengths of 8, 16, 32, 64 or 128 bars |
| Static looks | Everything except fades, movement effects and the names of look banks. 4 banks of 32; projects last saved before SoundSwitch 2.11 have only the first |
| Autoloop banks | Everything |
| Button colours ("MIDI Output Color") | Shown on the edge of every pad. Click it to change one, or tick several; agents set them too. Exporting writes them. A button without one keeps its colour, and so does one you recolour in SoundSwitch afterwards. Colours picked in SoundSwitch are not imported |
| Button mode of static looks (toggle or press) | Shown on every look's pad. Change it in the pad's menu, or for several ticked looks; agents set it too. It follows the same rules as the colours |
| Positions, attribute cues | Create, edit, add AI Context, rename, delete. Deleting one that is in use asks what should replace it |
| Live show | The size of the room, where lights and things stand in it, the colour of things, and AI Context for the room and each thing. For the 3D view and for agents, and stays in this app |
| Venue | Kind of light, its shape, beam and what its channels do, how moving heads are mounted, names, places, AI Context, for each brand and model a link to the manual and its DMX map as text, pictures or PDF, and the order fixtures are shown in, plus your own colours. To correct where the pictures say a head points, see [Moving heads](#moving-heads-that-point-the-wrong-way). These stay in this app: SoundSwitch has nowhere to store them |
| Fixtures, DMX addresses, venues | Shown here, but only changed in SoundSwitch; save there and import the changes here |

AI Context of lights comes in two kinds, both on the Venue page. **Brand and model**: the real brand and model, plus what is true for every light of it, such as what the gobo values show; written once and shared. **Only this light**: its name, place and anything that sets it apart.

**Every autoloop, static look, position and attribute cue has AI Context too**: what you are going for, what it looks like and when to use it. A loop shows it beside the timeline while nothing is selected, a look or cue under its room. **Name and AI Context**, in the menu of every pad and beside the title in both editors, changes both together. Agents write it for what they create, and start from it the next time you ask for a change, so correct it whenever it misses the point. It is what an agent knows about your room and your intentions, so it directly improves its designs. It stays in this app and is never written into SoundSwitch's files.

**The show has a goal, and everything serves it.** Write it under **The show** on the Venue page: what it is for, how it should feel, how it goes from start to end. If it is empty, the agent writes it from your request, and you can correct it. From then on, an agent can only add a loop or look that says what it does for the show, made of positions and cues that say what they are for. It is also told when a loop leaves out the head movements, strobe or smoke its energy calls for. `./ssd plan` shows the whole: the goal, what each loop does for it, the building blocks and the gaps. None of this limits what you do yourself in the app.

**The room is AI Context as well.** What you build with **Arrange the room** is put into words for agents: where everything is, how far apart, and which way each moving head has to point to reach it. They can aim positions straight at things ("on the bar", "left side of the crowd") and see what is in the way. Write what they should take into consideration on the room itself or on a single thing. **What agents are told about this room** shows the result.

**Memory:** when an AI Context is long, an agent that has worked with it may keep a short version for itself and for later agents, who then read that instead of your text. The field then shows **Agents use a memory of this**, with **View** and **Reset**. Changing your text resets it automatically. Short texts do not need one.

### Moving heads that point the wrong way

SoundSwitch stores only how far each motor is turned, in percent. The app works out the direction from how the head is mounted, which way it faces and how far its motors turn. Until you set these it estimates: hanging, 540° of pan and 270° of tilt. If the lights are right but the pictures are wrong, choose the head on the **Venue** page:

1. **How it is mounted:** upside down or right side up.
2. Open **The picture points the wrong way?** and compare with a position you know.
3. **Turn a quarter** until it faces the right way, or **Swap left and right**.
4. **Pan range** and **Tilt range** are in the manual. With a tilt range that is too large, a beam on the floor can look as if it points up.
5. If beams that should cross open instead, check that the names of the left and right head are not swapped.
6. Press **Save**.

This changes only the pictures and what an agent is told, and with it the new positions an agent makes. It never changes the positions you have.

## Desktop app

The same app in a window of its own, for a Mac and for Windows (experimental). Who uses it needs no Node.js, Git or Terminal: download it from [Releases](https://github.com/novoapro/ss-designer/releases), then open the `.dmg` and drag SS Designer to Applications, or run the `.exe` on Windows. To make it from this folder:

    npm install
    npm run desktop:dist   # the installers for this computer, in apps/desktop/release
    npm run desktop        # only the app itself, faster, to try it

On GitHub, the **Desktop app** workflow makes both and keeps them with each run for 14 days. To publish a version, tag it on `main`; the tag sets the version of the app:

    git tag v0.1.0
    git push origin v0.1.0

When the desktop tests pass on both systems, the installers appear under [Releases](https://github.com/novoapro/ss-designer/releases). A tag like `v0.2.0-beta.1` is marked as a trial version.

- **It is not signed**, so a downloaded copy is stopped the first time. On a Mac, open **System Settings > Privacy & Security** and press **Open Anyway**; on Windows press **More info**, then **Run anyway**. With a certificate in `CSC_LINK` and `CSC_KEY_PASSWORD` the installers are signed; for a Mac, Apple also has to notarize them.
- **Its list of opened projects is its own**, in `~/Library/Application Support/SS Designer/data`, on Windows `%APPDATA%\SS Designer\data`. Projects you opened with `npm start` are not in it: open them once more. Their work is in the project and comes along.
- **Projects remember where the app is**, for their `./ssd` command. If you use both, the one started last is used. After moving the app, start it once.
- **Work with Claude** still needs [Claude Code](https://code.claude.com/docs), on Windows too.

## Layout

| Folder | Purpose |
|---|---|
| `packages/codec` | SoundSwitch binary files to raw structures and back |
| `packages/model` | Readable schema, validation, translation, change sets |
| `packages/cli` | `ssd` |
| `apps/server`, `apps/web` | Local server and web app |
| `apps/desktop` | The desktop app: starts that server and shows it in a window |
| `skills` | `soundswitch-project` (how) and `light-designer` (what). The agent works only from the project as it is now, and creates the cues and positions a design needs. What a fixture can do comes from its AI Context, then the manual or DMX map you added, then the web; if none has it, the agent asks you and saves your answer there |
| `rules` | Rules for agents, copied into every project |
| `testkit` | Made-up SoundSwitch projects for the tests |

## Tests

    npm run typecheck
    npm test             # unit tests
    npm run test:e2e     # browser tests, need Google Chrome
    npm run test:desktop # makes the desktop app and tests it

No SoundSwitch project is needed. The tests write their own, with made-up venues, in `testkit/`: `showFiles()` has one venue, `tourFiles()` several with groups. They are written from the file format and not with the app's own code, so a mistake in that code does not hide itself.

## License

[MIT](LICENSE)

## Support

If this saves you time before a show, you can buy me a coffee.

<a href="https://buymeacoffee.com/novoa.pro"><img src="apps/web/public/coffee.svg" alt="Buy me a coffee" height="50"></a>
