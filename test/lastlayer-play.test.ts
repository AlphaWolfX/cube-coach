import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, invertTurn } from '../src/cube/state';
import {
  CASES, type CaseId, HANDLES, OLL, PLL, TWO_LOOK_OLL, afterTop, algorithms, caseOf, casesIn, deciding, f2lSolved, follow, oriented, readChunks, readyState,
} from '../src/lastlayer';

const LINED_UP = [0, 1, 2, 3].map((top) => Array.from({ length: top }, () => ({ face: 'D', quarters: 1 } as const)).reduce(applyTurn, SOLVED));

describe('playing an algorithm', () => {
  it('solves the case it was looked at as, whichever algorithm is chosen', () => {
    for (const c of CASES) for (const alg of algorithms(c)) {
      const end = algTurns(alg.text, SOLVING_HOLD).reduce(applyTurn, readyState(c));
      expect([c.id, alg.text, c.step === 'oll' ? f2lSolved(end) && oriented(end) : LINED_UP.includes(end)]).toEqual([c.id, alg.text, true]);
    }
  });

  it('begins with a top turn where an algorithm starts from another side', () => {
    const [first, second] = algorithms(caseOf('OLL 21'));
    expect(first.chunks[0].text[0]).not.toBe('U');
    expect(second.chunks[0].text).toMatch(/^U['2]?$/);
    // One more before it is joined to that one.
    expect(afterTop(afterTop(first, 1), 1).chunks.slice(0, 2).map(({ text }) => text)).toEqual(['U2', first.chunks[0].text]);
    expect(afterTop(afterTop(first, 1), 3).text).toBe(first.text);
  });

  it('puts the chosen one first, also one of their own', () => {
    for (const c of CASES) for (const choice of algorithms(c)) {
      const list = algorithms(c, choice.key);
      expect(list[0]).toEqual(choice);
      expect(list).toHaveLength(algorithms(c).length);
    }
    const c = caseOf('T');
    const own = "R U R' U' R' F R2 U' R' U' R U R' F' U";
    expect(algorithms(c, own).map(({ text }) => text)).toEqual([own, ...algorithms(c).map(({ text }) => text)]);
    // Nonsense from an old backup is left out.
    expect(algorithms(c, 'R U')).toEqual(algorithms(c));
  });

  it('never asks for more than eight turns at once', () => {
    for (const c of CASES) for (const { chunks, text } of algorithms(c)) expect([text, Math.max(...chunks.map((chunk) => chunk.text.split(' ').length)) <= 8]).toEqual([text, true]);
  });

  it('goes from any cube, and says how far the top is left to turn', () => {
    const c = caseOf('T');
    for (const top of [0, 1, 2, 3]) for (const before of [0, 1, 2, 3]) {
      const turned = (state: string, by: number) => Array.from({ length: by }, () => ({ face: 'D', quarters: 1 } as const)).reduce(applyTurn, state);
      // The same case, turned as a whole, and with the rest of the cube turned below it.
      const start = turned(algTurns(c.algs[0].text, SOLVING_HOLD).toReversed().map(invertTurn).reduce(applyTurn, turned(SOLVED, top)), before);
      const [{ text, after }] = algorithms(c, undefined, start);
      expect(turned(algTurns(text, SOLVING_HOLD).reduce(applyTurn, start), after)).toBe(SOLVED);
    }
  });
});

describe('what decides a case', () => {
  /** The held side a sticker is on, and its place from the left, while the case is ready. Typed by hand, as in lastlayer-teach. */
  const SIDES = { F: [26, 25, 24], R: [44, 43, 42], B: [53, 52, 51], L: [17, 16, 15] };
  const ALL = ['F', 'R', 'B', 'L'] as const;
  /** Which piece a side's sticker belongs to, by the colours of all its stickers. */
  const PIECES = [[26, 29, 15], [25, 28], [24, 27, 44], [43, 30], [42, 33, 53], [52, 34], [51, 35, 17], [16, 32]];
  const lit = (id: CaseId, top = 0) => {
    const state = Array.from({ length: top }, () => 'D').reduce((now) => applyTurns(now, 'D'), readyState(caseOf(id)));
    const name = (colours: string) => [...colours].sort().join('');
    const pieces = new Map(PIECES.map((places) => [name(places.map((place) => state[place]).join('')), places]));
    return deciding(state).map(({ piece, side }) => {
      const place = pieces.get(name(piece))!.find((one) => state[one] === side)!;
      const on = ALL.find((one) => SIDES[one].includes(place));
      return on ? `${on}${SIDES[on].indexOf(place) + 1}` : 'top';
    }).sort();
  };

  it('is every bar, block and pair of headlights of a PLL', () => {
    // A J has two more blocks behind, and a U the same headlights on the other side, but it's what the words name that says which it is.
    expect([lit('Ja'), lit('Jb')]).toEqual([['F1', 'F2', 'L1', 'L2', 'L3'], ['F2', 'F3', 'L1', 'L2', 'L3']]);
    expect([lit('Ua'), lit('Ub')].map((stickers) => [...new Set(stickers.map(([side]) => side))].join(''))).toEqual(['BFR', 'BFL']);
    for (const { id } of PLL.filter((c) => !/^[JU]/.test(c.id))) {
      const state = readyState(caseOf(id));
      const matching = ALL.flatMap((side) => {
        const [a, b, c] = SIDES[side].map((place) => state[place]);
        return [...(a === c ? [1, 3] : []), ...(a === b ? [1, 2] : []), ...(b === c ? [2, 3] : [])].map((place) => `${side}${place}`);
      });
      expect(lit(id), id).toEqual(expect.arrayContaining(matching));
      // The rest are the edges between headlights, the far ends beside two blocks that meet, and what's special about an E.
      const more = new Set(lit(id).filter((sticker) => !matching.includes(sticker)));
      expect([id, more.size]).toEqual([id, { H: 4, Z: 4, Aa: 2, Ab: 2, V: 2, E: 2 }[id as string] ?? 0]);
    }
    expect(lit('T')).toEqual(['B2', 'B3', 'F1', 'F2', 'L1', 'L3']);
    expect(lit('E')).toEqual(['F1', 'L2']);
  });

  it('stays with its pieces when the top is turned', () => {
    const turned = { F: 'L', L: 'B', B: 'R', R: 'F' } as Record<string, string>;
    for (const { id } of PLL) if (!['H', 'Na', 'Nb', 'E', 'Z'].includes(id)) expect(lit(id, 1), id).toEqual(lit(id).map((one) => `${turned[one[0]]}${one[1]}`).sort());
  });

  it('is only a corner or two where all four edges are yellow, and nothing for other OLLs', () => {
    expect(lit('OLL 27')).toEqual(['F3', 'top']);
    expect(lit('OLL 26')).toEqual(['F1', 'top']);
    expect(lit('OLL 23')).toEqual(['F1', 'F3']);
    expect(lit('OLL 21')).toEqual(['R1', 'R3']);
    for (const c of OLL) expect(deciding(readyState(c)).length > 0, c.id).toBe(c.shape === 'Cross');
  });
});

describe('what to remember it by', () => {
  it('has the turns of the first algorithm, in pieces, for every case', () => {
    for (const c of CASES) {
      const { idea, parts } = HANDLES[c.id];
      const [choice] = algorithms(c);
      expect(readChunks(parts.map(([turns]) => turns).join(' ')).text, c.id).toBe(c.algs[0].text);
      expect(choice.chunks.map(({ text }) => text), c.id).toEqual(parts.map(([turns]) => turns));
      expect(idea.split(' ').length, `${c.id}: ${idea}`).toBeLessThanOrEqual(14);
      for (const [, thought] of parts) expect(thought.split(' ').length, `${c.id}: ${thought}`).toBeLessThanOrEqual(11);
    }
  });

  it('leans on another case only in the idea, and only on a few', () => {
    const twoLooks = new Set(TWO_LOOK_OLL);
    for (const c of CASES) for (const [, thought] of HANDLES[c.id].parts) for (const id of casesIn(thought)) expect(twoLooks.has(id), `${c.id}: ${thought}`).toBe(true);
    const leaning = CASES.filter(({ idea }) => casesIn(idea).some((id) => !twoLooks.has(id)));
    expect(leaning.map(({ id }) => [id, casesIn(caseOf(id).idea)])).toEqual([['F', ['T']], ['Jb', ['T']], ['Na', ['Jb']]]);
    // Whoever doesn't know that one gets the thought of the first piece.
    for (const { id } of leaning) expect(HANDLES[id].parts[0][1]).not.toBe('');
  });

  it('calls nothing a sexy move or a sledgehammer that isn’t one', () => {
    for (const { id } of CASES) for (const [turns, thought] of HANDLES[id].parts) {
      if (/sexy move( backwards)?[,.]/i.test(thought) && !/, but /.test(thought)) expect(turns, `${id}: ${thought}`).toContain(/backwards/.test(thought) ? "U R U' R'" : "R U R' U'");
      if (/sledgehammer\.$/i.test(thought)) expect(turns, `${id}: ${thought}`).toMatch(/[rR]' F R F'/);
      if (/only begun/.test(thought)) expect(turns, id).toBe("R' F");
    }
  });

  it('follows the pair that leaves first and comes back', () => {
    for (const c of CASES) {
      const { follow: watched } = HANDLES[c.id];
      if (!watched) continue;
      const steps = follow({ chunks: algorithms(c)[0].chunks });
      expect([c.id, steps.flatMap((step) => step.out)[0], steps.at(-1)!.out]).toEqual([c.id, watched === 'front-right' ? 0 : 1, []]);
    }
  });
});
