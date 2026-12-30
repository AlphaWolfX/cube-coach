import { describe, expect, it } from 'vitest';
import {
  type CrossReview, type Pair, crossAgain, crossTurnsLeft, nextCross, pairAfter, planCross, reviewCross, routesForPair,
} from '../src/cross';
import { mergeTurns } from '../src/cross/merge';
import { SOLVING_HOLD, heldText } from '../src/cube/hold';
import {
  FACES, SOLVED, type Turn, applyTurn, applyTurns, formatTurn, formatTurns, invertTurns, parseTurns,
} from '../src/cube/state';

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}
const QUARTERS = FACES.flatMap((face) => ([1, 3] as const).map((quarters): Turn => ({ face, quarters })));
const randomTurns = (random: () => number, length: number): Turn[] =>
  Array.from({ length }, () => QUARTERS[Math.floor(random() * QUARTERS.length)]);
const scrambled = (random: () => number) => randomTurns(random, 30).reduce(applyTurn, SOLVED);
/** The four white edges beside their centres, straight from the letters. */
const crossDone = (state: string) => [[1, 46], [3, 37], [5, 10], [7, 19]].every(([white, side]) =>
  state[white] === 'U' && state[side] === SOLVED[side]);

const on = (scramble: string, attempt: string) => reviewCross(applyTurns(SOLVED, scramble), attempt);
const lefts = (review: CrossReview) => [review.best, ...review.turns.map(({ left }) => left)];

describe('counting turns the way a person does', () => {
  const merged = (text: string) => mergeTurns(parseTurns(text)).map(({ code, from, to }) => [FACES[Math.floor(code / 3)] + (code % 3), from, to]);

  it('joins quarter turns, also when both sides turn together', () => {
    expect(merged('R R')).toEqual([['R1', 0, 2]]);
    expect(merged('R L R L')).toEqual([['R1', 0, 3], ['L1', 1, 4]]);
    expect(merged("U R R' U")).toEqual([['U1', 0, 4]]);
    expect(merged("F F' ")).toEqual([]);
    expect(merged("D' R R R")).toEqual([["D2", 0, 1], ['R2', 1, 4]]);
  });

  it('leaves the cube the same', () => {
    const random = seeded(3);
    for (let i = 0; i < 40; i++) {
      const raw = randomTurns(random, 25);
      const text = mergeTurns(raw).map(({ code }) => formatTurn({ face: FACES[Math.floor(code / 3)], quarters: ((code % 3) + 1) as Turn['quarters'] })).join(' ');
      expect(applyTurns(SOLVED, text)).toBe(raw.reduce(applyTurn, SOLVED));
    }
  });
});

describe('reviewing an attempt', () => {
  it('adds up: every turn over the best is one that was wasted', () => {
    const random = seeded(21);
    for (let i = 0; i < 30; i++) {
      const start = scrambled(random);
      // Wander for a while, then finish well.
      const wander = randomTurns(random, 1 + Math.floor(random() * 6));
      const attempt = [...wander, ...planCross(wander.reduce(applyTurn, start)).route.turns];
      const review = reviewCross(start, attempt);
      expect(review.solved).toBe(true);
      expect(review.best).toBe(crossTurnsLeft(start));
      expect(review.turns.reduce((sum, { wasted }) => sum + wasted, 0)).toBe(review.used - review.best);
      for (const { wasted } of review.turns) expect([0, 1, 2]).toContain(wasted);
      if (review.verdict === 'longer') {
        const { offAt, better, takeaway, turns } = review;
        expect(turns.slice(0, offAt!).every(({ wasted, why }) => !wasted || !why)).toBe(true);
        expect(turns[offAt!].wasted).toBeGreaterThan(0);
        expect(turns[takeaway!.turn].why).toMatchObject({ text: takeaway!.text });
        for (const [turn, { from, state, route }] of [[offAt!, better!], [takeaway!.turn, takeaway!.better]] as const) {
          expect(turns.slice(0, turn).map((done) => done.turn).reduce(applyTurn, start)).toBe(state);
          expect(from).toBe(turns[turn].from);
          expect(crossDone(route.turns.reduce(applyTurn, state))).toBe(true);
          expect(route.turns.length).toBeLessThanOrEqual(crossTurnsLeft(state) + 1);
        }
      } else expect([review.offAt, review.better, review.takeaway]).toEqual([null, null, null]);
    }
  });

  it('sees that an edge went in too early', () => {
    const review = on("B' R D'", "R' D R' B R");
    expect([review.best, review.used, review.verdict]).toEqual([3, 5, 'longer']);
    expect(lefts(review)).toEqual([3, 4, 3, 2, 1, 0]);
    expect(review.offAt).toBe(0);
    expect(review.takeaway).toMatchObject({ kind: 'early', turn: 0, text: 'White-red went in too early and had to come out again.' });
    expect(review.better!.route.text).toBe("D R' B");
  });

  it('sees that white was turned for the centres', () => {
    const review = on("U' B' L2 D R", "U D2 B2 U L U2 B' U");
    expect(lefts(review)).toEqual([5, 6, 6, 5, 4, 3, 2, 1, 0]);
    expect(review.takeaway).toMatchObject({ kind: 'centres', turn: 0, text: 'White-green was ready beside white-orange; the centres can wait.' });
    expect(review.better!.route.text).toBe("R' D' L2 B U");
    // One turn puts white-green next to white-orange: then white alone can bring both home.
    const beside = applyTurn(review.better!.state, review.better!.route.turns[0]);
    const bothHome = (state: string) => [7, 19, 3, 37].every((i) => state[i] === SOLVED[i]);
    expect(['', 'U', 'U2', "U'"].some((white) => bothHome(applyTurns(beside, white)))).toBe(true);
  });

  it.each([
    // Yellow has no white edge on it here.
    ['L F', "D2 L F' L'", 'idle', 'Turning yellow here moved no cross edge.', "F' L'"],
    // White-red goes from the yellow side, right way round, to the side it belongs on, wrong way round.
    ["F2 U' B'", "R B R' B U F2", 'flipped', 'Turning red left white-red flipped, so it couldn’t go straight in.', 'B U F2'],
    // Only white-blue was out.
    ['D2 B2', 'F2 L2 F2 L2 B2', 'lifted', 'White-green was already in and could have stayed.', 'B2'],
  ])('%s, then %s: %s', (scramble, attempt, kind, text, better) => {
    const { takeaway } = on(scramble, attempt);
    expect(takeaway).toMatchObject({ kind, text, turn: 0 });
    expect(takeaway!.better.route.text).toBe(better);
  });

  it('doesn’t scold for one extra turn, and still knows where it was', () => {
    const review = on("U' R' U F'", "F R' D' R F2");
    expect([review.best, review.used, review.verdict]).toEqual([4, 5, 'good']);
    expect(review.turns.filter(({ wasted }) => wasted)).toHaveLength(1);
    expect(review.turns.every(({ why }) => why === null)).toBe(true);
    expect(review.takeaway).toBeNull();
  });

  it('is happy with whatever the coach would have done', () => {
    const random = seeded(5);
    for (let i = 0; i < 25; i++) {
      const start = scrambled(random);
      const { best, route } = planCross(start);
      expect(reviewCross(start, route.turns)).toMatchObject({ solved: true, verdict: route.turns.length === best ? 'best' : 'good' });
    }
  });

  it('counts half turns once, and ignores everything after the cross', () => {
    expect(on("F2 R2 D'", 'D F F R R')).toMatchObject({ best: 3, used: 3, verdict: 'best' });
    expect(on('R2 L2', 'R L R L')).toMatchObject({ best: 2, used: 2, verdict: 'best' });
    // The pair after it starts with the side that finished the cross, or the one opposite.
    expect(on("R'", "R R D R'")).toMatchObject({ used: 1, solved: true, verdict: 'best' });
    expect(on("R'", "R L' D L")).toMatchObject({ used: 1, solved: true, verdict: 'best' });
    expect(on('D2', 'R U')).toMatchObject({ best: 0, used: 0, solved: true, turns: [] });
  });

  it('shows how to finish an attempt that stopped', () => {
    const review = on("B R' F'", "F B'");
    expect(review).toMatchObject({ best: 3, used: 2, solved: false, left: 1, verdict: 'best' });
    expect(review.finish!.text).toBe('R');
    expect(on("B R' F'", '')).toMatchObject({ used: 0, left: 3, solved: false, verdict: 'best' });
  });
});

describe('practice', () => {
  it('sets up a cross of the wanted difficulty from any cube, without giving it away', () => {
    const random = seeded(9);
    for (const turns of [1, 3, 4, 5, 6, 7, 8]) {
      for (const from of [SOLVED, applyTurns(SOLVED, 'D2'), scrambled(random)]) {
        const setup = nextCross(from, { turns, random });
        expect(setup.best).toBe(turns);
        expect(crossTurnsLeft(setup.state)).toBe(turns);
        expect(setup.turns.reduce(applyTurn, from)).toBe(setup.state);
        expect(setup.turns.length).toBeGreaterThanOrEqual(7);
        expect(setup.turns.length).toBeLessThanOrEqual(10);
        expect(setup.held).toBe(heldText(SOLVING_HOLD, setup.text));
        // From a solved cross, doing the setup backwards is a way to solve it, but never the best.
        if (from === SOLVED) expect(crossDone(applyTurns(setup.state, invertTurns(setup.text)))).toBe(true);
        expect(setup.turns.length).toBeGreaterThanOrEqual(turns + (from === SOLVED ? 2 : 0));
      }
    }
  });

  it('is repeatable, varied, and mostly leaves the back alone', () => {
    expect(nextCross(SOLVED, { turns: 5, random: seeded(1) })).toEqual(nextCross(SOLVED, { turns: 5, random: seeded(1) }));
    const random = seeded(2);
    const setups = Array.from({ length: 25 }, () => nextCross(SOLVED, { random }));
    expect(new Set(setups.map(({ state }) => state)).size).toBe(25);
    expect(setups.filter(({ text }) => text.includes('B')).length).toBeLessThan(5);
  });

  it('finds crosses that use an idea', () => {
    const random = seeded(4);
    for (const idea of ['park', 'swap', 'chain', 'relative'] as const) {
      const { state, best } = nextCross(SOLVED, { turns: 6, idea, random });
      expect(best).toBe(6);
      expect(planCross(state).route.ideas.map(({ kind }) => kind)).toContain(idea);
    }
  });

  it('brings back an earlier cross for another go', () => {
    const random = seeded(8);
    const start = scrambled(random);
    const solved = planCross(start).route.turns.reduce(applyTurn, start);
    const again = crossAgain(solved, start, { random });
    const whiteEdges = (state: string) => [...state].map((_, i) => [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]]
      .find((slot) => slot.includes(i) && slot.some((k) => state[k] === 'U')) ? state[i] : '.').join('');
    expect(whiteEdges(again.state)).toBe(whiteEdges(start));
    expect(again.turns.length).toBeGreaterThan(crossTurnsLeft(start));
    expect(formatTurns(again.turns)).toBe(again.text);
    expect(crossAgain(start, start, { random }).turns).toEqual([]);
  });
});

describe('the first pair', () => {
  it('knows where turns leave a pair', () => {
    expect(pairAfter(SOLVED, [], 'FR')).toEqual({ corner: 'home', edge: 'home' });
    // Taking the pair out puts both pieces on the yellow side. Turning red the other way leaves them in wrong places.
    expect(pairAfter(SOLVED, parseTurns("R' D R"), 'FR')).toEqual({ corner: 'free', edge: 'free' });
    expect(pairAfter(SOLVED, parseTurns('R'), 'FR').edge).toBe('stuck');
    expect(pairAfter(SOLVED, parseTurns('U'), 'BL')).toEqual({ corner: 'stuck', edge: 'home' });
  });

  it('puts the routes that free the pair first', () => {
    const random = seeded(6);
    for (const pair of ['FR', 'FL', 'BL', 'BR'] as Pair[]) {
      const start = scrambled(random);
      const routes = routesForPair(start, pair, 5);
      const stuck = routes.map(({ pair: spots }) => Object.values(spots).filter((spot) => spot === 'stuck').length);
      expect(stuck).toEqual([...stuck].sort());
      for (const route of routes) {
        expect(crossDone(route.turns.reduce(applyTurn, start))).toBe(true);
        expect(pairAfter(start, route.turns, pair)).toEqual(route.pair);
      }
    }
  });
});
