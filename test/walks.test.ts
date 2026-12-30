import { describe, expect, it } from 'vitest';
import {
  type Walk, caseWalk, choicesFor, countIn, countOf, crossPlan, crossStory, doneOf, drilled, endOf, litFor, lookByLook, pairPlan, pairStory, planFor, turnsIn, wholeLook,
} from '../src/app/walks';
import { coachFor, itemOf } from '../src/app/coaches';
import { planCross } from '../src/cross';
import { SOLVING_HOLD, readAlg } from '../src/cube/hold';
import { FACES, SOLVED, applyTurns, formatTurn, formatTurns, parseTurns } from '../src/cube/state';
import { type Slot, SLOTS, caseOf as pairCaseOf, crossDone, pairSolved, practicePair } from '../src/f2l';
import { CASES, caseOf, f2lSolved, oriented, readyState } from '../src/lastlayer';
import { FRONTS } from '../src/lastlayer/top';
import { seeded } from '../src/review/synthetic';

const random = seeded(5);
const crossed = () => applyTurns(SOLVED, Array.from({ length: 12 }, () => `${FACES[Math.floor(random() * 6)]}${['', '2', "'"][Math.floor(random() * 3)]}`).join(' '));
const ends = (walk: Walk) => endOf(walk).state;
const cubeTurns = (walk: Walk) => formatTurns(turnsIn(walk).flatMap(({ turns }) => turns));
/** As the cube reports them: quarter turns, this far apart. */
const made = (start: string, turns: string, gap = 300) => {
  const quarters = parseTurns(turns).flatMap((turn) => (turn.quarters === 2 ? [turn.face, turn.face] : [formatTurn(turn)]));
  return { start, turns: quarters.join(' '), times: quarters.map((_, i) => i * gap) };
};
/** What's written is what's turned, for someone who holds the cube as the walk says. */
const isWritten = (walk: Walk) => {
  const text = turnsIn(walk).map((step) => step.text).join(' ');
  expect(readAlg(text, walk.hold).flatMap(({ turns }) => turns)).toEqual(turnsIn(walk).flatMap(({ turns }) => turns));
};

describe('the cross to play', () => {
  it('goes the shortest way, and says what to look at', () => {
    for (let i = 0; i < 20; i++) {
      const start = crossed();
      const { best } = planCross(start);
      const { walk, hints } = crossPlan(start, SOLVING_HOLD)!;
      expect(countOf(walk)).toBe(best);
      isWritten(walk);
      expect(crossDone(ends(walk))).toBe(true);
      expect(hints[0].text).toMatch(/^Look at/);
      expect(walk.ideas.every(({ lit, turns }) => lit.pieces!.length > 5 && turns.length > 0)).toBe(true);
    }
    expect(crossPlan(SOLVED, SOLVING_HOLD)).toBeNull();
  });

  it('shows where the edge goes that a turn is about, but only with a hint', () => {
    let gaps = 0;
    for (let i = 0; i < 40; i++) {
      const start = crossed();
      if (crossDone(start)) continue;
      const { walk, hints } = planFor('cross:5', start, start, SOLVING_HOLD, {})!;
      const turns = turnsIn(walk).flatMap((step) => step.turns);
      let state = start;
      walk.ideas.forEach(({ lit, about, text }, at) => {
        const next = applyTurns(state, formatTurns([turns[at]]));
        const { gap } = lit;
        // Once every white turn that's still to come is made, that place is where the edge belongs.
        const place = gap && turns.slice(at).filter(({ face }) => face === 'U').reduce((side, { quarters }) => 'FLBR'[('FLBR'.indexOf(side) + quarters) % 4], gap.place[1]);
        if (gap) expect([place, about.includes(`U${gap.colour}`), gap.place[0]]).toEqual([gap.colour, true, 'U']);
        // An edge that goes in always has one, and it's in there after the turn.
        if (/(drops in|goes in)/.test(text)) {
          gaps++;
          const [top, side] = [gap!.place[0], gap!.place[1]];
          expect(next[{ F: 7, L: 3, B: 1, R: 5 }[side as 'F']]).toBe(top);
          expect(next[9 * 'URFDLB'.indexOf(side) + 1]).toBe(gap!.colour);
        }
        state = next;
      });
      expect(hints[0].lit.gap).toBeUndefined();
      if (hints[1].lit.gap) expect(hints[1].lit.gap).toEqual(walk.ideas[0].lit.gap);
    }
    expect(gaps).toBeGreaterThan(60);
    expect(litFor('cross:4', SOLVED)!.gap).toBeUndefined();
  });

  it('has nothing to teach about the shortest way, or one more turn than that', () => {
    const start = applyTurns(SOLVED, "R U F2 L'");
    const { walk } = crossPlan(start, SOLVING_HOLD)!;
    const best = countOf(walk);
    expect(crossStory(made(start, cubeTurns(walk)), SOLVING_HOLD)).toEqual({ best, used: best, left: 0, fine: true, yours: null, better: null });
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
      expect(countIn(story.better!)).toBe(best);
      isWritten(story.better!);
      expect(crossDone(ends(story.better!))).toBe(true);
      // Either their own turn is to blame, or there was a better one to make.
      const last = story.yours!.ideas.at(-1)!;
      expect(last.text || story.better!.ideas[0].text).not.toBe('');
      expect(last.instead ?? last.turns[0].turns[0]).toHaveProperty('face');
      expect(countIn(story.yours!)).toBeLessThanOrEqual(story.used);
    }
    expect(long).toBeGreaterThan(5);
  });

  it('says how much was missing from a blind one', () => {
    const start = applyTurns(SOLVED, "R U F2 L'");
    const { best, route } = planCross(start);
    const story = crossStory(made(start, route.text.split(' ')[0]), SOLVING_HOLD);
    expect(story).toMatchObject({ best, used: 1, left: best - 1, fine: false });
    expect(countIn(story.better!)).toBe(best);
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
      isWritten(walk);
      expect(pairSolved(ends(walk), slot)).toBe(true);
      expect(walk.ideas.every(({ text }) => text)).toBe(true);
    }
  });

  it('has nothing to teach about a good way without stops', () => {
    const { start, slot } = pair();
    const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
    expect(pairStory(made(start, cubeTurns(walk)), SOLVING_HOLD)).toMatchObject({ fine: true, used: countOf(walk), best: countOf(walk), yours: null });
  });

  it('is as good with one turn more', () => {
    const { start, slot } = pair();
    const turns = `D ${cubeTurns(pairPlan(applyTurns(start, 'D'), slot, SOLVING_HOLD)!.walk)}`;
    const best = countOf(pairPlan(start, slot, SOLVING_HOLD)!.walk);
    const story = pairStory(made(start, turns), SOLVING_HOLD)!;
    if (story.used <= best + 1) expect(story).toMatchObject({ best: story.used, fine: true, better: null });
  });

  it('has one breath to remember it by, and a line for every turn', () => {
    for (let i = 0; i < 40; i++) {
      const { start, slot } = pair();
      const { recap } = pairPlan(start, slot, SOLVING_HOLD)!.walk;
      expect(recap).toMatch(/^[A-Z].*easy insert\.$/);
      const { walk, hints: [hint] } = planFor(`f2l:${pairCaseOf(start, slot)}` as 'f2l:elsewhere', start, start, SOLVING_HOLD, {})!;
      expect(walk.recap).toBe(recap);
      expect(hint).toEqual(walk.ideas[0]);
      for (const { look, text, turns } of walk.ideas) {
        expect(turns.length).toBeLessThanOrEqual(1);
        // What's wrong and what to do about it are two things.
        if (look) expect(text).not.toContain(look.slice(0, -1));
      }
    }
  });

  it('compares a long way with a good one, without repeating the numbers above it', () => {
    let long = 0;
    for (let i = 0; i < 12; i++) {
      const { start, slot } = pair();
      const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
      const story = pairStory(made(start, `D D' D D' D D' ${cubeTurns(walk)}`), SOLVING_HOLD)!;
      expect(story.fine).toBe(false);
      expect(story.yours!.ideas.at(-1)!.text).not.toMatch(/A good way takes/);
      if (!story.better) continue;
      long++;
      expect(countOf(story.better)).toBe(story.best);
      expect(story.used).toBeGreaterThan(story.best + 1);
    }
    expect(long).toBeGreaterThan(5);
  });

  it('shows the better way after a detour, however quick it was', () => {
    for (let i = 0; i < 12; i++) {
      const { start, slot } = pair();
      const turns = `D D' D D' ${cubeTurns(pairPlan(start, slot, SOLVING_HOLD)!.walk)}`;
      const times = turns.split(' ').map((_, n) => 200 * n);
      const story = pairStory({ start, turns, times }, SOLVING_HOLD)!;
      expect([story.used >= story.best + 3, story.fine, !!story.better]).toEqual([true, false, true]);
    }
  });

  it('shows where they stopped', () => {
    const { start, slot } = pair();
    const { walk } = pairPlan(start, slot, SOLVING_HOLD)!;
    const go = made(start, cubeTurns(walk));
    const story = pairStory({ ...go, times: go.times.map((ms, i) => (i < 2 ? ms : ms + 4_000)) }, SOLVING_HOLD)!;
    expect(story).toMatchObject({ fine: false, better: null });
    expect(story.yours!.ideas.at(-1)!.text).toMatch(/^Stopping partway cost 4/);
  });

  it('is nothing if no pair went in', () => {
    expect(pairStory(made(applyTurns(SOLVED, 'R D'), 'D'), SOLVING_HOLD)).toBeNull();
  });
});

describe('the last layer to play', () => {
  const done = (id: string, state: string) => (id.startsWith('oll') ? f2lSolved(state) && oriented(state) : state === SOLVED);

  it('does every case from every side, and says what it is once the top is right', () => {
    for (const { step, id } of CASES) {
      const item = itemOf(step, id);
      for (const [i, hold] of FRONTS.entries()) {
        const start = applyTurns(readyState(caseOf(id)), ['', 'D', 'D2', "D'"][i]);
        const look = wholeLook(start, hold, {})!;
        expect(look.item).toBe(item);
        isWritten(look.walk);
        expect([item, done(item, ends(look.walk))]).toEqual([item, true]);
        const seen = look.walk.ideas.findIndex(({ turns }) => !turns.length);
        expect(look.walk.ideas[seen].text).toContain(caseOf(id).look);
        expect(look.walk.ideas.slice(0, seen).map(({ text }) => text)).toEqual(seen ? ['Turn the top first.'] : []);
        const { hints } = planFor(item, start, start, hold, {})!;
        expect(hints).toHaveLength(1);
        expect(hints[0].text.startsWith('Turn the top first. ')).toBe(seen > 0);
      }
    }
  });

  it('uses the algorithm they chose, and only says why the one it was written for works', () => {
    const [first, second] = choicesFor('pll:T', undefined, []).all;
    expect(caseWalk('pll:T').ideas[1].text).toBe(caseOf('T').idea);
    for (const chosen of [first.key, second.key]) {
      const walk = caseWalk('pll:T', chosen);
      expect([walk.start, ends(walk)]).toEqual([readyState(caseOf('T')), SOLVED]);
      // It waits to be recognised before anything moves.
      expect(walk.ideas[0]).toMatchObject({ turns: [], text: `T. ${caseOf('T').look}` });
      const own = wholeLook(walk.start, SOLVING_HOLD, { 'pll:T': chosen })!.walk;
      expect(cubeTurns(own)).toBe(cubeTurns(walk));
    }
    expect(caseWalk('pll:T', second.key).ideas.some(({ text }) => text === caseOf('T').idea)).toBe(false);
  });

  it('keeps the algorithms in order, whichever is chosen', () => {
    const { all, chosen } = choicesFor('pll:T', undefined, []);
    expect(chosen).toBe(all[0].key);
    const other = choicesFor('pll:T', all[2].key, []);
    expect([other.all.map(({ key }) => key), other.chosen]).toEqual([all.map(({ key }) => key), all[2].key]);
  });

  it('goes look by look to the same end', () => {
    for (const { step, id } of CASES) {
      const looks = lookByLook(readyState(caseOf(id)), SOLVING_HOLD, {});
      expect(looks.length).toBeLessThanOrEqual(2);
      looks.forEach(({ walk }, i) => { if (i) expect(walk.start).toBe(ends(looks[i - 1].walk)); });
      expect([id, done(step, ends(looks.at(-1)!.walk))]).toEqual([id, true]);
    }
  });

  it('is the same in a drill, with the top turn that’s needed there', () => {
    const start = applyTurns(readyState(caseOf('T')), "D'");
    const walk = drilled('pll:T', { alg: 0, top: 1, front: 'F', done: 0, from: start }, {});
    expect(ends(walk)).toBe(SOLVED);
    expect(walk.ideas.map(({ text }) => text).slice(0, 3)).toEqual(['Turn the top first.', `T. ${caseOf('T').look}`, caseOf('T').idea]);
    expect(doneOf(turnsIn(walk), 0)).toBe(0);
    expect(doneOf(turnsIn(walk), 1)).toBe(1);
    // Half of a half turn isn't one.
    const half = turnsIn(walk).findIndex(({ text }) => text === 'R2');
    expect([doneOf(turnsIn(walk), half), doneOf(turnsIn(walk), half + 1), doneOf(turnsIn(walk), half + 2)]).toEqual([half, half, half + 1]);
  });
});

it('keeps in colour only what’s practised, if that isn’t the whole cube', async () => {
  const pair = 'f2l:top-front/right-r';
  const state = await coachFor(pair).start(pair);
  const slot = SLOTS.find((one) => pairCaseOf(state, one) === 'top-front/right-r')!;
  expect(litFor(pair, state)?.pieces).toEqual([...slot, slot, `U${slot}`]);
  expect(litFor('cross:4', SOLVED)?.pieces).toHaveLength(9);
  expect(litFor('pll:T', readyState(caseOf('T')))).toBeNull();
});
