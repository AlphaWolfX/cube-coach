import { describe, expect, it, vi } from 'vitest';
import { type Hold, SOLVING_HOLD, readAlg } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns, toPieces } from '../src/cube/state';
import { type Review, frameAt, makeReplay, reviewSolve } from '../src/review';
import { crossTurnsLeft } from '../src/cross';
import { plainToSee } from '../src/review/facts';
import { PLL, doing, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';
import type { Recording, Solve } from '../src/solve/solve';

vi.setConfig({ testTimeout: 30_000 });

type Made = { solve: Solve; recording: Recording };
const review = ({ solve, recording }: Made, history: readonly Review[] = []) => reviewSolve(solve, recording, history)!;

/** A solve in held names, evenly turned. `(1.5)` is a stop of that many seconds. */
function told(text: string, gap = 400): Made {
  const alg: string[] = [];
  const stops: Record<number, number> = {};
  let quarters = 0;
  for (const word of text.split(' ')) {
    const stop = /^\((.+)\)$/.exec(word);
    if (stop) { stops[quarters] = Number(stop[1]) * 1_000; continue; }
    alg.push(word);
    const [{ turns }] = readAlg(word, SOLVING_HOLD);
    quarters += turns.length * (turns[0].quarters === 2 ? 2 : 1);
  }
  return doing(alg.join(' '), gap, stops);
}
const without = (text: string) => text.replace(/\(.*?\) /g, '');
const saving = ({ findings }: Review, topic: string) => findings.find((one) => one.topic === topic)?.saving;

const PAIRS = ["U R U' R'", "U' L' U L", "U L U' L'", "U' R' U R"];
const F2L = PAIRS.join(' (1) ');
const SUNE = "R U R' U R U2 R'";
const LAST_LAYER = `(1) ${SUNE} (1) ${PLL.T}`;

/** Words from books and forums. */
const BANNED = /undefined|NaN|null|lookahead|recognition|execution|TPS|fluency|:|;/i;

const random = seeded(2024);
const SOLVES = Array.from({ length: 24 }, (_, i) => {
  const start = applyTurns(SOLVED, randomScramble(random));
  return perform(start, solution(start, random, { crossExtra: i % 4 ? 0 : 5, twoLookPll: i % 3 === 0 }), random);
});

describe('the one takeaway', () => {
  it('is short, true to the numbers, and opens the replay at the right cube', () => {
    const history: Review[] = [];
    let said = 0;
    for (const solve of SOLVES) {
      const now = review(solve, history);
      history.unshift(now);
      if (!now.takeaway) continue;
      said++;
      const { text, at, state, hold, step, cost } = now.takeaway;
      expect(text.split(' ').length, text).toBeLessThanOrEqual(17);
      expect(text).toMatch(/^[A-Z\d].*\d.*\.$/);
      expect(text).not.toMatch(BANNED);
      const { start, end } = now.steps[step];
      expect((start ? start <= at : true) && at <= end).toBe(true);
      expect(frameAt(makeReplay(now), at)).toMatchObject({ state, hold });
      expect(cost).toBeGreaterThan(0);
    }
    expect(said).toBeGreaterThan(20);
  });

  it('opens at the untouched cube for something that starts with the first turn', () => {
    const wrong = "F R U R' U' F'";
    const { takeaway, states } = review(told(`${wrong} (2) ${wrong} f R U R' U' f' U2 (1.5) ${SUNE}`, 300));
    expect(takeaway).toMatchObject({ topic: 'oll-extra', state: states[0] });
    expect(takeaway!.at).toBeLessThan(0);
    const cross = review(told(`F D R' L D2 L' U L D' B D (1) ${F2L} ${LAST_LAYER}`, 500)).takeaway!;
    expect(cross.topic).toBe('cross-turns');
    expect(cross.state).toBe(solvedBy(without(`F D R' L D2 L' U L D' B D (1) ${F2L} ${LAST_LAYER}`)));
  });

  it('says nothing rather than something that wouldn’t save time', () => {
    const tidy = review(told(`${F2L} ${LAST_LAYER}`));
    expect(tidy.takeaway).toBeNull();
    expect(tidy.findings.length).toBeGreaterThan(0);
    // The bar goes with the level: the same stop is worth a sentence in a quick solve only.
    const stop = (gap: number) => review(told(`${F2L.replaceAll('(1)', '(0.2)')} (0.2) ${SUNE} (0.2) R U R' U' R' F R2 U' (0.75) R' U' R U R' F'`, gap));
    const [quick, slow] = [stop(110), stop(1_500)];
    expect(quick.time).toBeLessThan(8_000);
    expect(quick.takeaway).toMatchObject({ topic: 'pll-stops', cost: 750 });
    expect(slow.takeaway).toBeNull();
    // Whatever is said, at any speed, wins back at least one part in fifty.
    const people = seeded(8);
    for (const speed of [0.3, 0.6, 1.8]) {
      const history: Review[] = [];
      for (let i = 0; i < 8; i++) {
        const start = applyTurns(SOLVED, randomScramble(people));
        const now = review(perform(start, solution(start, people), people, { speed, gyro: null }), history);
        history.unshift(now);
        const level = history.map(({ time }) => time).sort((a, b) => a - b)[0];
        if (now.takeaway) expect(now.takeaway.saving).toBeGreaterThanOrEqual(Math.max(300, level * 0.015));
      }
    }
  });

  it('adds up the stops between pairs, and counts looking after a yellow turn', () => {
    const stops = review(told(`${PAIRS.join(' (3) ')} ${LAST_LAYER}`));
    expect(stops.takeaway).toMatchObject({ topic: 'between-pairs', to: 'lookahead', cost: 9_000 });
    const [first, ...others] = PAIRS.map((pair) => pair.replace(' ', ' (3) '));
    const after = review(told(`${[first.replace(' (3)', ''), ...others].join(' ')} ${LAST_LAYER}`));
    expect(after.takeaway).toMatchObject({ topic: 'between-pairs', cost: 9_000 });
  });

  it('says which piece could have been seen only if it stayed where it was, in view', () => {
    // Turning the two layers under them moves neither piece. Yellow is up and green in front, so red-green is on the left.
    const still = [solvedBy("U R U' R'")];
    const [corner, edge] = [toPieces(still[0]).cp.indexOf(1), toPieces(still[0]).ep.indexOf(9)];
    expect([corner >= 4, edge >= 4 && edge < 8]).toEqual([true, true]);
    expect(plainToSee(still, [SOLVING_HOLD], 'green-orange')).toBe('pieces');
    // At home at the back left, neither can be seen from here, but both can from the other side.
    const other: Hold = { up: 'D', front: 'B' };
    expect([SOLVING_HOLD, other].map((hold) => plainToSee([SOLVED], [hold], 'blue-red'))).toEqual([null, 'pieces']);
    expect(plainToSee([SOLVED], [SOLVING_HOLD, other], 'blue-red')).toBe('pieces');
    // Not once they've moved.
    expect(plainToSee([still[0], applyTurns(still[0], 'D')], [SOLVING_HOLD], 'green-orange')).toBeNull();
    // The sentence says so, or else when to look.
    const seen = SOLVES.map((solve) => review(solve)).flatMap(({ takeaway }) => (/to find\./.test(takeaway?.text ?? '') ? [takeaway!.text] : []));
    expect(seen.length).toBeGreaterThan(2);
    for (const text of seen) {
      expect(text).toMatch(/^(Red|Green|Orange|Blue)-(red|green|orange|blue) took \d+\.\d s to find\. (Its (corner|edge|pieces) never moved while pair \d went in|Find it while (pair \d goes in|you finish the cross))\.$/);
    }
    expect(seen.some((text) => text.includes('never moved'))).toBe(true);
  });

  it('compares the cross with the shortest one for that scramble', () => {
    const wasteful = `F D R' L D2 L' U L D' B D (1) ${F2L} ${LAST_LAYER}`;
    expect(crossTurnsLeft(solvedBy(without(wasteful)))).toBe(5);
    const found = review(told(wasteful, 500));
    expect(found.takeaway!.text).toBe('Your cross took 11 turns. 5 is enough.');
    // One more than the shortest is fine.
    expect(saving(found, 'cross-turns')).toBeCloseTo((5 * found.steps[0].end) / 11, 6);
    // Eight turns can be right, and five can be too many.
    const long = review(told(`R' D F L D L' U' L D2 F' R2 (1) ${F2L} ${LAST_LAYER}`, 500));
    expect(saving(long, 'cross-turns')).toBeCloseTo((3 * long.steps[0].end) / 11, 6);
    for (const { findings, steps, states } of SOLVES.map((solve) => review(solve))) {
      const cost = findings.find(({ topic }) => topic === 'cross-turns')?.cost ?? 0;
      expect(cost).toBeCloseTo(steps[0].pairs ? 0 : ((steps[0].turns - crossTurnsLeft(states[0])) / steps[0].turns) * steps[0].end, 6);
    }
  });

  it('doesn’t blame a cross that came with a pair', () => {
    const along = review(told(`U R' F' U R D R' L' (1) ${PAIRS[0]} (1) ${PAIRS[1]} ${LAST_LAYER}`));
    expect(along.steps[0]).toMatchObject({ pairs: 2, turns: 8 });
    expect(saving(along, 'cross-turns')).toBeUndefined();
  });

  it('counts two pairs put in together as two', () => {
    const both = review(told(`U2 R U R' U' R U2 R' U R2 U R2 U' R2 ${LAST_LAYER}`));
    expect(both.steps.find(({ pairs }) => pairs)).toMatchObject({ pairs: 2, turns: 14, against: 'ahead' });
    expect(both.takeaway).toBeNull();
    // Twelve turns for one pair is a lot.
    const one = review(told(`U R2 U' R2 U R2 U' R2 U2 R2 U R2 U' R2 ${LAST_LAYER}`));
    expect(one.takeaway!.text).toBe('The green-orange pair took 12 turns. About 8 is usual.');
  });

  it('counts only the redo of a pair that was taken out', () => {
    const later = review(told(`U R U' R' (1) R U R' L' U2 L (1.5) R U R' ${LAST_LAYER}`));
    expect(later.takeaway).toMatchObject({ topic: 'mistake', cost: 3 * 400 + 1_500, text: 'The green-orange pair came out. It cost 2.7 s.' });
    expect(later.findings.some(({ topic }) => topic === 'long-pair')).toBe(false);
  });

  it('mentions turning the whole cube only when that was more than twice', () => {
    const spin = (count: number) => {
      const parts = PAIRS.map((alg, i) => ({ kind: 'pair' as const, alg: i && i <= count ? `y ${alg}` : alg }));
      const all = [...parts, { kind: 'oll' as const, alg: SUNE }, { kind: 'pll' as const, alg: PLL.T }];
      return review(perform(solvedBy(all.map(({ alg }) => alg).join(' ')), all, seeded(12), { stuck: 0, thinking: { pair: [100, 300] } }));
    };
    for (const count of [1, 2, 3]) {
      const now = spin(count);
      expect(now.rotations).toBe(count);
      expect(saving(now, 'rotations')).toBe(count > 2 ? 600 : undefined);
      expect(now.takeaway?.text ?? '').not.toMatch(/whole cube [12] /);
    }
  });

  it('sees two looks at PLL without a stop between them', () => {
    const two = review(told(`${F2L} (1) ${SUNE} (1) ${PLL.T} ${PLL.Ua}`));
    expect(two.steps[6].looks).toHaveLength(2);
    expect(two.takeaway).toMatchObject({ topic: 'pll-two-looks', text: 'Jb in two looks. One algorithm saves 4.0 s.' });
    expect(review(told(`${F2L} (1) ${SUNE} (1) ${PLL.T}`)).findings.some(({ topic }) => topic === 'pll-two-looks')).toBe(false);
    // Learning that case takes longer than one solve, so something else gets a turn.
    const next = review(told(`${PAIRS.join(' (2.5) ')} (1) ${SUNE} (1) ${PLL.T} ${PLL.Ua}`), [two]);
    expect(next.takeaway!.topic).toBe('between-pairs');
  });

  it('tells a long look at the yellow corners from a long look at OLL', () => {
    const twoLooks = (first: number, second: number) => review(told(`${F2L} (${first}) F R U R' U' F' (${second}) ${SUNE} (1) ${PLL.T}`));
    const corners = twoLooks(1, 5);
    expect(corners.takeaway).toMatchObject({ topic: 'oll-second-look', cost: 5_000, at: corners.steps[5].looks[1].start });
    expect(corners.takeaway!.text).toBe('The corners took 5.0 s to see. Watch them while you finish the edges.');
    expect(twoLooks(5, 1).takeaway!.text).toBe('You looked at OLL for 5.0 s. Watch yellow as the last pair goes in.');
  });

  it('names the pattern they stopped before, or in', () => {
    const stopped = (pll: string, oll = SUNE) => review(told(`${F2L} (1) ${oll} (1) ${pll}`)).takeaway!;
    const inT = stopped("R U R' U' R' F (4) R2 U' R' U' R U R' F'");
    expect(inT).toMatchObject({ topic: 'pll-stops', text: 'You stopped 4.0 s before (R2 U′ R′ U′).' });
    expect(stopped("R U R' U' R' F R2 U' (4) R' U' R U R' F'").text).toBe('You stopped 4.0 s inside (R2 U′ R′ U′).');
    // Lining up the top isn't part of it, before or after.
    expect(stopped("U2 R U R' U' R' F (4) R2 U' R' U' R U R' F' U'").text).toBe('You stopped 4.0 s before (R2 U′ R′ U′).');
    expect(stopped(PLL.T, "R U R' U (4) R U2 R'").text).toMatch(/^You stopped 4\.0 s (before|inside) \([RU2′ ]+\)\.$/);
    // Many short ones have no place of their own.
    const many = review(told(`${F2L} (1) ${SUNE} (1) ${PLL.T.split(' ').join(' (0.9) ')}`, 300)).findings.find(({ topic }) => topic === 'pll-stops');
    expect(many!.cost).toBeGreaterThan(5_000);
  });

  it('says it when they stopped in the middle of the cross, of a pair, or without a long one between pairs', () => {
    const cross = `U R' F' (4) U R D R' L' (1) ${PAIRS[0]} (1) ${PAIRS[1]} ${LAST_LAYER}`;
    expect(review(told(cross)).takeaway).toMatchObject({ topic: 'cross-stops', text: 'You stopped for 4.0 s during the cross. Plan all four edges before your first turn.' });
    const pair = `${PAIRS[0]} (1) ${PAIRS[1].replace("L U'", "L (4) U'").replace("U' L' U L", "U' L' (4) U L")} (1) ${PAIRS[2]} (1) ${PAIRS[3]} ${LAST_LAYER}`;
    expect(review(told(pair)).takeaway).toMatchObject({ topic: 'inside-pairs', text: expect.stringMatching(/^You stopped for 4\.0 s inside \w+-\w+\. Plan the whole pair before you start\.$/) });
    expect(review(told(`${PAIRS.join(' (1.9) ')} ${LAST_LAYER}`, 150)).takeaway).toMatchObject({ topic: 'between-pairs', text: '5.7 s between pairs. Turn slower and watch for the next one.' });
    const first = review(told(`F D R' (6) ${F2L} ${LAST_LAYER}`)).takeaway!;
    expect(first).toMatchObject({ topic: 'after-cross', text: expect.stringMatching(/took 6\.0 s to find\. Find it while you finish the cross\.$/) });
    expect(review(told(`${F2L} (1) ${SUNE} (6) ${PLL.T}`)).takeaway!.text).toBe('You looked at PLL for 6.0 s. Two sides are enough to tell which it is.');
  });

  it('never judges a step where the app showed the turns, and says to practise that case now', () => {
    const slow = told(`${PAIRS.join(' (5) ')} (3) ${SUNE} (9) R U R' U' R' F (4) R2 U' R' U' R U R' F'`);
    const helped = (...steps: ('cross' | 'f2l' | 'oll' | 'pll')[]) => review({ ...slow, solve: { ...slow.solve, helped: steps } });
    const pll = helped('pll');
    expect(pll.takeaway).toMatchObject({ topic: 'helped', to: 'pll', step: 6, text: 'You needed help with the T perm. Practice it while it’s fresh.' });
    expect(pll.findings.filter(({ topic }) => topic.startsWith('pll'))).toEqual([]);
    expect(helped('oll').takeaway!.text).toBe('You needed help with Sune. Practice it while it’s fresh.');
    // One without a name is told by its shape, not by its number.
    const { solve, recording } = told(`${F2L} (1) F U R U' R2 F' R U R U' R' (1) ${PLL.T}`);
    expect(review({ solve: { ...solve, helped: ['oll'] }, recording }).takeaway!.text).toMatch(/^You needed help with the (?!.*\d).+ shape\. Practice it while it’s fresh\.$/);
    // Pairs and the cross are only left out.
    const f2l = helped('f2l', 'cross');
    expect(f2l.takeaway!.topic).toMatch(/^(oll|pll)-/);
    expect(f2l.findings.some(({ topic }) => /pair|cross|rotations/.test(topic))).toBe(false);
  });

  it('sees the stop before the last turn', () => {
    const { takeaway, steps } = review(told(`${F2L} ${LAST_LAYER} (4) U`));
    expect(takeaway).toMatchObject({ topic: 'pll-line-up', cost: 4_000, at: steps[6].lineUp!.start });
    expect(takeaway!.text).toBe('You stopped for 4.0 s before the last turn. Follow one corner as PLL finishes.');
    expect(steps[6].looks.flatMap(({ pauses }) => pauses)).toEqual([]);
  });

  it('notices an algorithm that didn’t help', () => {
    const start = "F R U R' U' F' U R U R' U R U2 R'";
    // The line held the wrong way, a look, then all of it again.
    const wrong = "F R U R' U' F'";
    const alg = `${wrong} F R U R' U' F' f R U R' U' f' U2 R U R' U R U2 R'`;
    const missed = review(doing(alg, 300, { 6: 2_000, 18: 1_500 }));
    expect(missed.steps[5].misses).toMatchObject([{ from: 0, to: 6 }]);
    // Six turns and the look after them, until the next one starts.
    expect(missed.takeaway).toMatchObject({ topic: 'oll-extra', to: 'oll', cost: 6 * 300 + 2_000 });
    expect(review(doing(start, 300, { 6: 2_000 })).steps[5].misses).toEqual([]);
    // Ua where Ub was needed, then twice more.
    const again = review(doing(`${PLL.Ua} ${PLL.Ua}`, 300, { 16: 1_800 }));
    expect(again.steps[6].misses).toHaveLength(1);
    expect(again.takeaway!.topic).toBe('pll-extra');
    // T and then Ua is two looks, not a mistake.
    const two = review(doing(`${PLL.T} ${PLL.Ua}`, 300, { 15: 1_800 }));
    expect(two.steps[6]).toMatchObject({ misses: [], looks: [{ to: 15 }, { from: 15 }] });
    // Y passes through whole layers in the middle. Stopping there doesn't make it wrong.
    expect(review(doing(PLL.Y, 300, { 9: 1_800 })).steps[6].misses).toEqual([]);
    expect(review(doing(`${PLL.Y} ${PLL.Ua}`, 300, { 9: 1_800, 17: 1_500 })).steps[6]).toMatchObject({ misses: [], looks: [{}, {}] });
    // Nor is it one to take a wrong start back.
    const back = review(doing(`R U R' U' R' F R F' R U R U' R' ${PLL.T}`, 300, { 5: 900, 13: 1_800 }));
    expect(back.steps[6].misses).toEqual([]);
  });

  it('doesn’t call a stop halfway through OLL 41 or 42 an extra algorithm', () => {
    for (const alg of [`${SUNE} (2) F R U R' U' F'`, "R' U' R U' R' U2 R (2) F R U R' U' F'"]) {
      const { steps, takeaway } = review(told(`${PAIRS[0]} (1) ${alg} (1) ${PLL.T}`));
      expect(steps[5].misses, alg).toEqual([]);
      expect(takeaway!.topic).toBe('oll-stops');
    }
    // Sune where it takes two is one too many.
    expect(review(told(`${PAIRS[0]} (1) ${SUNE} (2) ${SUNE} (1) ${PLL.T}`)).steps[5].misses).toHaveLength(1);
  });

  it('is about the step where a solve was given up, if that took long', () => {
    const { solve, recording } = told(`${F2L} ${LAST_LAYER}`);
    const quit = (turns: number, waited: number) => review({
      solve: { ...solve, penalty: 'DNF', time: recording.times[turns - 1] + waited },
      recording: { ...recording, turns: recording.turns.split(' ').slice(0, turns).join(' '), times: recording.times.slice(0, turns) },
    });
    const last = quit(30, 25_000);
    expect(last.takeaway).toMatchObject({ topic: 'unfinished', to: 'pll', step: 6 });
    expect(last.takeaway!.text).toBe('You stopped at PLL after 28.4 s. Go through that case slowly.');
    expect(quit(10, 25_000).takeaway!.text).toBe('You stopped at the third pair after 26.8 s. Work that pair out slowly.');
    // Two turns into PLL, there's nothing to say about it yet.
    expect(quit(26, 100).takeaway?.topic).not.toBe('unfinished');
  });
});

describe('takeaways over several solves', () => {
  /** What someone hears who makes the same solve over and over. */
  function hear(times: number, solve: (i: number) => Made): Review[] {
    const history: Review[] = [];
    for (let i = 0; i < times; i++) history.unshift(review(solve(i), history));
    return history.reverse();
  }
  it('prefers what keeps happening to a one-off', () => {
    const usual = `${PAIRS.join(' (3) ')} ${LAST_LAYER}`;
    // One long stop in the middle of PLL.
    const odd = `${PAIRS.join(' (2.2) ')} (1) ${SUNE} (1) R U R' U' R' F R2 U' (6) R' U' R U R' F'`;
    expect(review(told(odd)).takeaway!.topic).toBe('pll-stops');
    const history = hear(5, () => told(usual)).reverse();
    expect(review(told(odd), history).takeaway!.topic).toBe('between-pairs');
  });

  it('compares with last time only if it went a lot better', () => {
    const [bad, better, same] = [3.9, 2.5, 2.4].map((stop) => told(`${PAIRS.join(` (${stop}) `)} ${LAST_LAYER}`));
    const first = review(bad);
    const second = review(better, [first]);
    expect(second.takeaway).toMatchObject({ topic: 'between-pairs', text: '7.5 s between pairs. Last time it was 11.7.' });
    expect(review(same, [second, first]).takeaway!.text).toMatch(/to find\./);
    expect(review(bad, [second]).takeaway!.text).toMatch(/to find\./);
  });

  it('lets something else have a turn after saying the same three times', () => {
    // Nearly as much to win in two places.
    const heard = hear(8, () => told(`${PAIRS.join(' (3) ')} (1) ${SUNE} (8) ${PLL.T}`)).map(({ takeaway }) => takeaway!.topic);
    expect(new Set(heard)).toEqual(new Set(['between-pairs', 'pll-look']));
    expect(heard.some((_, i) => i > 2 && new Set(heard.slice(i - 3, i + 1)).size === 1)).toBe(false);
  });
});
