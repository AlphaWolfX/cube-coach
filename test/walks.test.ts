import { describe, expect, it } from 'vitest';
import { type Walk, crossPlan, crossStory, pairPlan, pairStory } from '../src/app/walks';
import { planCross } from '../src/cross';
import { SOLVING_HOLD } from '../src/cube/hold';
import { FACES, SOLVED, applyTurns, formatTurn, parseTurns } from '../src/cube/state';
import { type Slot, crossDone, pairSolved, practicePair } from '../src/f2l';
import { seeded } from '../src/review/synthetic';

const random = seeded(5);
const crossed = () => applyTurns(SOLVED, Array.from({ length: 12 }, () => `${FACES[Math.floor(random() * 6)]}${['', '2', "'"][Math.floor(random() * 3)]}`).join(' '));
const endOf = ({ start, turns }: Walk) => applyTurns(start, turns.join(' '));
/** As the cube reports them: quarter turns, this far apart. */
const made = (start: string, turns: string, gap = 300) => {
  const quarters = parseTurns(turns).flatMap((turn) => (turn.quarters === 2 ? [turn.face, turn.face] : [formatTurn(turn)]));
  return { start, turns: quarters.join(' '), times: quarters.map((_, i) => i * gap) };
};
/** Every turn of a walk belongs to one idea, in order, and they end where the walk does. */
const follows = (walk: Walk) => {
  const parts = walk.ideas.flatMap(({ turns }) => turns);
  expect([...new Set(parts.map(({ at }) => at))]).toEqual(walk.turns.slice(walk.from).map((_, i) => walk.from + i));
  const before = applyTurns(walk.start, walk.turns.slice(0, walk.from).join(' '));
  expect(applyTurns(before, parts.map(({ turn }) => turn).join(' '))).toBe(endOf(walk));
};

describe('the cross to play', () => {
  it('goes the shortest way, and says what to look at', () => {
    for (let i = 0; i < 20; i++) {
      const start = crossed();
      const { best } = planCross(start);
      const { walk, look } = crossPlan(start, SOLVING_HOLD)!;
      expect(walk.turns).toHaveLength(best);
      follows(walk);
      expect(crossDone(endOf(walk))).toBe(true);
      expect(look!.text).toMatch(/^Look at/);
      expect(walk.ideas.every(({ pieces }) => pieces.length > 5)).toBe(true);
    }
    expect(crossPlan(SOLVED, SOLVING_HOLD)).toBeNull();
  });

  it('has nothing to teach about the shortest way, or one more turn than that', () => {
    const start = applyTurns(SOLVED, "R U F2 L'");
    const best = crossPlan(start, SOLVING_HOLD)!.walk.turns;
    expect(crossStory(made(start, best.join(' ')), SOLVING_HOLD)).toEqual({ best: best.length, used: best.length, left: 0, fine: true, yours: null, better: null });
  });

  it('shows the turn that cost most, and the best way from there or from the start', () => {
    let long = 0;
    for (let i = 0; i < 12; i++) {
      const start = crossed();
      const { best } = planCross(start);
      const astray = ['R U', 'F D', 'L B', 'B U'].find((turns) => planCross(applyTurns(start, turns)).best >= best);
      if (!astray) continue;
      const story = crossStory(made(start, `${astray} ${planCross(applyTurns(start, astray)).route.text}`), SOLVING_HOLD);
      expect(story.fine).toBe(story.used <= best + 1);
      if (story.fine) continue;
      long++;
      expect(story.better!.turns).toHaveLength(best);
      follows(story.better!);
      expect(crossDone(endOf(story.better!))).toBe(true);
      // Either their own turn is to blame, or there was a better one to make.
      const last = story.yours!.ideas.at(-1)!;
      expect(last.text || story.better!.ideas[0].text).not.toBe('');
      expect(last.instead ?? last.turns[0].turn).toMatch(/^[URFDLB]/);
      expect(story.yours!.turns).toHaveLength(story.used);
    }
    expect(long).toBeGreaterThan(5);
  });

  it('says how much was missing from a blind one', () => {
    const start = applyTurns(SOLVED, "R U F2 L'");
    const { best, route } = planCross(start);
    const story = crossStory(made(start, route.text.split(' ')[0]), SOLVING_HOLD);
    expect(story).toMatchObject({ best, used: 1, left: best - 1, fine: false });
    expect(story.better!.turns).toHaveLength(best);
  });
});

describe('a pair to play', () => {
  const pair = () => {
    const { setup, slot } = practicePair(SOLVED, SOLVING_HOLD, {}, random);
    return { start: applyTurns(SOLVED, setup!.turns), slot: slot as Slot };
  };

  it('is a few ideas of a few turns', () => {
    for (let i = 0; i < 40; i++) {
      const { start, slot } = pair();
      const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
      follows(walk);
      expect(pairSolved(endOf(walk), slot)).toBe(true);
      expect(walk.ideas.every(({ text }) => text)).toBe(true);
    }
  });

  it('has nothing to teach about a good way without stops', () => {
    const { start, slot } = pair();
    const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
    expect(pairStory(made(start, walk.turns.join(' ')), SOLVING_HOLD)).toMatchObject({ fine: true, used: walk.turns.length, best: walk.turns.length, yours: null });
  });

  it('compares a long way with a good one, without repeating the numbers above it', () => {
    let long = 0;
    for (let i = 0; i < 12; i++) {
      const { start, slot } = pair();
      const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
      const story = pairStory(made(start, `D D' D D' D D' ${walk.turns.join(' ')}`), SOLVING_HOLD)!;
      expect(story.fine).toBe(false);
      expect(story.yours!.ideas.at(-1)!.text).not.toMatch(/A good way takes/);
      expect(applyTurns(start, story.yours!.turns.join(' '))).toBe(endOf(walk));
      if (!story.better) continue;
      long++;
      expect(story.better.turns).toHaveLength(story.best);
      expect(story.used).toBeGreaterThan(story.best);
    }
    expect(long).toBeGreaterThan(5);
  });

  it('shows where they stopped', () => {
    const { start, slot } = pair();
    const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
    const go = made(start, walk.turns.join(' '));
    const story = pairStory({ ...go, times: go.times.map((ms, i) => (i < 2 ? ms : ms + 4_000)) }, SOLVING_HOLD)!;
    expect(story).toMatchObject({ fine: false, better: null });
    expect(story.yours!.ideas.at(-1)!.text).toMatch(/^Stopping partway cost 4/);
  });

  it('is nothing if no pair went in', () => {
    expect(pairStory(made(applyTurns(SOLVED, 'R D'), 'D'), SOLVING_HOLD)).toBeNull();
  });
});
