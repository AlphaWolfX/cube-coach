# How the app is built

Read this before changing anything. It keeps separately built parts fitting together.

## Who it's for

One person: averages **about 50 seconds** with CFOP on a GAN16 ui Max, always starts with the white cross, knows 2-look OLL, is learning PLL. The goal is a much faster average, learned by understanding. Uses an iPhone 18 Pro. **The product is the installed iPhone app.** Bluefy, a browser with Bluetooth, is only for testing during development: everything must work there, but design, performance and quality choices are made for the installed app (full screen without browser bars, up to 120 frames a second, native code and haptics available through Capacitor). Design and tune for that phone first (look up its screen size, graphics and browser features; don't guess), and make sure other recent iPhones still work. Often has both hands on the cube, so the screen must be readable at arm's length and need few taps.

**Teach by understanding, not memorising.** Explain what each turn does to the pieces and why it helps: "Put the white-blue edge on the red side first. When you turn red to place the white-red edge, blue comes along and drops in with one more turn." Show algorithms only where CFOP needs them (OLL and PLL), and even then explain what to look for and what moves.

## What helps at 50 seconds

Turning faster isn't the answer yet, and neither is learning 57 OLL cases. At this level the time usually goes, in this order, to:

1. **F2L pauses**: searching for the next pair after finishing one, solving pairs with extra turns, and turning the whole cube to look. This is most of the solve.
2. **The cross**: too many turns, and planning it while turning instead of before.
3. **The last layer in up to four looks**: finish 2-look PLL first (6 cases), then the most common full PLLs. Full OLL comes much later.

So by default, coach slower and smoother turning, planning the whole cross before starting, tracking the next pair while solving this one, and fewer rotations. These are starting assumptions: as soon as there are real solves, what they show decides. Targets should be the next step (45, 40, 35), never a 10-second solver's standards.

## How it looks

- The realistic cube is the main thing on a screen: large, about the top half. A few obvious facts sit below it.
- As little text as possible. No titles, subtitles, captions, taglines or section labels unless something would be unclear without them. If a label can go, it goes.
- Calm, exact and finished, like Apple's or Airbnb's own apps. One obvious action per screen. Details appear when asked for.
- Coaching text is one short sentence at a time, tied to what the cube is showing.
- **Dark only.** Build one theme, on near-black. No light theme, no theme switch, and don't spend effort on other backgrounds.
- When coaching, every piece that doesn't matter right now goes black and only the ones that do keep their colour. The owner loves this: it shows exactly what's going on. They may be glossy or matte, whichever looks better, but **no large white light may be reflected in them**: at most a soft, dim sheen that shows their shape. Coloured pieces keep their gloss, but no reflection may wash out a colour or make a side look white.
- **The cube should pass for a photograph, live, on a phone.** That's the owner's biggest worry, so it's the bar for `src/view3d`. One real-time renderer is used on every screen, moving or still. Never switch between two kinds of picture: any change of look between screens, or when the cube stops moving, would look bad. That also rules out images that sharpen or change a moment after the cube stops.
- Work done ahead of time (soft shadows in the gaps, light bouncing between pieces, calculated in Blender and stored with the pieces) is welcome, because it looks the same from every angle at all times. The owner compared several on their own phone, Apple's native graphics among them, and chose this one, drawn with three.js. It also draws the small cubes in lists.
- The steps of a solve (cross, each pair, OLL, PLL) fill in **live** as the cube is solved, in a thin ring around the cube. So the current step has to be known on every turn, not only after the solve: `src/review` provides a live tracker (one turn in, current step and times out, cheap enough to run on each turn) that agrees with the full review afterwards.

## Names of turns

- **Cube names**: what the cube reports, and what every stored state and turn uses. White is `U`, green `F`, red `R`, yellow `D`, orange `L`, blue `B`, however the cube is held.
- **Held names**: what a person calls a turn while holding the cube, given a `Hold`. White cross underneath and green in front is `SOLVING_HOLD`; there, the orange side is `R`.
- Convert with `src/cube/hold.ts`. Every function that takes or returns turns says which names it uses. Never mix them.
- The cube can't see slices or whole-cube rotations. `M` arrives as two outer turns, and rotations only show up in the gyro.

States are 54 letters in the order U R F D L B (`src/cube/state.ts`). The cross is solved when the four white edges are next to their own centres, which in cube names means the four edges of `U`.

## Parts

| Folder | Job | May use |
| --- | --- | --- |
| `src/cube` | States, turns, holds, how the cube is held | nothing |
| `src/bluetooth` | Talking to the cube | `cube` |
| `src/scramble` | Scrambles, shortest-ish paths between any two states | `cube` |
| `src/solve` | Running and recording a solve | `cube`, `scramble` |
| `src/storage` | Solves and notes on the device, backups | `solve` |
| `src/cross`, `src/f2l`, `src/lastlayer` | What to teach about each step | `cube`, `scramble` |
| `src/review` | Splitting a recorded solve into steps, and replaying it | the above |
| `src/training` | What to practise next, and running drills | the above |
| `src/progress` | Averages, trends, csTimer import | `solve`, `review` |
| `src/cues` | Voice, vibration, and listening for "help" and "hint" | `cube` |
| `src/view3d` | The realistic 3D cube | `cube` |
| `src/ui` | Design system: tokens and components | nothing |
| `src/app` | What every page shares: the router, the one cube on screen, and solving, solves, connection, settings and backup as signals | everything but `pages` |
| `src/pages` | Screens | everything |

Where separately built parts plug in:

- `App.ask` (`src/app/answers.ts`): every coach question that can take more than a moment, answered in a worker. Add one to the table there; what goes in and out is plain data. A worker that gives no answer for a few seconds is started again and asked again (`src/background.ts`); if none answers, the question fails with `Unanswered`, which means "try later", never "this solve is broken".
- Nothing that's worked out from the solves may stay missing: what an earlier version kept (step chunks, reviews) is shown until this version has worked it out anew, one solve that breaks doesn't stop the others, the storage gives up a request that gets no answer (`PATIENCE` in `src/storage/store.ts`), and `App.trouble` with `App.retry()` says what couldn't be done. `App.whole` tells a page that everything beside the solves is read, so it draws once and not in pieces. `App.health` keeps counts and the last error for the text behind the version line in Settings. `src/app/catalogue.ts` is `catalogue()` worked out ahead, so practice opens without the worker: `test/steady.test.ts` writes and checks it (run it with `-u` after the catalogue changed).
- `App.reviews` and `App.progress`: the only places that take a stored solve apart, so all screens say the same about it. `App.progress.goal` is the average they're working towards.
- `App.files` (`src/app/files.ts`): import and export. Reading a file is worked out in the worker, and storing it is one step: all of it or none.
- `App.training` (`src/app/training.ts`): what to practise, today's session, and `practise` for any drill on the cube. The Train tab appears once it's set. `coachFor` (`src/app/coaches.ts`) joins the training engine to the coaches. `prefer` keeps the algorithm someone chose for a case, in one note, and every drill teaches that one. `knows` is what they say they know together with what their solves show: a last-layer case done in one look twice in its last three solves. Once is a hunch, and gets checked. `summarise` notes which algorithm it was, `suggestion` (`src/lastlayer/better.ts`) finds one that's clearly easier on the hands, and once `prefer` was called for a case nothing is suggested there again.
- `src/app/walks.ts`: what every coach says, as a `Walk`: a cube, and ideas of a few turns each with a sentence and the pieces it's about. It's the only form anything is taught in: hints, the way shown to whoever asks for help, the look back on a go, a better way in a review, a case. `Player` (`src/app/player.ts`) plays walks on the cube and `WalkPage` shows one.
- `Coached` (`src/app/coached.ts`): one go after another on the real cube, with those walks beside it. `training.practise` returns it and `Trainer` shows it. While `practice.stays` is true the last go stays in view and nothing new is set up.
- `counted` (`src/progress/averages.ts`): which solves say how fast someone is. Averages, usual times, charts and training all go by it.
- `App.cues`: voice and vibration. Turns never make a sound, and neither does a pace to turn at: the page draws it from the task's `bpm`. The installed app speaks through its own `SpeechPlugin` (`ios/App/App/MainViewController.swift`), with the voice someone chose or else the most natural English one on the phone; web pages aren't offered the downloaded ones. `talk` lets the line before it end and keeps only the newest one waiting, `interrupt` doesn't wait, and `finish` is for when they've gone on.
- `CubePicture` (`src/app/picture.ts`): whatever draws the cube.
- A page that follows the cube is a `CubeListener`. Its `hold` says how to ask for the cube to be held while that isn't known.

Everything outside `src/view3d`, `src/ui`, `src/app`, `src/pages` and `src/cues` is plain logic: no DOM, no storage, no clocks or randomness that can't be passed in. That's what makes it testable.

## Saving

- A solve is a `Solve` plus a `Recording` (`src/solve/solve.ts`). Don't change what existing fields mean: real solves are already stored.
- Anything else worth keeping is a `Note` with a `kind`, through `store.saveNote(kind, data, id?)`. Notes are backed up like solves. Use a fixed `id` for things there is only one of.
- What someone chooses is a `setting` note too, one for each: use `settings.of(key, usual)`. `store.set` is for caches, secrets and whatever only this device needs, because no backup or export has it.
- A solve that has just ended is written to `Spare` (`src/storage/spare.ts`) first, which is done at once and apart from the database, and taken out again once it's stored.
- A backup goes out in files of up to a million characters, each only ticked off once it has arrived. Thousands of imported solves become a few files, not hundreds.
- Anything that can be worked out from a recording isn't stored, or is stored only as a cache.

## The iPhone app

- `ios` is the project. `MainViewController.swift` and a key in `Info.plist` lift the 60 frames a second iOS holds web pages to. Never change the app id, `io.github.alphawolfx.cubecoach`: the phone would treat it as another app, without the old solves.
- The **iPhone app** workflow (`.github/workflows/iphone.yml`) is the only way a version reaches the phone. It builds, opens the finished version three times in a simulated iPhone, goes through it with a pretend cube (`ios/check/tour.js`), and only then replaces the file behind the download link. Always test that Release build: the compiler once made a mistake that was only in it, and the app closed at every launch.
- When a page the tour visits changes, change the tour with it. Its pictures are on the branch `iphone-pictures`.
- **Only a change in `ios` needs that workflow.** Everything else reaches the installed app from the published site (`src/updates`, and `WebPart` in `MainViewController.swift`): the build writes `update.json` beside `index.html`, with when the version was made (its last commit), what it needs from the app around it (`SHELL` in `vite.config.ts`) and every file's size and SHA-256. The app looks at `https://alphawolfx.github.io/cube-coach/update.json` and nowhere else. A newer one that needs no more than the app offers is downloaded into `Library/NoCloud/updates/v<made>`, checked file by file in the page and again in Swift, and only then started from. The page's address stays `capacitor://localhost`, so what's stored stays. A version gets one start to say that it drew: if it doesn't within ten seconds in front, or by the next start, the web part the app came with is back and that version is never taken again. When the web part starts to need something new from Swift, raise `SHELL` and `WebPart.shell` together: older installs then keep what they have and say so in Settings.

## Rules

- TypeScript, strict. Few dependencies. Preact for screens.
- Text on screen: plain words, short sentences, contractions, sentence case. Colours before letters.
- Never lose data. Never block a solve on the network. Never say something is saved or deleted before it is.
- Quaternions from three.js have getters, so `{ ...q }` copies nothing useful. Use `plain(q)` (`src/solve/tilt.ts`).
- Preact 11 doesn't add "px" to numbers in `style`.
- Nothing about the owner in code, tests or commits.
- Battery matters: don't draw or compute when nothing changed.
- Tests check facts with the cube engine, not by repeating the code. The whole suite should stay under about 20 seconds.
