# Cube Coach

A smart-cube trainer for one person, used with a cube in their hands. Read `docs/architecture.md` for the code and `docs/screens.md` for what each page does.

## The rule every page has to pass

**Readable at a glance by someone holding a cube.** They look up from the cube for a second. Whatever page it is, they must know what it is about and what to do without reading.

This has been asked for many times and broken many times by adding "one more line". Treat it as a hard rule, not a preference. A change that breaks it is not done.

1. **One thing per level.** Top to bottom: the cube, what this is (a name or a number), the one thing to do or learn, one button. Nothing else is on the page unless it replaces one of those.
2. **Text budget.** Besides the name and the button: at most one sentence, at most eight words, in the user's plain words. No title above a subtitle above a caption. No gray line over a bold line. No explanatory note beside something that is already shown.
3. **The algorithm is the content.** Where an algorithm is shown, it is the largest text after the name: in order, in its brackets, one bracket after another, broken into lines only between brackets. A trigger's name (sexy, sledge) sits small above its bracket. Nothing is written beside or between the brackets.
4. **Large.** Sized for arm's length: an algorithm never under 22 px, a sentence never under 17 px, and the cube stays big.
5. **Show, don't write.** If the cube's picture, a bar or an arrow can carry it, no text does. Detail a learner doesn't need right now is behind a tap, never beside the main thing.
6. **Words anyone understands.** Short, concrete, unmistakable. If a sentence needs a cuber's glossary or a second read ("Try this H corners."), rewrite it or drop it.
7. **Before adding anything to a page, take something off it.** A new number, line or control needs a reason a learner would look at it during practice. "It could be useful" is not one.

How to check, every time a page changes: take its picture at 402x874 and 375x667, count the text elements, and look at it for two seconds as someone holding a cube. If the eye is pulled to more than one place, it isn't done.

## Also always

- Dark theme only. One real-time renderer for the cube everywhere.
- No sounds for turns, right or wrong.
- Taught on the real cube, never watch-and-memorize.
- Yellow up, green in front is the default hold.
- A round of practice never counts as a solve. Solves are never lost: only read them, and keep what's stored readable by the version before.
- American spelling.
