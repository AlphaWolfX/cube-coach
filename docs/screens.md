# Screens

The base look: near-black studio, the realistic cube large and softly lit, near-white text, one solid white button, colour only from the cube itself (plus violet for primes in a scramble and red for a wrong turn) and the quiet tones of the step ring. Dark only for now. System font, tabular numbers.

Every screen has the same bones: cube on the top half, a few facts below it, one main action at the bottom within thumb reach. No titles. If a sentence isn't needed to know what to do next, it isn't there.

Three tabs: **Solve**, **Train**, **Progress**, always in the same place. Until it's known what to practise (`App.training`), a moment after the app opens, the button on Train waits. Settings opens from the cube's battery sign, top right. During a solve or drill the tabs disappear.

Every page has a name in `src/pages/index.ts`. It isn't shown; it's what a screen reader says.

## Solve

| State | On screen |
| --- | --- |
| No cube | The cube, "Connect cube". The installed app looks for the last cube by itself, when it opens and when you come back to it |
| Scrambling | Live cube with the next turn shown on it: the layer leans and an arrow lies over it. The next turn large, a few after it fading out. Primes are violet, on the arrow too, and everything else white: red only ever undoes a mistake. "Yellow up, green facing you" until the app knows how it's held |
| Wrong turn | The turn that undoes it, in red |
| Ready | "0.0", or the inspection countdown, which starts when the cube is picked up and waits again if nobody starts |
| Solving | Cube, its step ring filling, and the time. "Cancel" in the top right corner, "Hint" and "Help" at the bottom, all quiet |
| Cube lost | Nothing changes for 20 seconds while the app reconnects; then it's a DNF with the steps so far |
| Help in a solve | Without the coach, nothing is said or shown until they ask, however long they take. "Hint" and "Help" are at the bottom from the end of the scramble to the end of the solve, and saying either word does the same, with the voice on and the microphone allowed. "Hint" gives the name and one idea, which goes on with every turn, and fades the cube to the pieces it's about. It shows no turns. "Help" gives the name and the turns: the pattern that's due in large letters, and all of them below it. It waits until each is done, and nothing takes the turns away until the step is. "Whole alg" shows only all of them. The cross and the pairs aren't learned by their turns, so there "Help" goes turn by turn: what happens now, in a plain sentence ("Bring the corner above its slot"), and marked on the cube where the pieces go, with the turns small below. For a pair that's where the corner and the edge will be once they're set up, and then their slot, which comes up with its side. A mark that neither usual side of the picture shows, at the back or underneath, is looked at from just far enough round or below, on top of however the real cube is tilted: for a moment before a turn's arrow, which only ever shows with the cube seen as it's held, and for as long as it's marked where no turn is due (the plan of a cross, practice). The picture is back as soon as a turn or a tilt of the real cube shows the spot, or the mark has gone, and it never moves for a mark that's in view (`keepInView` in `src/view3d/director.ts`). Out loud it says that sentence and not the letters. "Hide" puts it away. A case of the last layer needs its turns, so there one short sentence stands above them, on what the pattern that's due is about; out loud that comes between the name and the turns, in a few words. Until the next turn, the cube of a case shows only what tells it: yellow, for an OLL. For a PLL "Help" first shows for a moment where the pieces go, with arrows as in the usual pictures, and then the turn. A wrong turn is shown in red with the one that takes it back; far off, there's a new way from there. Said out loud, both answer out loud, the name first; tapped, they make no sound. A line is never cut off because they turned: it ends, and then comes the newest one that's due, from the turn they're at by then. Older ones are never said, and nothing follows once the step or the solve is over. Only tapping, "Cancel", switching off the voice and leaving the app stop it at once, and the seconds of an inspection don't wait. Nothing is explained after a pattern, and the next step is theirs again until they ask. An OLL without a name goes by its shape. After the first solve in which they asked, the finished screen says once that saying "help" or "hint" is enough. A case solved with its turns shown doesn't count as known |
| Coach | One quiet "Coach" button at the bottom of the Solve tab, wherever the solve is: during the scramble, before the first turn, in the middle of a solve and on the result. It opens a sheet with everything about the coach in one place: "Coach" on or off ("Not timed, not saved"), "Voice" on or off, and how much it helps, which is remembered. While it's on, the button reads "Coach on", and nothing is timed, counted or kept: no clock, no result, no review, and nothing in Progress. Switched on in the middle of a solve, it joins in from where the cube is, and that solve doesn't count any more. Switched off in the middle of one, that solve is over and the next scramble comes. "Every step": from before the first turn it shows the way through the whole solve as Help does, one step after another, and says it with the voice on. "What's next": just before a step is done, while the hands still finish it, it says "Look for the orange red pair", and names a case as soon as it's there. It shows no turns. "When stuck": after a few seconds without a turn (four in the cross and at a case, six for a pair, seven at a case they know well) it names what's next and shows its turns, and whoever goes another way isn't told to take that back. With the last two, "Hint" and "Help" are there as in any solve. A solved cube gets a short "Solved" and the next scramble. The coach is never there by itself: opening the app starts with the clock |
| Coach: the cross planned | On "Every step", from the end of the scramble until the first turn, the Solve tab has the whole cross to think through in place of the first turn's idea. The cube is black but for the cross's pieces and shows no turn. Below it: "Cross in 5 turns", then the edges in a row in their own colors, numbered in the order they go in (those that are in already come first, dimmed and without a number), with the first to go in chosen, and one sentence for the chosen one. Tapping another marks its place on the cube, as white lies now, and shows its sentence; nothing is turned, said or timed for that. Edges that go in together or set each other up share a sentence ("Turn yellow: green and orange can both drop in then."); around one that stays it says "Place the others around green. Match the centers later." With the voice on, the plan is said once before the first idea: "Cross in 5 turns. Blue is in. Orange goes in first, then green, red." There are no numbers on the cube itself. With the first turn, whichever it is, the plan is gone and every turn has its idea as before. There's no plan when the cross is done or one turn away, on "What's next" or "When stuck", without the coach, or for someone who taps or says Help. |
| Two looks | A case that never went right in one look is named and taught in two: the edges and then the corners of an OLL, the corners (T or Y) and then the edges of a PLL. After practicing it once, it's one look. A PLL is named and shown as its one perm once it's known or is the one being learned in Train; one that still waits its turn there stays two looks, even if it was tried once |
| Cancel | In the top right corner for as long as a solve is running. The solve doesn't count, waits among the deleted ones for 30 days, and "Undo" brings it back as a DNF. Before the cross is done nothing is kept |
| Their own scramble or solve | Nothing to set. After about four turns that don't fit the scramble, held any way, the red goes. A cube that was already scrambled is then a running solve, timed from its first turn. Otherwise it says "Your own scramble", with "Scramble for me" to go back; two seconds without a turn, or turning it over, and it's ready. If they were still scrambling, the start is put right afterwards, by how the cross gets on. One to three wrong turns are still shown in red, and from the second "My own solve" is there. It's saved like any other, with a scramble that leads to it. Under 20 turns, or taken back, it's no solve |
| Just finished | The time, large; how much faster or slower than usual; each step's time beside its own part of the ring, the one that cost the most brighter; the one takeaway; "Review", and beside it "Retry", the same scramble once more. After three seconds the cube shows the first turn of the next scramble. Making it starts the scramble, no tap needed; any other turn is only fiddling and changes nothing |

Tapping the time opens penalties and delete, with the averages of 5 and 12.

**The same scramble again** is measured against the last try instead of the usual pace: the ring, the difference and which step stands out. It's kept and can be reviewed, but it says nothing about how fast someone is, so it never counts: not as a record, not in an average or a chart, not for what to train.

**Letters are held names**: they follow how the cube is held right now, so the layer to turn is where the letter says. The gyro alone can't know that when the cube connects, so two right turns on sides that aren't opposite confirm "yellow up, green in front", the way the app always asks for: for the scramble, the solve and practice. The reset button puts it straight that way too. Until then the hint stays.

**Never lose a solve.** A running solve is written down as it goes and comes back as a DNF if the app was closed. Stopping before the cross is done was a slip, so nothing is kept. If saving fails, the screen says so and offers to try again; "Deleted" is only said once it's true.

### The step ring

A thin ring close around the cube, always a whole circle, in sections: cross, the four pairs together as F2L with small gaps between them, OLL, PLL. It fills in real time as the cube is solved.

- Before the solve, each section is as long as that step usually takes this solver, so the ring is their own pace. While solving, the current section fills; a finished one settles to the time it really took, and the others share the rest of the circle. Being ahead or behind must be visible at a glance, without reading: a small white tick runs along the ring at the usual pace, and the coloured end is ahead of it or behind it.
- The time stays in exactly the same place and size while solving and when finished; nothing jumps at the end.
- When the solve ends, each section is as long as that step really took: pale for looking, stops included, and solid for turning. The comparison with the usual time is in the line under the clock. A solve that was given up is a whole circle of the steps it reached.
- Each step's time and name (Cross, F2L as one, OLL, PLL) then stand beside their own part of the ring. The cube and its ring step back for them, to about four fifths of their size, and grow back for the next scramble; nothing else on the page moves. The times never touch each other, the ring, the clock, the battery or the edge, for any split (`standAround` in `src/ui/steps.ts`, `stepBack` in `src/ui/CubeStage.tsx`). A step that took no time says "Skip"; one that wasn't reached has no time. Tapping a time or a section opens that step in the review.
- What had to be done again after a mistake is a red piece of its own, where it happened, with "Redo" beside it. No step's time includes it, and tapping it opens the moment it went wrong.
- The cube never covers any of the ring, however it's held or turned (`src/ui/CubeStage.tsx`), and the ring itself never needs more room than the cube's own square: a few points thick, just outside the cube's furthest corners.
- Skipped steps, DNFs and a cube held at any angle must still look right.

## Solve review

The cube replays the solve as fast as it was and held as it was, waiting included. Below it, one bar made of the steps (cross, four pairs, OLL, PLL), as wide as the time they took, pale for thinking and solid for turning. Drag its knob and a layer turns part of the way under the finger, then falls into place.

Under the bar, every step by name in its colour: Cross, 1 to 4, OLL, PLL. Tapping one brings the cube to the turn that matters in it and leaves it standing there. A dot under a name: there's something to learn, until that's been redone. While the cross or a pair is looked at on its own, only its pieces are in colour, so "the corner" can't be mistaken, and at a case only what tells it.

A mistake (`src/review/mistakes.ts`) is a red step of its own, "!", between the others: something that broke what was already done, so that it had to be done again. It lasts from where the step it happened in began until everything was whole again, so the step itself is only the go that did it, and the steps and mistakes add up to the solve. It says which turn went wrong, if that's sure, and what had to be redone. An algorithm or a pair that breaks things only on the way isn't one, nor is a wrong turn taken back. The film opens a second before the slip.

It opens at the moment the takeaway is about, or on the step that was tapped. For the chosen step:

- Its time, and how much of it was looking (before the first turn, and every stop) and how much was turning.
- What to take from it, in one or two lines, if there's anything.
- **You** and **Best**, below each other: the turns of both in the same patterns, how many there are, and a tick if theirs were as good. In a cross a dot in its colour marks the turn that brings each edge home. A long row of algorithms is "Your own way", and an OLL or PLL in more looks is named: "T, then Ub".

Nothing plays by itself. "‹ play ›" sits beside the speed. At the bottom one white button: "Redo the cross", "Redo this PLL" where something was better, otherwise the next step that has something, "Next: PLL", and "Done" at the end. A long search for a pair opens the look-ahead exercise with that very pair. A step they had help with isn't judged: a helped OLL or PLL is the case to practice while it's fresh. Once in a solve it says that a pair was already together while a harder one was done.

**The speed** goes from 0.1× to 2× in tenths, on a slider that's always in view above the button, beside play; each tenth is felt, and it works while playing. Slower is for the turns: a wait never takes longer than it really did. The speed is kept. The lessons have the same slider with a speed of their own, which leaves the time to read alone.

**A better way** is never a film to memorize. The review says it in one sentence. For OLL and PLL it names the algorithm ("This was a T perm.") and shows its turns; tapping them opens the case in Train. The button goes straight to the real cube: a few turns bring it back to that very cross or pair, or set up the case. Then they choose, before every go:

- **Better way** leads them through it on their own cube, one turn at a time. All the turns are in view in their patterns, with the one that's due large above them, and one thought stays for as long as its pattern takes.
  - Cross: which edge, and what happens to it.
  - Pair: hide, line up or drop in, in a few words, the same for the same case every time.
  - OLL, PLL: what to know the case by, then one thought per bracket, by name or by feel (`src/lastlayer/handles.ts`).

  Afterwards what to remember stays, with "Now alone.", and the way back starts after two seconds. Being led counts as learning, never as knowing.
- **Try it myself**: a moment after they stop, one thought comes and the cube fades to what it's about. "Hint" gives it at once. "Help" shows the turns, which stay until they're done. Tapped, both are silent. A wrong turn isn't mentioned until they ask.

An easier algorithm for a case they know is tried first, and then they choose: "Use this one" or "Keep mine".

| Step | Better way |
| --- | --- |
| Cross | The easiest of the shortest routes, if theirs took longer |
| Pair, found late | The end of the step before once more, with this pair's pieces in colour and the rest faint, then how it goes in |
| Pair, anything else | A shorter or smoother way in |
| PLL | In one look if it took more: what to see, then the algorithm in the pieces it's learned in |
| OLL, PLL done with an awkward algorithm | A clearly easier one, until they've chosen it or kept theirs |
| OLL | In two looks if it took more. In one look only for a case they know, or once every PLL is known |

It's the drill screen from Train, coach included. Once it's gone right alone, it's back to the review, where the button goes on to the next step.

Another algorithm is theirs to choose, once they've felt it: the white button is "Use this one", with "Again" and "Keep mine" below the turns. Either choice goes back to the review, and nothing is suggested for that case again.

The corner has the date, a few facts, the scramble with "Solve it again", penalties and delete. What an imported solve doesn't have isn't mentioned.

## Train

At the top the time they're working towards, "Under 40"; tapping it changes it. Below it four rows with a small cube each and clear space between them: Cross, F2L, OLL, PLL, each with what it takes on average and what it may take for that time, or a tick if it's fast enough. The one with the most to win stands out. Before there are solves, only what each may take. Today's session is the one main button, at the bottom above the tabs like every other main button, with one line above it on what it starts with and why: this week's focus, in the words Progress has for it, for as long as that's over the goal.

**Today's session** takes 5, 10 or 20 minutes and runs its parts one after another, with real solves at the end. If they stop for over a second in their crosses, four of those come first; the weakest part gets up to four minutes. Between two parts nothing has to be tapped, and leaving it keeps the place: the button then says "Continue".

There are two kinds of screen for all teaching, in `src/pages/coach`, and both look the same wherever they're opened from, a review, a session, a step or a case. One line under the cube, the turns or empty places for them in the middle, one button at the bottom.

- **Seeing** (`WalkPage`): the look back after a go, a case that's new, and the choice between two algorithms.
- **Doing** (`Trainer`): the cube goes from where it is to the next exercise in a few guided turns, naming the hold until it's right; solve it; see how it went; on to the next, without touching the screen.

- **Cross**: everything black but the cross edges and their centres. How many turns away it is follows how it goes, or is chosen along the bottom. Plan as long as you like: an empty place shows for every turn it takes, and fills as you turn. After a few seconds without a turn one thought comes by itself, with the cube faded to what it's about. For the cross, the place each edge goes to is marked in that edge's colors, with an arrow from the edge to there until an arrow for the turn takes over. The same thought comes for a pair and for what to know an OLL or PLL by. Turns only come with "Help". Afterwards it says "4 turns. All planned." or "You planned 2.", with the edge that came next lit. The eye, top right, is from memory: the cube goes dark at the first turn. It switches itself on once a length goes well three times, and a dark one that goes well three times brings the next length.
- **F2L**: "Look ahead" and "One pair". It opens on "Look ahead" while finding pairs takes longer than it may, otherwise on "One pair", which picks pairs with too many turns or slow turning.
- **Look ahead** (`LookAhead`, item `look:ahead`, also at `train/case/look%3Aahead`): all four pairs after a cross, slowly and without stopping. The pair that goes in is faint and the next one bright: "Put green-red in, eyes on green-orange.", then "Now watch blue-red." The ring around the cube is the round, four parts that fill as the pairs go in, and it's the pace: bright on every beat and fading until the next, from their first turn. The pace is seen, never heard, and nothing vibrates. It starts a little under how fast they turn the pairs in solves. A stop is two and a half beats without a turn, counted as it happens ("1 stop.") and kept by where it was: before a pair began, or inside one. After two seconds it shows where the next pair is. After the round the ring has every pair as long as it took, pale for as long as they'd stopped, with "No stops. Faster next." or "2 stops. Slower next." and one line, "Longest 3.1 s before blue-red." No stops makes the next round a little faster, one stop keeps the pace, more make it slower. A round is practice and never a solve in Progress. Before the first round the line is "A turn on every pulse, and no stops."
- **Afterwards**, for both: "4 turns. You used 8." A cross forgives a turn that's taken straight back. If it was good, one turn over included, the first turn of the next one shows at once. Otherwise it stands still at the one moment to learn from: a sentence, the pieces it's about, and an arrow for the turn that would have been better. Any turn begins the way back, and then they choose: once more alone, or led.
- **OLL**: every case as a small cube, the most useful first, in parts by the shape on top: "Two looks" first, then line, L and dot, with the top in yellow and gray so the pattern can be read at a glance. A known case has a tick, one that keeps going wrong a red dot. Ten in a row without a mistake in solves turns a case half as bright; one mistake brings it back. The button teaches the next case until two are known or begun; from then on it practices those, mixed, for as long as you like.
- **PLL**: full PLL, one perm at a time (`pathOf` in `src/training/path.ts`, `src/pages/train/Path.tsx`). The one to learn now stands first and large: its picture, "T perm", and one line, which is how often it comes up, "Again tomorrow." while it waits for its check, "Once from memory." when that's due, or why it's easier than theirs. Below it "Known" with how many of the 21, bright, each opening its case page, and "Later", dim and not to be pressed, in the order they'll come.
  - The order: the six that two looks need (T, Ua, Ub, Y, Z, H), most common first, then the rest by what a perm saves per solve for what it takes to learn (`learningOrder` in `src/lastlayer/order.ts`).
  - The next one opens only once the last has stuck: three alone in a row, right first try the next day and again two days on, or done in one look in a solve. Until then there's nothing new to start. What their solves show they know, or they say they know, is skipped. One that was begun out of turn is finished first.
  - A perm they know with a clearly easier algorithm than theirs is a step too: "Learn the easier Ja perm", with "Keep mine" below, which isn't asked again. So is one they chose another algorithm for under ⋯; while a new perm is still being finished it has a line under it in Known. A changed algorithm has stuck after three in a row with it, in practice or in solves; two of the last three the old way bring it back.
  - The button: "Learn T perm" opens its case page; "Check T perm" goes straight to the cube, from memory; with nothing to do today it's "Practice", the known ones mixed. Today's session and practice by cost begin no perm that waits.
- **Case page**: its name, what to know it by, the idea in one line, and one line per bracket: the turns, and one thing to think. Tapping one plays it, with the pieces it moves in colour. The cube shows only what the case is known by. Where the top has to be turned before it, that's said and done first. Under ⋯ are the other algorithms, theirs marked, and the one chosen there is taught everywhere. If one is clearly easier than theirs it's at the top, with the reason, until they choose it or keep theirs. "I know it" is believed until a go shows otherwise. Below the turns are how often it was done in solves, the average, seeing and turning, and how often it went wrong; practice doesn't count into these, and only stands in for seeing and turning until the first solve with it.
- **Setting up a case**: the turns that bring the case onto the cube are large, under "Set it up first." (with "yellow up, green facing you" until the cube is held that way). The cube has every color then, and the algorithm isn't on screen yet, so nobody takes these turns for it. Once the case is there the cube fades to what matters and the algorithm appears in its parts. The first of two looks (dot, line, L) has any corners, so it's told by its edges alone: "Dot. Any side."
- **Practicing a case**: shown twice, once with help at hand, then from memory until it's gone right three times in a row (the three dots). Cases that look alike come in between, and mixing them up says so: "That was Ja." A bracket that went wrong twice comes first, alone, until it's right three times, and then the whole; that never counts as knowing the case. For a PLL that brings the cube back when it's done twice, the set-up is the algorithm itself. The line, the L and the dot go on with the corners from where the cube is. Seeing it and turning it are timed apart. During the setup turns nothing says which case is coming, unless it's the one being learned.

## Progress

From the top, each only when there's enough to say it honestly:

- This week's focus: one line, how it compares with last week, and "Practice". See below.
- The average of 50 (12 or 5 until then). Tapping it shows every average with its best, and the days practiced.
- One line: what changed most, if something really did; otherwise how often the goal was already reached; otherwise nothing.
- "Last 50" or "All", from 100 solves. The steps, their sheets and the chart all go by it.
- What cross, F2L, OLL and PLL take on average: seconds looking, seconds turning and both together, over a bar of the two in the step's colour, looking pale and turning solid. All bars are on one scale. It goes by solves whose turns are known, without DNFs, and a skipped step counts as nothing, so the four and the mistakes add up. How many mistakes there were, and what one costs, is one line below, only if there were any.
- Tapping a step opens its sheet: the average, looking, turning, turns and turns a second; the four pairs, for F2L; looking and turning over time in at most 16 columns, which read out when touched; what to get it to for the goal, and whether by looking less or turning faster if one clearly has more in it (from 20 solves); and "Practice".
- "Algorithms", with how many of the 78 are known. It opens every PLL or OLL as a small cube, in groups with the worst first: mess up, slow, learning, known, good, not learned yet. Below each are how often it was done in solves and the average; tapping one opens its case page.
- Every solve as a dot, a line through them, a band where 8 in 10 lie, and a ring for each record. The goal is a dotted line that says how many weeks it's away, but only when the last six weeks show it. Tapping that changes the goal; touching the chart reads a solve.
- If the solves are only on this phone, or the backup hasn't worked for a day: one line that opens the backup.
- Every solve. Tapping one opens its review. Swipe to delete, with undo. Only the rows near the screen exist, so 10,000 are as quick as ten.

The goal is under 40 until they choose one, then under 30, and from there on the next whole five seconds. A step may take a fixed share of it (`SHARES` in `src/training/targets.ts`), the same here, on Train and in practice.

**How a case stands** (`src/training/record.ts`) comes from every solve whose turns are known, and changes as soon as one is done:

| Group | When |
| --- | --- |
| Mess up | It went wrong twice or more in the last eight |
| Slow | Done three times or more, and the average is over 1.3 times what they usually take for as many turns in that step |
| Learning | Practiced, and not known yet |
| Known | Done in one look once or twice, or known from practice or because they say so |
| Good | Done three times or more, and none of the above |
| Not learned yet | Never done in one look |

Once in a solve is enough to know a case, for good. An OLL done edges first counts for the two cases it's made of and says nothing about its own. A PLL done in two counts as going wrong only once it's known. The average is over the latest twelve, without the fastest and the slowest from five on.

**Weekly focus** (`src/training/week.ts`): the one thing furthest over what the goal allows, named with the number that matters: "Pairs: 9 s of looking over your 40 s pace", "Cross: 3 s over your 40 s pace", "T perm: wrong 3 of 8 times". It isn't a second way of working out what's weak: it's the worst of the weak spots that practice goes by (`weakSpots`, the latest 25 solves against the same shares of the goal), where pairs are already looking or turning, and OLL and PLL say which of the two if one clearly loses it. A last-layer case that keeps going wrong ("Mess up" below) takes its place if it costs more in an average solve, or at least half of what its own step is over.

- It's chosen once every solve has been looked at, and then stays from Monday to Sunday in local time (the app's days begin at four, so Sunday night belongs to Sunday), whatever later solves say. What's kept is one note a week, `week-focus-<week>`, with the week and what it's about; solves are only read.
- Under the line: "1.2 s faster than last week", "0.4 s slower than last week" or "Same as last week", from the solves of each week, bright if it's better; for a case, "Right 3 of 4 times this week". Nothing with fewer than three solves in either week.
- "Practice" starts today's session, which begins with it: before the crosses a session warms up with, and with nothing else taking turns with it. For the pauses between pairs that's "Look ahead" and "No stops" (`LOOK_AHEAD`, `LOOK_PAIRS`: the one place to change is `'finding'` in `exerciseFor`, `src/training/weak.ts`); for a step that needs another case, that case; for a case that goes wrong, that case alone. The line above the button on Train says the same words.
- Once it's within the goal it stays for the rest of the week with a tick, "Pairs: looking within your 40 s pace", without a button, and practice is the usual again.
- With fewer than five solves, or with nothing over the goal, there's no focus and nothing is shown.

Fewer than five solves have no average, so then it's only the algorithms and the list. With none: the cube, "Do your first solve", and quietly "Import earlier ones".

What takes more than a moment is worked out by `overview` in the worker.

## Settings

Three groups without titles: solving (goal, inspection, how long today's session takes), what it says and hears (voice, and vibration in the installed app), and what it keeps (cube, backup, import, export, deleted solves for 30 days). A setting appears once it does something. What a button did is said in its own row, not in a message elsewhere. The voice speaks and listens for “help” and “hint”, all with one switch. Switching it on asks for the microphone and lets it speak. As long as the microphone isn't allowed, a row says so and asks again. "Sounds like" has the name of the voice in use, and opens the English ones this device lets apps use, the best first: tapping one plays a sample and keeps it. If it's deleted later, it's the best one again. The iPhone's downloaded ones are only there in the installed app, and Siri's voices aren't for any app. It's on from the start, because it only helps someone who has not looked for it yet. Turns make no sound, right or wrong: the only other sound is the beat of "Steady" practice.

**Backup** takes three taps besides GitHub's own pages: one opens a new private repository, already named; one opens a new key, already filled in; "Paste the key" does the rest, and brings back what was there. The key is only ever kept on the phone. Where an app may not read what was copied, a field appears instead.

**Import** reads csTimer and the app's own export. If a csTimer session doesn't look like ordinary solves, it asks which to bring in. The same file twice adds nothing.

**Version**, the last line, small and gray: when this version was made, as a date and time. The installed app adds "Up to date", "A newer one begins at the next start", or what kept it from getting the newest. Nothing else about updates is ever shown or asked: the installed app fetches a newer version of everything but its iPhone part from the published site by itself, when it opens or comes back, and begins with it at the next start, or by starting the page anew within some seconds of opening while nothing is going on (a tab or Settings in front, no sheet, no solve, no scramble begun, no coach, nothing being said).

## First time

"Connect cube", and the first scramble is there with "Yellow up, green facing you". No tour. After five solves the app says what to work on first.
