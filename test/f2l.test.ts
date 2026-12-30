import { describe, expect, it } from 'vitest';
import { COLOUR, SOLVING_HOLD, algTurns, heldText, rotateHold } from '../src/cube/hold';
import {
  CORNER_SLOTS, EDGE_SLOTS, FACES, type Face, SOLVED, applyTurns, formatTurns, fromPieces, parseTurns, toPieces,
} from '../src/cube/state';
import { SLOTS, type Slot, type Way, caseOf, pairCases, pairSolved, readPairs, waysToSolve } from '../src/f2l';
import { countTurns } from '../src/solve/solve';

// Everything here is checked on the stickers of a real state, not with the coach's own tables.
const cube = (held: string, hold = SOLVING_HOLD) => formatTurns(algTurns(held, hold));
const sideOf = (facelet: number) => FACES[Math.floor(facelet / 9)];
const cross = (state: string) => [1, 3, 5, 7, 10, 19, 37, 46].every((i) => state[i] === SOLVED[i]);
const solved = (state: string) => SLOTS.filter((slot) => pairSolved(state, slot));

/** Where a piece's stickers are: the side each colour shows on. */
function find(state: string, slots: number[][], colours: string): Record<string, Face> {
  const at = slots.find((place) => place.length === colours.length && place.every((i) => colours.includes(state[i])))!;
  return Object.fromEntries(at.map((i) => [state[i], sideOf(i)]));
}
const corner = (state: string, slot: Slot) => find(state, CORNER_SLOTS, `U${slot}`);
const edge = (state: string, slot: Slot) => find(state, EDGE_SLOTS, slot);
const onTop = (piece: Record<string, Face>) => Object.values(piece).includes('D');
const matching = (state: string, slot: Slot) => [...slot].every((colour) => corner(state, slot)[colour] === edge(state, slot)[colour]);

/** A cube with only this pair's pieces moved. Other pieces swap places with them. */
function place(slot: number, cornerPlace: number, twist: number, edgePlace: number, flip: number): string {
  const pieces = toPieces(SOLVED);
  [pieces.cp[slot], pieces.cp[cornerPlace]] = [pieces.cp[cornerPlace], slot];
  [pieces.ep[slot + 8], pieces.ep[edgePlace]] = [pieces.ep[edgePlace], slot + 8];
  pieces.co[cornerPlace] = twist;
  pieces.eo[edgePlace] = flip;
  return fromPieces(pieces);
}

/** Every way a pair can lie, except solved. */
const everyPlace = (slot: number): string[] => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) => [0, 1, 2].flatMap((twist) =>
  [4, 5, 6, 7, 8, 9, 10, 11].flatMap((e) => [0, 1].map((flip) => place(slot, c, twist, e, flip)))))
  .filter((state) => !pairSolved(state, SLOTS[slot]));

describe('reading the pairs', () => {
  it('needs the whole cross', () => {
    expect(readPairs(SOLVED)!.map((pair) => pair.status)).toEqual(['solved', 'solved', 'solved', 'solved']);
    expect(readPairs(applyTurns(SOLVED, 'U'))).toBeNull();
    expect(readPairs(applyTurns(SOLVED, 'R'))).toBeNull();
    expect(readPairs(applyTurns(SOLVED, 'D2'))).not.toBeNull();
  });

  it('tells apart the ways a pair can lie', () => {
    const status = (setup: string) => readPairs(applyTurns(SOLVED, setup))![SLOTS.indexOf('FL')].status;
    expect(status("L D2 L' D2")).toBe('together');
    expect(status("L D L' D L D L'")).toBe('ready');
    expect(status("L D' L' D' F L' F' L D'")).toBe('clashing');
    expect(status("L D2 L' D L D' L' D")).toBe('apart');
    expect(status("L D' L' D' L D L' D' L D2 L'")).toBe('stuck');
    expect(status("U F2 D' B2 U B2 R2 D F2 L2 U2 B2 L' B2 D' R2 F' R2 F' L2 F2 U")).toBe('elsewhere');
  });

  it('points at the right stickers', () => {
    for (const state of everyPlace(2).filter((_, i) => i % 7 === 0)) {
      for (const pair of readPairs(state)!) {
        const colours = (facelets: number[]) => facelets.map((i) => state[i]).sort().join('');
        expect(colours(pair.corner.facelets)).toBe([...`U${pair.slot}`].sort().join(''));
        expect(colours(pair.edge.facelets)).toBe([...pair.slot].sort().join(''));
        expect(pair.corner.colours).toEqual(corner(state, pair.slot));
        expect(pair.edge.at === 'top').toBe(onTop(edge(state, pair.slot)));
      }
    }
  });
});

describe('the 41 cases', () => {
  it('are all there, and need as many openings as a search by hand finds', () => {
    // From solved, open and close only the green-red slot, keeping one cube for each position of the pair.
    const at = (state: string) => JSON.stringify([corner(state, 'FR'), edge(state, 'FR')]);
    const openings = new Map([[at(SOLVED), 0]]);
    let edgeOfSearch = [SOLVED];
    for (let round = 1; edgeOfSearch.length; round++) {
      const next: string[] = [];
      for (const from of edgeOfSearch) for (const open of ['F', "R'"]) for (const top of ['D', 'D2', "D'"]) for (const last of ['', 'D', 'D2', "D'"]) {
        const state = applyTurns(from, `${open} ${top} ${open === 'F' ? "F'" : 'R'} ${last}`);
        if (openings.has(at(state))) continue;
        openings.set(at(state), round);
        next.push(state);
      }
      edgeOfSearch = next;
    }
    const found = new Map<string, number>();
    for (const state of everyPlace(0)) {
      const id = caseOf(state, 'FR')!;
      if (id !== 'elsewhere') found.set(id, openings.get(at(state))!);
    }
    expect(pairCases()).toHaveLength(41);
    expect(new Map(pairCases().map(({ id, level }) => [id, level]))).toEqual(found);
    expect([1, 2, 3].map((level) => pairCases().filter((each) => each.level === level).length)).toEqual([4, 29, 8]);
  });

  it('have the same name in every slot', () => {
    const setups = ["R U2 R' U'", "F' U F U2 F' U2 F", "R U' R' U R U2 R'"];
    for (const setup of setups) {
      const names = [0, 1, 2, 3].map((quarters) => {
        const hold = quarters ? rotateHold(SOLVING_HOLD, 'y', quarters as 1) : SOLVING_HOLD;
        const state = applyTurns(SOLVED, cube(setup, hold));
        return caseOf(state, SLOTS.find((slot) => !pairSolved(state, slot))!);
      });
      expect(new Set(names).size).toBe(1);
    }
  });
});

/** The cube before each step of a way, and after the last one. */
const replay = (start: string, way: Way) => way.steps.reduce((states, step) => [...states, applyTurns(states.at(-1)!, step.turns)], [start]);

/** Does the sentence's claim hold on the stickers? */
function isTrue(key: string, text: string, slot: Slot, before: string, turns: string, after: string): boolean {
  const all = parseTurns(turns);
  const opening = all.findIndex(({ face }) => face !== 'D');
  const lined = applyTurns(before, formatTurns(all.slice(0, opening)));
  const opened = applyTurns(before, formatTurns(all.slice(0, opening + 1)));
  const [c, e] = [(state: string) => corner(state, slot), (state: string) => edge(state, slot)];
  const same = (a: Record<string, Face>, b: Record<string, Face>) => JSON.stringify(a) === JSON.stringify(b);
  const together = (state: string) => onTop(c(state)) && onTop(e(state)) && matching(state, slot);
  const whiteUp = (state: string) => c(state).U === 'D';
  const tucked = (piece: 'corner' | 'edge') => (piece === 'corner'
    ? onTop(c(before)) && !onTop(c(opened)) && onTop(e(opened)) : onTop(e(before)) && !onTop(e(opened)) && onTop(c(opened)));
  const [idea, piece] = [key.split('-')[0], key.split('-').find((word) => word === 'corner' || word === 'edge') as 'corner' | 'edge'];
  const where = piece === 'edge' ? e : c;
  // Any side or slot it names is the right one.
  const side = /(?:open|opening|turning) (white|red|green|yellow|orange|blue)/i.exec(text)?.[1];
  if (side && side !== COLOUR[all[opening].face]) return false;
  const named = SLOTS.find((each) => text.includes(`${COLOUR[each[0] as Face]}-${COLOUR[each[1] as Face]} slot`));
  const holder = idea === 'park' ? after : before;
  if (named && ![c(holder), e(holder)].some((at) => !onTop(at) && [...named].every((face) => Object.values(at).includes(face as Face)))) return false;
  switch (key) {
    case 'rule': {
      const side = Object.entries(e(lined)).find(([, face]) => face !== 'D')![0] as Face;
      return all[opening].face === side && text.includes(`open ${COLOUR[side]}`) && matching(opened, slot)
        && same(e(lined), e(opened)) && !same(c(lined), c(opened));
    }
    // Opening without moving them first would take at least one of them away.
    case 'clear': return together(before) && together(opened)
      && !(same(c(before), c(applyTurns(before, formatTurns([all[opening]])))) && same(e(before), e(applyTurns(before, formatTurns([all[opening]])))));
    case 'straight-in': return together(before) && together(opened) && opening === 0;
    case 'close': return pairSolved(after, slot);
    case 'slide-away': return matching(before, slot) && together(after);
    case 'corner-rises': return !onTop(c(before)) && together(after);
    case 'edge-rises': case 'both-meet': return !onTop(e(before)) && together(after);
    case 'corner-swings': return onTop(c(before)) && onTop(e(before)) && !together(before) && together(after);
    case 'lift-to-edge': return !onTop(c(before)) && onTop(e(before)) && together(after);
    case 'tip-to-edge': case 'tip-block': return whiteUp(before) && !onTop(e(before)) && together(after) && matching(before, slot) === (key === 'tip-block');
    case 'lift-both': return !onTop(c(before)) && !onTop(e(before)) && onTop(c(after)) && onTop(e(after));
    case 'lift-block': return !onTop(c(before)) && !onTop(e(before)) && matching(before, slot) && together(after);
    case 'lift-corner-past': return !onTop(c(before)) && onTop(c(after)) && onTop(e(before)) && !onTop(e(after));
    case 'lift-edge-past': return !onTop(e(before)) && onTop(e(after)) && onTop(c(before)) && !onTop(c(after));
    case 'tip': return whiteUp(before) && !whiteUp(after) && onTop(c(after));
    case 'tip-and-lift': return whiteUp(before) && !whiteUp(after) && !onTop(e(before)) && onTop(e(after));
    case 'swing-first': return onTop(c(before)) && onTop(c(after)) && !onTop(e(before)) && !onTop(e(after));
  }
  if (idea === 'park') return onTop(where(before)) && !onTop(where(after));
  if (idea === 'lift') return !onTop(where(before)) && onTop(where(after));
  if (idea === 'clash') return tucked(piece) && !matching(before, slot) && onTop(c(after)) && onTop(e(after));
  if (idea === 'pass' || idea === 'tuck') return tucked(piece);
  throw new Error(`Nothing checks "${key}"`);
}

describe('ways to solve a pair', () => {
  it('work from every position, with true and short explanations', () => {
    const keys = new Set<string>();
    // Every position for a front and a back slot. The other two are mirror images, so some will do.
    for (const [slot, step] of [[1, 1], [2, 1], [0, 9], [3, 9]]) {
      const name = SLOTS[slot];
      for (const state of everyPlace(slot).filter((_, i) => i % step === 0)) {
        const [way] = waysToSolve(state, name, SOLVING_HOLD, 1);
        const states = replay(state, way);
        const end = states.at(-1)!;
        expect(applyTurns(state, way.turns)).toBe(end);
        expect(cross(end)).toBe(true);
        expect(solved(end)).toEqual(expect.arrayContaining([name, ...solved(state)]));
        expect(way.count).toBe(countTurns(way.turns));
        expect(way.count).toBeLessThanOrEqual(12);
        expect(way.held).toBe(heldText(way.hold, way.turns));
        if (slot < 2) expect(way.rotation).toBeNull();
        way.steps.forEach((each, i) => {
          keys.add(each.key);
          expect(each.held).toBe(heldText(way.hold, each.turns));
          expect(each.say.split(' ').length, each.say).toBeLessThanOrEqual(14);
          expect(isTrue(each.key, each.say, name, states[i], each.turns, states[i + 1]), `${each.key}: ${way.held}`).toBe(true);
        });
      }
    }
    expect(keys.size).toBeGreaterThan(25);
  }, 20_000);

  it('come best first, are all different and all work', () => {
    const state = applyTurns(SOLVED, "U F2 D' B2 U B2 R2 D F2 L2 U2 B2 L' B2 D' R2 F' R2 F' L2 F2 U");
    for (const slot of SLOTS) {
      const ways = waysToSolve(state, slot, SOLVING_HOLD);
      expect(ways.length).toBeGreaterThan(0);
      expect(new Set(ways.map((way) => way.turns)).size).toBe(ways.length);
      ways.forEach((way, i) => {
        expect(solved(applyTurns(state, way.turns))).toContain(slot);
        if (i) expect(way.effort).toBeGreaterThanOrEqual(ways[i - 1].effort);
      });
    }
  });

  it('are the ones a good solver would use', () => {
    const best = (setup: string, slot: Slot = 'FL') => waysToSolve(applyTurns(SOLVED, setup), slot, SOLVING_HOLD)[0].held;
    expect(best("L D L' D L D L'")).toBe("R U R'");
    expect(best("L D2 L' D2")).toBe("U R U' R'");
    expect(best("L D2 L' D L D' L' D")).toBe("U' R U R' U2 R U' R'");
    expect(best("L D' L' D' F L' F' L D'")).toBe("F' U F U2 R U R'");
    expect(best("L D L' D' L D' L' D2")).toBe("R U' R' U2 R U R'");
    expect(best("L D' L' D L D' L' D2")).toBe("F' U F R U R'");
    expect(best("L D' L' D' L D2 L' D")).toBe("U R U R' U2 R U R'");
    expect(best("L' D' L D' L' D' L", 'BL')).toBe("R' U' R");
  });

  it('never say more than needed about where the cube is held', () => {
    const state = applyTurns(SOLVED, "L D2 L' D2");
    // Tipped so yellow faces the solver: named as if it were tilted back up.
    const [way] = waysToSolve(state, 'FL', { up: 'B', front: 'D' }, 1);
    expect(way.hold).toEqual({ up: 'D', front: 'F' });
    expect(way.held).toBe("U R U' R'");
    expect(waysToSolve(applyTurns(state, 'L'), 'FL', SOLVING_HOLD)).toEqual([]);
    expect(waysToSolve(state, 'BR', SOLVING_HOLD)).toEqual([]);
  });
});
