import { describe, expect, it } from 'vitest';
import { itemOf } from '../src/app/coaches';
import { caseWalk, choicesFor, decidingLight, drilled, handLesson, lastLayerLight, lastLayerPlan, lookByLook, thoughtsOf, wholeLook } from '../src/app/looks';
import { type Walk, doneOf, endOf, turnsIn } from '../src/app/walk';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns } from '../src/cube/state';
import { CASES, type CaseId, HANDLES, TWO_LOOK_OLL, algorithms, caseOf, casesIn, edgesOriented, f2lSolved, lineUp, oriented, readyState, recognise } from '../src/lastlayer';
import { FRONTS } from '../src/lastlayer/top';

const TOPS = ['', 'D', 'D2', "D'"];
const ends = (walk: Walk) => endOf(walk).state;
const done = (step: string, state: string) => (step.startsWith('oll') ? f2lSolved(state) && oriented(state) : state === SOLVED);
const brackets = (walk: Walk) => walk.ideas.filter(({ turns }) => turns.length).map(({ turns }) => turns.map(({ text }) => text).join(' '));
const texts = (walk: Walk) => walk.ideas.map(({ text }) => text);
const EDGES = { pieces: ['D', 'DF', 'DR', 'DB', 'DL'], colour: 'D' };
const FIRST_LOOKS: CaseId[] = ['OLL 45', 'OLL 44', 'OLL 2'];
/** A cube with this case, held so, for a drill. */
const way = (id: CaseId, from: string, alg = 0) => {
  const [{ before }] = (recognise(from, SOLVING_HOLD) as { ways: { before: number }[] }).ways;
  return { alg, top: before as 0 | 1 | 2 | 3, front: SOLVING_HOLD.front, done: 0, from };
};

describe('the last layer to play', () => {
  it('says what to line up, then what it is, from every side of every case', () => {
    for (const c of CASES) for (const [i, hold] of FRONTS.entries()) {
      const start = applyTurns(readyState(c), TOPS[i]);
      const { item, walk } = wholeLook(start, hold, {})!;
      expect([item, done(c.step, ends(walk))]).toEqual([itemOf(c.step, c.id), true]);
      const at = walk.ideas.findIndex(({ turns }) => !turns.length);
      const before = brackets({ ...walk, ideas: walk.ideas.slice(0, at) });
      const line = walk.ideas[at].text;
      expect(at).toBeLessThanOrEqual(1);
      // A case is never called by a number.
      expect(texts(walk).join(' ')).not.toMatch(/OLL|Turn the top first/);
      if (c.name !== c.shape) expect(line.startsWith(`${c.name}.`)).toBe(true);
      if (!at) expect(line).toBe([c.name === c.shape ? '' : `${c.name}.`, c.look].join(' ').trim());
      else {
        expect(walk.ideas[0].text).toBe(lineUp(c, start, ['', 'U', 'U2', "U'"].indexOf(before[0]) as 1, hold));
        // Something is left to see, and it was in the look all along.
        expect(line.replace(`${c.name}. `, '').split(/(?<=\.) /).every((part) => c.look.includes(part))).toBe(true);
      }
      expect(lastLayerPlan(start, hold, {})!.hints).toEqual([walk.ideas[0]]);
      expect(walk.ideas[at].lit).toEqual(decidingLight(start, hold));
    }
    const jb = applyTurns(readyState(caseOf('Jb')), "D'");
    expect(texts(wholeLook(jb, SOLVING_HOLD, {})!.walk).slice(0, 2)).toEqual(['Bar in front. Top to the left.', 'Jb. The front block doesn’t touch it.']);
    const sune = applyTurns(readyState(caseOf('OLL 27')), 'D');
    expect(texts(wholeLook(sune, SOLVING_HOLD, {})!.walk).slice(0, 2)).toEqual(['One corner: turn it to the front-left.', 'Sune. Front: one on the right.']);
  });

  it('cuts the first algorithm into the same brackets everywhere', () => {
    for (const c of CASES) {
      const item = itemOf(c.step, c.id);
      const parts = HANDLES[c.id].parts.map(([turns]) => turns);
      const start = applyTurns(readyState(c), "D'");
      const [{ before }] = (recognise(start, SOLVING_HOLD) as { ways: { before: number }[] }).ways;
      const top = ['', 'U', 'U2', "U'"][before];
      const lined = [...(top ? [top] : []), ...parts].join(' ');
      expect(brackets(caseWalk(item)), c.id).toEqual(parts);
      expect(choicesFor(item, undefined, []).all[0].chunks.map(({ text }) => text), c.id).toEqual(parts);
      for (const walk of [drilled(item, way(c.id, start), {}), handLesson(item, way(c.id, start), {}), wholeLook(start, SOLVING_HOLD, {})!.walk]) {
        // The top may still have to be turned at the end.
        expect(brackets(walk).join(' ').replace(/ U['2]?$/, ''), c.id).toBe(lined.replace(/ U['2]?$/, ''));
        expect(brackets(walk).slice(top ? 1 : 0, (top ? 1 : 0) + parts.length), c.id).toEqual(parts);
      }
    }
  });

  it('has a thought for the hands with every bracket, and leans only on what they know', () => {
    for (const c of CASES) {
      const item = itemOf(c.step, c.id);
      for (const { text, look, turns, lit } of handLesson(item, way(c.id, applyTurns(readyState(c), 'D2')), {}).ideas) {
        expect([c.id, text !== '', !!look, turns.length > 0, !!lit]).toEqual([c.id, true, true, true, true]);
        expect(text === look && !/^Dot/.test(text)).toBe(false);
        for (const other of casesIn(text)) expect(TWO_LOOK_OLL, `${c.id}: ${text}`).toContain(other);
      }
    }
    const [chosen] = algorithms(caseOf('Jb'));
    expect(thoughtsOf(caseOf('Jb'), chosen)).toEqual({ idea: '', parts: HANDLES.Jb.parts.map(([, thought]) => thought) });
    expect(thoughtsOf(caseOf('Jb'), chosen, (id) => id === 'T').idea).toBe(caseOf('Jb').idea);
    expect(texts(caseWalk('pll:Jb'))[1]).toBe("Sexy move, but F' at the end.");
    expect(texts(caseWalk('pll:Jb', undefined, () => true))[1]).toBe(caseOf('Jb').idea);
  });

  it('uses the algorithm they chose, with only the names of its patterns', () => {
    const [first, second] = choicesFor('pll:T', undefined, []).all;
    expect(texts(caseWalk('pll:T'))[1]).toBe(caseOf('T').idea);
    for (const chosen of [first.key, second.key]) {
      const walk = caseWalk('pll:T', chosen);
      expect([walk.start, ends(walk)]).toEqual([readyState(caseOf('T')), SOLVED]);
      // It waits to be recognised before anything moves.
      expect(walk.ideas[0]).toMatchObject({ turns: [], text: `T. ${caseOf('T').look}` });
      const cubeTurns = (one: Walk) => formatTurns(turnsIn(one).flatMap(({ turns }) => turns));
      expect(cubeTurns(wholeLook(walk.start, SOLVING_HOLD, { 'pll:T': chosen })!.walk)).toBe(cubeTurns(walk));
    }
    for (const text of texts(caseWalk('pll:T', second.key)).slice(1)) expect(text).toMatch(/^$|^(Sexy move|Sledgehammer|Hedgeslammer)/);
  });

  it('goes look by look to the same end, and says only the edges first', () => {
    for (const c of CASES) for (const top of TOPS) {
      const looks = lookByLook(applyTurns(readyState(c), top), SOLVING_HOLD, {});
      expect(looks.length).toBeLessThanOrEqual(2);
      looks.forEach(({ walk }, i) => { if (i) expect(walk.start).toBe(ends(looks[i - 1].walk)); });
      expect([c.id, done(c.step, ends(looks.at(-1)!.walk))]).toEqual([c.id, true]);
      if (c.step === 'oll' && looks.length > 1) {
        const line = texts(looks[0].walk).filter(Boolean).slice(0, 2).join(' ');
        expect(line).toMatch(/^(Line, left to right\.|L, front and right\.|Dot\. Any side\.|Line: turn it left to right\. Line\.|L: turn it to the front and right\. L\.)/);
        expect(looks[0].walk.ideas[0].lit).toEqual(EDGES);
        expect(edgesOriented(ends(looks[0].walk))).toBe(true);
      }
    }
  });

  it('is the same in a drill, with the top turn that’s needed there', () => {
    const start = applyTurns(readyState(caseOf('T')), "D'");
    const walk = drilled('pll:T', { alg: 0, top: 1, front: 'F', done: 0, from: start }, {});
    expect(ends(walk)).toBe(SOLVED);
    expect(texts(walk).slice(0, 3)).toEqual(['Headlights in front. Top to the left.', 'T. A block touches each end.', caseOf('T').idea]);
    expect([doneOf(turnsIn(walk), 0), doneOf(turnsIn(walk), 1)]).toEqual([0, 1]);
    // Half of a half turn isn't one.
    const half = turnsIn(walk).findIndex(({ text }) => text === 'R2');
    expect([doneOf(turnsIn(walk), half), doneOf(turnsIn(walk), half + 1), doneOf(turnsIn(walk), half + 2)]).toEqual([half, half, half + 1]);
  });
});

describe('what to keep in colour', () => {
  it('is only the edges while the first of two looks is practised', () => {
    for (const id of FIRST_LOOKS) {
      const item = itemOf('oll', id);
      expect(lastLayerLight(item, readyState(caseOf(id)))).toEqual(EDGES);
      // Any case with these edges will do.
      const [other] = CASES.filter((c) => c.step === 'oll' && c.id !== id && lookByLook(readyState(c), SOLVING_HOLD, {})[0].item === item);
      const plan = lastLayerPlan(readyState(other), SOLVING_HOLD, {}, item)!;
      expect(plan.hints[0].text).toMatch(/^(Line|L|Dot)[.,:]/);
      expect(edgesOriented(ends(plan.walk))).toBe(true);
    }
    expect(lastLayerLight('oll:27', readyState(caseOf('OLL 27')))).toBeNull();
    expect(lastLayerLight('pll:T', readyState(caseOf('T')))).toBeNull();
  });

  it('is one pair as well while a Sune is turned', () => {
    const { ideas } = caseWalk('oll:27');
    expect(ideas[0].lit).toMatchObject({ pieces: [], colour: 'D', stickers: [{ side: 'D' }, { side: 'D' }] });
    expect(ideas[1].lit).toEqual({ colour: 'D', stickers: [{ piece: 'FL', side: 'F' }, { piece: 'FL', side: 'L' }, { piece: 'UFL', side: 'U' }, { piece: 'UFL', side: 'F' }, { piece: 'UFL', side: 'L' }] });
    expect(caseWalk('oll:37').ideas[1].lit).toEqual({ colour: 'D' });
    expect(caseWalk('pll:Y').ideas[1].lit.pieces).toEqual(expect.arrayContaining(['DF', 'FL', 'UFL']));
    // The same while it's led on the cube.
    for (const id of ['OLL 27', 'Y'] as const) expect(handLesson(itemOf(caseOf(id).step, id), way(id, readyState(caseOf(id))), {}).ideas.at(-1)!.lit).toEqual(caseWalk(itemOf(caseOf(id).step, id)).ideas.at(-1)!.lit);
  });
});
