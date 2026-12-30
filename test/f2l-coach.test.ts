import { describe, expect, it } from 'vitest';
import { type Hold, SOLVING_HOLD, algTurns, heldFace, heldText, rotateHold } from '../src/cube/hold';
import { FACES, SOLVED, applyTurn, applyTurns, formatTurns, fromPieces, invertTurns, parseTurns } from '../src/cube/state';
import {
  type FirstChoice, type PairAttempt, type Reason, SLOTS, type Slot, caseOf, chooseNext, pairCases, pairSolved, practiceAll, practicePair, rankPairs,
  readPairs, reviewPair, waysToSolve, whereNext,
} from '../src/f2l';
import { countTurns } from '../src/solve/solve';

const HOLD = SOLVING_HOLD;
const cube = (held: string, hold = HOLD) => formatTurns(algTurns(held, hold));
const from = (setup: string) => applyTurns(SOLVED, setup);
const cross = (state: string) => [1, 3, 5, 7, 10, 19, 37, 46].every((i) => state[i] === SOLVED[i]);
const status = (state: string, slot: Slot) => readPairs(state)!.find((pair) => pair.slot === slot)!.status;
const readyToGoIn = (state: string, slot: Slot) => ['together', 'ready'].includes(status(state, slot));

function dice(seed: number): () => number {
  let now = seed;
  return () => { now = (now * 1103515245 + 12345) % 2 ** 31; return now / 2 ** 31; };
}

/** A random cube with the cross done. Whether it could be reached by turning doesn't matter here. */
function crossDone(random: () => number): string {
  const shuffled = (list: number[]) => { const left = [...list]; return list.map(() => left.splice(Math.floor(random() * left.length), 1)[0]); };
  return fromPieces({
    cp: shuffled([0, 1, 2, 3, 4, 5, 6, 7]), co: Array.from({ length: 8 }, () => Math.floor(random() * 3)),
    ep: [0, 1, 2, 3, ...shuffled([4, 5, 6, 7, 8, 9, 10, 11])], eo: [0, 0, 0, 0, ...Array.from({ length: 8 }, () => Math.floor(random() * 2))],
  });
}

const A = "U F2 D' B2 U B2 R2 D F2 L2 U2 B2 L' B2 D' R2 F' R2 F' L2 F2 U";
const B = "F2 R2 F2 R2 D' B2 D F2 D' F2 U L2 R2 B' L D2 B L' R' U' B'";
const C = "U B2 D2 R2 B2 D2 R2 F2 U' B2 F2 U B D' R B2 D L F D' F R";

/** Checks the reason against every way the coach would show for the other pairs. */
function whyIsTrue(state: string, hold: Hold, { slot, reason, say, way, next }: FirstChoice): void {
  const after = applyTurns(state, way.turns);
  const others = SLOTS.filter((each) => each !== slot && !pairSolved(state, each));
  const ways = others.flatMap((each) => waysToSolve(state, each, hold));
  const isBack = (each: Slot) => [...each].some((face) => heldFace(hold, face as 'F') === 'B');
  const easiestAfter = (first: Slot, turns: string, then: Hold) => Math.min(...SLOTS.filter((each) => each !== first)
    .flatMap((each) => waysToSolve(applyTurns(state, turns), each, then, 1)).map(({ effort }) => effort));
  const isTrue: Record<Reason, () => boolean> = {
    only: () => others.length === 0,
    together: () => status(state, slot) === 'together',
    ready: () => status(state, slot) === 'ready' && way.count <= 4,
    'readies-next': () => !readyToGoIn(state, next!.slot) && readyToGoIn(after, next!.slot) && say.includes(next!.name),
    'fewest-turns': () => ways.every(({ count }) => count > way.count),
    'fills-back': () => isBack(slot) && !way.rotation && others.some((each) => !isBack(each)),
    'no-rotation': () => !way.rotation && ways.every(({ rotation }) => rotation !== null),
    frees: () => {
      const [, name, what] = /frees the (\S+) (pair|corner|edge)\.$/.exec(say)!;
      const [now, then] = [state, after].map((at) => readPairs(at)!.find((pair) => pair.name === name)!);
      return (['corner', 'edge'] as const).every((piece) => (what === piece || what === 'pair'
        ? now[piece].at === slot && then[piece].at === 'top' : now[piece].at !== slot));
    },
    easiest: () => ways.every(({ effort }) => effort >= way.effort),
    'easier-next': () => rankPairs(state, hold).slice(1)
      .every((other) => easiestAfter(other.slot, other.way.turns, other.way.hold) > easiestAfter(slot, way.turns, way.hold)),
    short: () => say.includes(`${way.count} turns`),
  };
  expect(isTrue[reason](), `${state} ${say}`).toBe(true);
}

describe('which pair to do next', () => {
  it('is the easy one, or the one that readies the next', () => {
    expect(chooseNext(from(B), HOLD)).toMatchObject({ slot: 'BL', reason: 'together', say: 'Blue-orange first: it’s already together.' });
    const choice = chooseNext(from(C), HOLD)!;
    expect(choice).toMatchObject({ slot: 'BR', reason: 'readies-next', say: 'Blue-red first: it gets green-orange ready to go in.' });
    expect(readyToGoIn(from(C), 'FL')).toBe(false);
    expect(readyToGoIn(applyTurns(from(C), choice.way.turns), 'FL')).toBe(true);
    expect(chooseNext(SOLVED, HOLD)).toBeNull();
    expect(chooseNext(from('U'), HOLD)).toBeNull();
  });

  it('goes by the easiest way each pair has, and doesn’t break up one that’s made', () => {
    const slots = (state: string) => rankPairs(state, HOLD).map(({ slot }) => slot);
    expect(slots('UULUUURURBRULRBDRRUFDFFFDRLFDBLDFFLUFLBBLDLDRBBLRBDFBD')[0]).toBe('FR');
    expect(slots('FULUUULUULRBFRFBBUUFBBFRLDUFRRFDLRDFRLFDLRDLDDBDDBLRBB')[0]).toBe('FL');
    // Another takes a little less work, but this one's ready and the other would split it.
    expect(chooseNext('UUDUUULUFRRLDRBRLUUFDLFFFLUDFFRDBDRRLLFFLDBDLBBBDBRBBR', HOLD)).toMatchObject({ slot: 'BR', reason: 'together' });
  });

  it('gives true reasons, and beats solving them in a fixed order', () => {
    const random = dice(5);
    const totals = { chosen: 0, fixed: 0 };
    for (let n = 0; n < 10; n++) {
      const start = crossDone(random);
      let [state, hold] = [start, HOLD];
      for (let choice = chooseNext(state, hold); choice; choice = chooseNext(state, hold)) {
        const after = applyTurns(state, choice.way.turns);
        expect(pairSolved(after, choice.slot)).toBe(true);
        expect(choice.say.split(' ').length).toBeLessThanOrEqual(14);
        whyIsTrue(state, hold, choice);
        // A pair that's already together isn't broken up, unless another is as quick or helps the next one.
        if (choice.reason !== 'only' && SLOTS.some((slot) => status(state, slot) === 'together')) {
          expect(['together', 'ready', 'readies-next'], `${state} ${choice.say}`).toContain(choice.reason);
        }
        // Asking again afterwards gives the same next pair, and so does looking ahead.
        expect(whereNext(state, choice.way)?.slot).toBe(choice.next?.slot);
        expect(chooseNext(after, choice.way.hold)?.slot).toBe(choice.next?.slot);
        totals.chosen += choice.way.count;
        [state, hold] = [after, choice.way.hold];
      }
      expect(SLOTS.every((slot) => pairSolved(state, slot))).toBe(true);

      state = start;
      for (const slot of SLOTS) {
        const [way] = waysToSolve(state, slot, HOLD, 1);
        if (way) { state = applyTurns(state, way.turns); totals.fixed += way.count; }
      }
    }
    expect(totals.chosen).toBeLessThan(totals.fixed * 0.9);
  }, 20_000);
});

describe('reasons that used to be wrong', () => {
  const held = { orange: { up: 'D', front: 'L' }, blue: { up: 'D', front: 'B' }, green: HOLD } as const;
  it.each([
    ['another pair takes fewer turns', 'UULUUUUUDRRBBRDDRUFFBFFRLLRFDFBDFFRRLLLLLLRDDDBBFBBBDU', 'orange'],
    ['another pair takes fewer turns', 'RUUUUULUDLRBDRRRBFDFFFFLLDBUBUBDLDLDFLBFLRBRFLBUDBDRFR', 'green'],
    ['another pair is easier', 'BURUUUUURFRBDRDLLRLFUBFFLRBUBDDDFDRFDLBDLLFRFUBRLBBDFL', 'blue'],
    ['the piece goes into another slot', 'BUDUUUDUURRFRRLRBFRFFLFFLDBDFURDDFRDULBLLBUBBLBLDBFRDL', 'green'],
    ['the piece goes into another slot', 'FULUUUUULURURRBDBBRFFLFFFBBDLRDDDLDURLFLLFBFLBBDRBDRRD', 'green'],
    ['the next pair is another one', 'DUUUUUDUURRRDRRUDLBFFFFFFFLRLFRDBUBDRLLLLRBDDBBBBBDFLL', 'orange'],
  ] as const)('%s', (_, state, front) => {
    const choice = chooseNext(state, held[front])!;
    whyIsTrue(state, held[front], choice);
    expect(whereNext(state, choice.way)!.slot).toBe(choice.next!.slot);
  });
});

describe('looking ahead', () => {
  it('says where the next pair will be', () => {
    const [way] = waysToSolve(from(A), 'BL', HOLD, 1);
    expect(way.held).toBe("U R' U' R");
    const look = whereNext(from(A), way, 'FL')!;
    expect(look.ask).toBe('Where’s the green-orange edge now?');
    expect(look.answer).toBe('On top, on the right. Its corner’s on top, back left.');
    // Checked on the stickers: the edge between yellow and orange, the corner between yellow, blue and red.
    const letters = (facelets: number[]) => facelets.map((i) => look.state[i]).sort().join('');
    const sides = (facelets: number[]) => facelets.map((i) => FACES[Math.floor(i / 9)]).sort().join('');
    expect([letters(look.edge.after), sides(look.edge.after)]).toEqual(['FL', 'DL']);
    expect([letters(look.corner.after), sides(look.corner.after)]).toEqual(['FLU', 'BDR']);
  });

  it('knows which pieces never move', () => {
    const random = dice(9);
    let still = 0;
    for (let n = 0; n < 15; n++) {
      const start = crossDone(random);
      const choice = chooseNext(start, HOLD);
      const look = choice && whereNext(start, choice.way);
      if (!look) continue;
      for (const piece of [look.corner, look.edge]) {
        let state = start;
        const stays = parseTurns(choice.way.turns).every((turn) => {
          state = applyTurn(state, turn);
          return piece.before.every((i) => state[i] === start[i]);
        });
        if (piece.still) { still++; expect(stays).toBe(true); expect(piece.after).toEqual(piece.before); }
      }
      if (look.corner.still !== look.edge.still) expect(look.first).toBe(look.corner.still ? 'corner' : 'edge');
    }
    expect(still).toBeGreaterThan(0);
  });

  it('has nothing to ask after the last pair', () => {
    const state = from("L D2 L' D2");
    expect(whereNext(state, waysToSolve(state, 'FL', HOLD, 1)[0])).toBeNull();
  });
});

describe('reviewing a pair', () => {
  /** Quarter turns, as the cube reports them, with a gap in milliseconds before each. */
  function attempt(start: string, held: string, gap: (i: number) => number, more: Partial<PairAttempt> = {}): PairAttempt {
    const turns = cube(held).split(' ').flatMap((turn) => (turn.endsWith('2') ? [turn[0], turn[0]] : [turn]));
    let now = 5000;
    return { start, turns: turns.join(' '), times: turns.map((_, i) => (now += gap(i))), from: 5000, hold: HOLD, ...more };
  }
  const steady = (first: number) => (i: number) => (i ? 250 : first);
  const joined = from("L D2 L' D2");

  it('leaves a good one alone', () => {
    expect(reviewPair(attempt(joined, "U R U' R'", steady(500)))).toMatchObject({
      slot: 'FL', name: 'green-orange', turns: 4, rotations: null, time: 1250, pace: 250, costs: [], better: null, say: 'Clean.',
    });
    // Two turns more than the best way isn't worth a word.
    const start = from("L D' L' D L D' L' D2");
    const [best, ...others] = waysToSolve(start, 'FL', HOLD);
    const longer = others.find((way) => way.count === best.count + 2)!;
    expect(reviewPair(attempt(start, longer.held, steady(500)))).toMatchObject({ turns: best.count + 2, say: 'Clean.', better: null });
  });

  it('names only what cost most', () => {
    const search = reviewPair(attempt(joined, "U R U' R'", steady(2300)))!;
    expect(search.costs).toEqual([{ kind: 'search', ms: 2050, from: 0, to: 1 }]);
    expect(search.say).toBe('Finding this pair took 2.3 seconds. Look for it while the last one closes.');
    expect(search.better).toBeNull();

    const loop = reviewPair(attempt(joined, "U2 F' U2 F R U' R' U R U' R'", steady(500)))!;
    expect(loop.costs[0]).toMatchObject({ kind: 'loop', from: 2, to: 9 });
    expect(loop.say).toBe('6 turns brought the pair back to where it was. They were already together: just open orange, not green.');
    expect(loop.better!.held).toBe("U R U' R'");

    const pause = reviewPair(attempt(from("L D L' D' L D' L' D2"), "R U' R' U2 R U R'", (i) => (i === 3 ? 1700 : 250)))!;
    expect(pause.costs).toEqual([{ kind: 'pause', ms: 1450, from: 3, to: 4 }]);
    expect(pause.say).toBe('Stopping partway cost 1.4 seconds. The edge showed orange on its side: open orange.');
  });

  it('mentions turning the cube only if it’s known and wasn’t needed', () => {
    const start = from(invertTurns(cube("U R' U' R")));
    const holds = [{ at: 5400, hold: rotateHold(HOLD, 'x', 1) }, { at: 5900, hold: rotateHold(HOLD, 'y', 1) }];
    const known = reviewPair(attempt(start, "U R' U' R", steady(1600), { holds }))!;
    expect(known).toMatchObject({ rotations: 1, say: 'No need to turn the cube: this pair drops in at the back.' });
    expect(known.better!.rotation).toBeNull();
    const unknown = reviewPair(attempt(start, "U R' U' R", steady(1600)))!;
    expect(unknown.rotations).toBeNull();
    expect(unknown.say).toMatch(/^Finding this pair took/);
  });

  it('blames turning the cube only when the best way doesn’t', () => {
    const start = 'UUFUUUUUDRRLRRLFFRFFBFFBURDRDRFDDDDBLLLLLLLRFDBBDBBUBB';
    const [best, ...others] = waysToSolve(start, 'BR', HOLD);
    expect(best.rotation?.text).toBe('y');
    expect(others.some(({ rotation, count }) => !rotation && count <= best.count + 2)).toBe(true);
    const holds = [{ at: 6600, hold: best.hold }];
    const review = reviewPair(attempt(start, heldText(HOLD, best.turns), steady(2300), { holds }))!;
    expect(review).toMatchObject({ rotations: 1, better: null });
    expect(review.costs.map(({ kind }) => kind)).toEqual(['search']);
  });

  it('counts extra turns from three up', () => {
    const start = from("L D' L' D' F L' F' L D'");
    const best = waysToSolve(start, 'FL', HOLD, 1)[0];
    const detour = "U R U2 R' U2 F' U F";
    const rest = waysToSolve(applyTurns(start, cube(detour)), 'FL', HOLD, 1)[0];
    const review = reviewPair(attempt(start, `${detour} ${rest.held}`, steady(400)))!;
    expect(review.turns).toBe(countTurns(cube(`${detour} ${rest.held}`)));
    expect(review.costs[0].kind).toBe('turns');
    expect(review.say).toMatch(new RegExp(`^A good way takes ${best.count} turns, not ${review.turns}\\.`));
  });

  it('says what was left to do, if they stopped with a side open', () => {
    const stopped = (held: string, at: number) =>
      reviewPair(attempt(applyTurns(SOLVED, invertTurns(cube(held))), held, (i) => (i === at ? 2450 : 250)))!.say.replace('Stopping partway cost 2.2 seconds. ', '');
    expect(stopped("U R U' R'", 2)).toBe('They were already together: slide them into the gap and close.');
    expect(stopped("U R U' R'", 3)).toBe('They were already together: only closing was left.');
    // The corner has only just met its edge: there's a second opening to come.
    expect(stopped("U' R U2 R' F' U2 F", 2)).toBe('They’d just met: slide them clear before you close.');
    expect(stopped("F' U F R U2 R'", 1)).toBe('They’d just met: slide them clear before you close.');
    expect(stopped("U' R U' R' U R U' R'", 2)).toBe('Before you open a side, know how you’ll close it.');
  });

  it('doesn’t call a slow pair clean because it was evenly slow', () => {
    const held = "U' R U' R' U R U' R'";
    const evenly = (ms: number) => reviewPair(attempt(applyTurns(SOLVED, invertTurns(cube(held))), held, () => ms))!;
    expect(evenly(1700)).toMatchObject({
      time: 13600, better: null, say: '8 turns took 14 seconds. Plan the whole way first, then turn without stopping.',
    });
    for (const ms of [1200, 1700, 2500]) expect(evenly(ms).costs.map(({ kind }) => kind)).toEqual(['slow']);
    expect(evenly(700).say).toBe('Clean.');
    // One real stop among slow turns is still a stop.
    const one = reviewPair(attempt(applyTurns(SOLVED, invertTurns(cube(held))), held, (i) => (i === 4 ? 5000 : 900)))!;
    expect(one.costs[0]).toMatchObject({ kind: 'pause', from: 4 });
  });

  it('sees a pair taken out and put back, though the turns cancel out', () => {
    const again = reviewPair(attempt(joined, "U R U' R' R U R' U' U R U' R'", steady(500)))!;
    expect(again.costs[0].kind).toBe('loop');
    expect(again.say).toBe('6 turns brought the pair back to where it was. They were already together: just open orange.');
    const late = reviewPair(attempt(from("L D L' D' L D' L' D2"), "R U' R' U2 R U R' R U2 R' R U2 R'", steady(500)))!;
    expect(late.say).toBe('6 turns brought the pair back to where it was. It was already in.');
  });

  it('needs a pair that was really solved', () => {
    expect(reviewPair(attempt(joined, 'U', steady(500)))).toBeNull();
    expect(reviewPair(attempt(joined, "U R U'", steady(500)))).toBeNull();
    expect(reviewPair(attempt(from('U'), "U R U' R'", steady(500)))).toBeNull();
  });
});

describe('practice', () => {
  it('sets up any case in any slot in a few turns, and keeps everything else', () => {
    const random = dice(3);
    let turns = 0;
    let state = SOLVED;
    for (const slot of SLOTS) {
      for (const { id, level } of pairCases()) {
        const practice = practicePair(state, HOLD, { slot, case: id }, random);
        expect(applyTurns(state, practice.setup!.turns)).toBe(practice.state);
        expect(practice.setup!.held).toBe(heldText(HOLD, practice.setup!.turns));
        expect(practice).toMatchObject({ slot, case: id });
        expect(caseOf(practice.state, slot)).toBe(id);
        expect(SLOTS.filter((each) => pairSolved(practice.state, each))).toEqual(SLOTS.filter((each) => each !== slot));
        const [way] = waysToSolve(practice.state, slot, HOLD, 1);
        const bare = (text: string) => text.replace(/^(D2?'? )/, '');
        if (level > 1) expect(bare(invertTurns(practice.setup!.turns))).not.toBe(bare(way.turns));
        turns += practice.setup!.count;
        // Carry on from the solved pair, as a drill does.
        state = applyTurns(practice.state, way.turns);
      }
    }
    expect(turns / (4 * 41)).toBeLessThan(10);
  });

  it('picks by level, or traps a piece in another slot', () => {
    const random = dice(4);
    for (let n = 0; n < 12; n++) {
      const level = ([1, 2, 3] as const)[n % 3];
      const id = practicePair(SOLVED, HOLD, { level }, random).case;
      expect(pairCases().find((each) => each.id === id)!.level).toBe(level);
      const trapped = practicePair(SOLVED, HOLD, { case: 'elsewhere' }, random);
      expect(status(trapped.state, trapped.slot)).toBe('elsewhere');
      expect(cross(trapped.state)).toBe(true);
    }
    expect(() => practicePair(SOLVED, HOLD, { case: 'nonsense' }, random)).toThrow();
  });

  it('leaves the way there to the scrambler when the cross isn’t done', () => {
    const practice = practicePair(from("R U F2 L B' D"), HOLD, { slot: 'BL', level: 2 }, dice(8));
    expect(practice.setup).toBeNull();
    expect(cross(practice.state)).toBe(true);
    expect(status(practice.state, 'BL')).not.toBe('solved');
  });

  it('mixes up all four pairs', () => {
    const random = dice(6);
    for (let n = 0; n < 10; n++) {
      for (const easy of [true, false]) {
        const { state, setup } = practiceAll(SOLVED, HOLD, easy, random);
        expect(applyTurns(SOLVED, setup!.turns)).toBe(state);
        expect(setup!.count).toBeLessThanOrEqual(20);
        expect(SLOTS.some((slot) => pairSolved(state, slot))).toBe(false);
        expect(SLOTS.some((slot) => readyToGoIn(state, slot))).toBe(easy);
      }
    }
  });
});
