# Screens

The base look: near-black studio, the realistic cube large and softly lit, near-white text, one solid white button, colour only from the cube itself (plus red for a wrong turn) and the quiet tones of the step ring. Dark only for now. System font, tabular numbers.

Every screen has the same bones: cube on the top half, a few facts below it, one main action at the bottom within thumb reach. No titles. If a sentence isn't needed to know what to do next, it isn't there.

Three tabs: **Solve**, **Train**, **Progress**. Train stays hidden until there is something behind it (`App.training`): a tab never leads to an empty page. Settings opens from the cube's battery sign, top right. During a solve or drill the tabs disappear.

Every page has a name in `src/pages/index.ts`. It isn't shown; it's what a screen reader says.

## Solve

| State | On screen |
| --- | --- |
| No cube | The cube, "Connect cube". The installed app looks for the last cube by itself, when it opens and when you come back to it |
| Scrambling | Live cube with the next turn shown on it: the layer leans and an arrow lies over it. The next turn large, a few after it fading out. "White up, green facing you" until the app knows how it's held |
| Wrong turn | The turn that undoes it, in red |
| Ready | "0.0", or the inspection countdown, which starts when the cube is picked up and waits again if nobody starts |
| Solving | Cube, its step ring filling, and the time. Nothing else. Tapping the time shows "Stop" for a moment |
| Cube lost | Nothing changes for 20 seconds while the app reconnects; then it's a DNF with the steps so far |
| Just finished | The time, large; how much faster or slower than usual; the four step times, the one that cost the most brighter; the one takeaway; "Review". After three seconds the cube shows the first turn of the next scramble. Making it starts the scramble, no tap needed; any other turn is only fiddling and changes nothing |

Tapping the time opens penalties and delete, with the averages of 5 and 12.

**Letters are held names**: they follow how the cube is held right now, so the layer to turn is where the letter says. The gyro alone can't know that when the cube connects, so two right turns on sides that aren't opposite confirm "white up, green in front". Until then the hint stays.

**Never lose a solve.** A running solve is written down as it goes and comes back as a DNF if the app was closed. Stopping before the cross is done was a slip, so nothing is kept. If saving fails, the screen says so and offers to try again; "Deleted" is only said once it's true.

### The step ring

A thin ring close around the cube, in sections: cross, the four pairs together as F2L with small gaps between them, OLL, PLL. It fills in real time as the cube is solved.

- Before the solve, each section is as long as that step usually takes this solver, so the ring is their own pace. While solving, the current section fills; a finished one settles to the time it really took. Being ahead or behind must be visible at a glance, without reading: a small white tick runs along the ring at the usual pace, and the coloured end is ahead of it or behind it.
- The time stays in exactly the same place and size while solving and when finished; nothing jumps at the end.
- When the solve ends, the sections show the true split, and each step's time can be read. Tapping a section opens that step in the review.
- The cube never covers any of the ring, however it's held or turned (`src/ui/CubeStage.tsx`), and the ring never needs more room than the cube's own square: a few points thick, just outside the cube's furthest corners.
- Skipped steps, DNFs and a cube held at any angle must still look right.

Also build the same thing as a slim sectioned **bar** directly under the cube, from the same data. The owner wants to compare: ring by default, and one choice in Settings to switch. The review uses the bar for scrubbing.

## Solve review

The cube replays the solve, yellow up like the solve itself. Below it, one bar made of the steps (cross, four pairs, OLL, PLL), as wide as the time they took, pale for thinking and solid for turning. Drag along it to scrub; tap a step to see it. For the chosen step: its time, one sentence, and one way in: "Show a better way" or "Practise this". Until the coaches are here the white button plays the chosen step. It opens on the step the takeaway is about.

## Train

Four rows with a small cube each and clear space between them: Cross, Pairs, OLL, PLL, each with the one number that matters. Today's session is the one main button, at the bottom above the tabs like every other main button. Then look-ahead and racing your best.

Every coach uses the same drill screen: the cube goes from where it is to the next exercise in a few guided turns; solve it; see how it went in one sentence; again or next, by button or by turning the cube.

- **Cross**: plan, solve, then your route against a better one, replayed on the cube with only the cross pieces and their centres in colour and everything else matte black. Hints come in steps: which edge, the idea, the turns.
- **Pairs**: hide, pair up, insert, one idea at a time.
- **OLL, PLL**: what to look for, then the algorithm in its natural chunks, then from memory, then from any angle.
- **Case page**: the cube, the algorithm, other algorithms, your typical and best time.

## Progress

From the top, each only when there's enough to say it honestly:

- The average of 50 (12 or 5 until then). Tapping it shows every average with its best, and the days practised.
- One line: what changed most, if something really did; otherwise how often the goal was already reached; otherwise nothing.
- Every solve as a dot, a line through them, a band where 8 in 10 lie, and a ring for each record. The goal is a dotted line that says how many weeks it's away, but only when the last six weeks show it. Tapping that changes the goal; touching the chart reads a solve. "Last 100" and "All" from 200 solves.
- Where the time goes: a bar for each step on one scale, thinking pale and turning solid, the one with the most to win brighter. Tapping one shows its pairs, its own chart and "Practise".
- If the solves are only on this phone, or the backup hasn't worked for a day: one line that opens the backup.
- Every solve. Tapping one opens its review. Swipe to delete, with undo. Only the rows near the screen exist, so 10,000 are as quick as ten.

Fewer than five solves have no average, so then it's only the list. With none: the cube, "Do your first solve", and quietly "Import earlier ones".

What takes more than a moment is worked out by `overview` in the worker.

## Settings

Three groups without titles: the solve (goal, inspection, ring or bar), what it says and hears (sounds, vibration, voice, gestures), and what it keeps (cube, backup, import, export, deleted solves for 30 days). A setting appears once it does something. What a button did is said in its own row, not in a message elsewhere. Switching on a sound or the voice plays one.

**Gestures** are off at first. Their page shows one at a time on the cube, and the person does it on theirs; what they do is shown instead while they try. Once all three have worked, they're on.

**Backup** takes three taps besides GitHub's own pages: one opens a new private repository, already named; one opens a new key, already filled in; "Paste the key" does the rest, and brings back what was there. The key is only ever kept on the phone. Where an app may not read what was copied, a field appears instead.

**Import** reads csTimer and the app's own export. If a csTimer session doesn't look like ordinary solves, it asks which to bring in. The same file twice adds nothing.

## First time

"Connect cube", and the first scramble is there with "White up, green facing you". No tour. After five solves the app says what to work on first.
