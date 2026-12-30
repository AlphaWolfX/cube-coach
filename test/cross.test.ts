import { describe, expect, it } from 'vitest';
import {
  CROSS_EDGES, type CrossEdge, type Route, crossHints, crossRoutes, crossTurnsLeft, planCross,
} from '../src/cross';
import { CROSS_COUNT, distancesFrom, solvedDistances } from '../src/cross/distance';
import { COLOUR, HOLDS, SOLVING_HOLD, heldText } from '../src/cube/hold';
import {
  EDGE_SLOTS, FACES, type Face, SOLVED, type Turn, applyTurn, applyTurns, formatTurns, parseTurns,
} from '../src/cube/state';

/** Repeatable, so a failure can be looked at again. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}
const ALL_TURNS = FACES.flatMap((face) => ([1, 2, 3] as const).map((quarters): Turn => ({ face, quarters })));
function scrambled(random: () => number, length = 25): string {
  return Array.from({ length }, () => ALL_TURNS[Math.floor(random() * 18)]).reduce(applyTurn, SOLVED);
}

// Everything below reads the 54 letters directly, without the coach's own view of a cross.
const faceAt = (i: number): Face => FACES[Math.floor(i / 9)];
/** The two faces an edge is on: first the one its white sticker is on, then the other. */
function whereIs(state: string, edge: CrossEdge): [Face, Face] {
  for (const [a, b] of EDGE_SLOTS) {
    if (state[a] === 'U' && state[b] === edge) return [faceAt(a), faceAt(b)];
    if (state[b] === 'U' && state[a] === edge) return [faceAt(b), faceAt(a)];
  }
  throw new Error(`No ${edge}`);
}
const isHome = (state: string, edge: CrossEdge) => whereIs(state, edge).join('') === `U${edge}`;
const crossDone = (state: string) => CROSS_EDGES.every((edge) => isHome(state, edge));
const whiteLeft = (turns: readonly Turn[]) => turns.filter(({ face }) => face === 'U').reduce(applyTurn, SOLVED);
/** Once the white turns still to come are done, this edge will be home without any other turn. */
const isIn = (state: string, edge: CrossEdge, toCome: readonly Turn[]) =>
  isHome(toCome.filter(({ face }) => face === 'U').reduce(applyTurn, state), edge);
/** One turn of a side would put this edge in. */
const isReady = (state: string, edge: CrossEdge, toCome: readonly Turn[]) => !isIn(state, edge, toCome)
  && ALL_TURNS.some((turn) => !'UD'.includes(turn.face) && isIn(applyTurn(state, turn), edge, toCome));
const isFlipped = (state: string, edge: CrossEdge) => {
  const [white, other] = whereIs(state, edge);
  return 'UD'.includes(other) && !'UD'.includes(white);
};
const COLOURS = Object.fromEntries(FACES.map((face) => [COLOUR[face], face])) as Record<string, Face>;
const edgeNamed = (name: string) => COLOURS[name] as CrossEdge;

describe('how many turns a cross needs', () => {
  it('knows all 190,080 crosses', () => {
    const all = solvedDistances();
    const counts = Array.from({ length: 10 }, (_, turns) => all.ring(turns)).map(([from, to]) => to - from);
    // The same counts others have published for a fixed cross colour.
    expect(counts).toEqual([1, 15, 158, 1394, 9809, 46381, 97254, 34966, 102, 0]);
    expect(counts.reduce((a, b) => a + b)).toBe(CROSS_COUNT);
  });

  it('is right for every cross two turns away, and one step better or worse after any turn', () => {
    for (const a of ALL_TURNS) for (const b of ALL_TURNS) {
      const state = applyTurn(applyTurn(SOLVED, a), b);
      const one = ALL_TURNS.some((turn) => crossDone(applyTurn(state, turn)));
      expect(crossTurnsLeft(state)).toBe(crossDone(state) ? 0 : one ? 1 : 2);
    }
    const random = seeded(11);
    for (let i = 0; i < 50; i++) {
      const state = scrambled(random);
      const left = crossTurnsLeft(state);
      const after = ALL_TURNS.map((turn) => crossTurnsLeft(applyTurn(state, turn)));
      if (left > 0) expect(Math.min(...after)).toBe(left - 1);
      expect(Math.max(...after)).toBeLessThanOrEqual(left + 1);
    }
  });

  it('gets from any cross to any other in eight turns', () => {
    for (const index of [500, 60_000, 190_079]) {
      const from = distancesFrom(solvedDistances().nth(index));
      const [start, end] = from.ring(8);
      expect(end).toBe(CROSS_COUNT);
      expect(from.ring(9)).toEqual([CROSS_COUNT, CROSS_COUNT]);
      expect(end - start).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('choosing a route', () => {
  const random = seeded(7);
  const plans = Array.from({ length: 150 }, () => {
    const state = scrambled(random);
    return { state, plan: planCross(state) };
  });

  it('always finishes the cross, with no turn that does nothing', () => {
    for (const { state, plan } of plans) {
      for (const route of [plan.route, ...plan.others]) {
        expect(route.turns.length).toBeGreaterThanOrEqual(plan.best);
        expect(route.turns.length).toBeLessThanOrEqual(plan.best + 1);
        expect(formatTurns(route.turns)).toBe(route.text);
        expect(route.held).toBe(heldText(SOLVING_HOLD, route.text));
        let now = state;
        for (const turn of route.turns) {
          expect(crossDone(now)).toBe(false);
          const next = applyTurn(now, turn);
          expect(CROSS_EDGES.some((edge) => whereIs(now, edge).join() !== whereIs(next, edge).join())).toBe(true);
          now = next;
        }
        expect(crossDone(now)).toBe(true);
      }
    }
  });

  it('offers a shortest route too when it picks a longer one, which is not often', () => {
    const longer = plans.filter(({ plan }) => plan.route.turns.length > plan.best);
    for (const { plan } of longer) expect(plan.others.some(({ turns }) => turns.length === plan.best)).toBe(true);
    expect(longer.length / plans.length).toBeGreaterThan(0.03);
    expect(longer.length / plans.length).toBeLessThan(0.15);
    for (const { plan: { best, route, others } } of plans) {
      expect(others.length).toBeLessThanOrEqual(2);
      for (const other of others) if (other.turns.length > best) expect(other.turns[0]).not.toEqual(route.turns[0]);
    }
  });

  it('avoids the side at the back, and says when another side in front is easier', () => {
    const turnsOf = (face: Face) => plans.flatMap(({ plan }) => plan.route.turns).filter((turn) => turn.face === face).length;
    expect(turnsOf('B') * 1.5).toBeLessThan(turnsOf('L'));
    const easier = plans.filter(({ plan }) => plan.easierHold);
    expect(easier.length).toBeGreaterThan(15);
    for (const { state, plan } of easier.slice(0, 10)) {
      const other = planCross(state, plan.easierHold!);
      expect(HOLDS).toContainEqual(plan.easierHold);
      expect(plan.easierHold!.up).toBe('D');
      expect(other.route.effort).toBeLessThanOrEqual(plan.route.effort - 1);
      expect(other.route.held).toBe(heldText(plan.easierHold!, other.route.text));
    }
  });

  it('has nothing to do once the cross is done', () => {
    const { plan } = plans[0];
    const none = applyTurns(SOLVED, "R' D R D2");
    expect(planCross(none)).toMatchObject({ best: 0, route: { text: '', ideas: [], headline: null }, others: [], easierHold: null });
    expect(crossHints(planCross(none).route)).toEqual([]);
    // Answers can be sent from a worker as they are.
    expect(structuredClone(plan)).toEqual(plan);
  });

  it('gives hints that lead through the whole route', () => {
    for (const { plan: { route } } of plans) {
      const hints = crossHints(route);
      const [look, idea, turns] = hints;
      expect([look.text!.startsWith('Look at '), look.to, idea.to]).toEqual([true, 0, 0]);
      expect(turns).toMatchObject({ text: null, from: 0 });
      hints.slice(3).forEach(({ from }, i) => expect(from).toBe(hints[i + 2].to));
      expect(hints.at(-1)!.to).toBe(route.turns.length);
      expect(hints.length).toBeLessThanOrEqual(6);
    }
  });

  it('lists routes from easiest to hardest', () => {
    const routes = crossRoutes(plans[0].state, 8);
    expect(routes[0]).toEqual(plans[0].plan.route);
    expect(routes.map(({ effort }) => effort)).toEqual(routes.map(({ effort }) => effort).sort((a, b) => a - b));
    expect(new Set(routes.map(({ text }) => text)).size).toBe(routes.length);
  });

  it('never says anything about a turn that isn’t so', () => {
    const said = new Set<string>();
    for (const { state, plan } of plans) {
      for (const route of [plan.route, ...plan.others]) {
        const states = [state];
        for (const turn of route.turns) states.push(applyTurn(states.at(-1)!, turn));
        checkJobs(route, states);
        for (const idea of route.ideas) {
          said.add(idea.kind);
          checkSentence(idea.text, route, states, idea.from, idea.to);
        }
        // One sentence at a time, and the headline is one of them.
        route.ideas.slice(1).forEach((idea, i) => expect(idea.from).toBeGreaterThanOrEqual(route.ideas[i].to));
        expect(route.ideas.length).toBeLessThanOrEqual(3);
        if (route.headline) expect(route.ideas).toContain(route.headline);
      }
      expect(plan.route.headline).not.toBeNull();
    }
    expect(said.size).toBeGreaterThanOrEqual(9);
  });
});

function checkJobs(route: Route, states: string[]): void {
  route.jobs.forEach((job, i) => {
    const toCome = route.turns.slice(i + 1);
    const moved = CROSS_EDGES.filter((edge) => whereIs(states[i], edge).join() !== whereIs(states[i + 1], edge).join());
    expect(job.moves).toEqual(moved);
    if (job.places) {
      // It's in, and from here on only white turns move it.
      for (let k = i + 1; k < states.length; k++) expect(isIn(states[k], job.places, route.turns.slice(k))).toBe(true);
      expect(isIn(states[i], job.places, route.turns.slice(i))).toBe(false);
    }
    for (const edge of job.readies) expect(isReady(states[i + 1], edge, toCome)).toBe(true);
    for (const edge of job.tipsOut) expect([isFlipped(states[i], edge), isFlipped(states[i + 1], edge)]).toEqual([true, false]);
    for (const edge of job.lifts) expect(isIn(states[i], edge, route.turns.slice(i))).toBe(true);
  });
  expect(route.order).toEqual(route.jobs.flatMap(({ places }) => places ?? []));
}

/** Reads a sentence back and checks what it claims on the cube itself. */
function checkSentence(text: string, { turns }: Route, states: string[], from: number, to: number): void {
  expect(text.split(' ').length).toBeLessThanOrEqual(15);
  expect(text).not.toMatch(/\b[URFDLB]['2]?(?=[ .,;:]|$)|left (?!white)|\bright\b|\btop\b|\bbottom\b|clockwise|optimal|solution|slot|orient/);
  const before = states[from];
  const after = states[to];
  const toCome = turns.slice(to);
  const match = (pattern: RegExp) => pattern.exec(text)?.slice(1);
  let m;
  if ((m = match(/^(?:Put|Then put) white-(\w+) on the (\w+) side/))) {
    expect(whereIs(after, edgeNamed(m[0]))).toContain(COLOURS[m[1]]);
    expect(whereIs(before, edgeNamed(m[0]))).not.toContain(COLOURS[m[1]]);
    // The next edge to go in there takes it along.
    const carrier = turns.findIndex(({ face }, i) => i >= to && face === COLOURS[m![1]]);
    expect(whereIs(states[carrier], edgeNamed(m[0]))).not.toEqual(whereIs(states[carrier + 1], edgeNamed(m[0])));
  } else if ((m = match(/^Turning (\w+) drops white-(\w+) in(.*) and (gets|unflips) white-(\w+)/))) {
    const [side, placed, landing, helps, carried] = m;
    expect(turns[from].face).toBe(COLOURS[side]);
    expect(isIn(before, edgeNamed(placed), turns.slice(from))).toBe(false);
    expect(isIn(after, edgeNamed(placed), toCome)).toBe(true);
    if (helps === 'gets') expect(isReady(after, edgeNamed(carried), toCome)).toBe(true);
    else expect([isFlipped(before, edgeNamed(carried)), isFlipped(after, edgeNamed(carried))]).toEqual([true, false]);
    const near = /^ (beside|opposite) white-(\w+)/.exec(landing);
    expect(isHome(after, edgeNamed(placed))).toBe(landing === '');
    if (near) {
      const sides = [placed, near[2]].map((edge) => whereIs(after, edgeNamed(edge))[1]).sort().join('');
      expect(['FR', 'FL', 'BL', 'BR'].includes(sides)).toBe(near[1] === 'beside');
      expect(isIn(after, edgeNamed(near[2]), toCome)).toBe(true);
    }
  } else if ((m = match(/^White-(\w+) is in white-(\w+)’s place: turning (\w+) swaps them/))) {
    expect(whereIs(before, edgeNamed(m[0])).sort()).toEqual(['U', edgeNamed(m[1])].sort());
    expect(turns[from].face).toBe(COLOURS[m[2]]);
    expect(isHome(after, edgeNamed(m[1]))).toBe(true);
    expect(isReady(after, edgeNamed(m[0]), toCome)).toBe(true);
  } else if ((m = match(/^One (\w+) turn (?:lines up|gets) (.*?)(?: ready)?\.$/))) {
    expect(turns[from].face).toBe(COLOURS[m[0]]);
    const edges = m[1].match(/white-\w+/g)!.map((name) => edgeNamed(name.slice(6)));
    expect(edges.length).toBeGreaterThan(1);
    for (const edge of edges) expect(isReady(after, edge, toCome)).toBe(true);
  } else if ((m = match(/^Turn (\w+) so white-(\w+) meets its gap/))) {
    expect(turns[from].face).toBe(COLOURS[m[0]]);
    expect([isReady(before, edgeNamed(m[1]), turns.slice(from)), isReady(after, edgeNamed(m[1]), toCome)]).toEqual([false, true]);
  } else if ((m = match(/^White-(\w+) is flipped/))) {
    expect([isFlipped(before, edgeNamed(m[0])), isFlipped(after, edgeNamed(m[0]))]).toEqual([true, false]);
  } else if ((m = match(/^Place the others around white-(\w+)(; one white turn at the end fixes all four)?/))) {
    expect(isIn(after, edgeNamed(m[0]), toCome)).toBe(true);
    expect(isHome(after, edgeNamed(m[0]))).toBe(false);
    if (m[1]) expect(toCome.findIndex(({ face }) => face === 'U')).toBe(toCome.length - 1);
  } else if ((m = match(/^Start with white-(\w+)\. (It goes straight in)?/))) {
    expect([from, isIn(after, edgeNamed(m[0]), toCome)]).toEqual([0, true]);
    expect(isHome(after, edgeNamed(m[0]))).toBe(m[1] !== undefined);
  } else if ((m = match(/^White-(\w+) steps out/))) {
    expect(isIn(before, edgeNamed(m[0]), turns.slice(from))).toBe(true);
    expect(isIn(after, edgeNamed(m[0]), toCome)).toBe(false);
  } else if ((m = match(/^Match (.*) to (?:its|their) centres? first/))) {
    for (const name of m[0].match(/white-\w+/g)!) {
      expect([isHome(before, edgeNamed(name.slice(6))), isHome(after, edgeNamed(name.slice(6)))]).toEqual([false, true]);
    }
  } else if (text.startsWith('All four already fit')) {
    expect(turns.map(({ face }) => face)).toEqual(['U']);
  } else {
    expect(text).toBe('Each side turn drops one edge in and gets the next ready.');
    for (let i = from; i < to; i++) {
      const placed = (at: number) => CROSS_EDGES.filter((edge) => isIn(states[at], edge, turns.slice(at)));
      const next = placed(i + 2).filter((edge) => !placed(i + 1).includes(edge));
      expect(placed(i + 1).length).toBe(placed(i).length + 1);
      expect(next).toHaveLength(1);
      expect([isReady(states[i], next[0], turns.slice(i)), isReady(states[i + 1], next[0], turns.slice(i + 1))]).toEqual([false, true]);
    }
  }
}

describe('worked examples', () => {
  const said = (scramble: string) => {
    const { best, route } = planCross(applyTurns(SOLVED, scramble));
    const ideas = route.ideas.map(({ from, to, text }) => `${formatTurns(route.turns.slice(from, to))}: ${text}`);
    return { best, text: route.text, ideas };
  };

  it.each([
    ["B' R D'", 3, "D R' B", ['D: Put white-blue on the red side first.', "R': Turning red drops white-red in and gets white-blue ready."]],
    ["B' R'", 2, 'R B', ['R: White-blue is in white-red’s place: turning red swaps them and leaves white-blue ready.']],
    ["U' R' U F'", 4, "F U' R U", ['F: White-green is flipped, so bring it out to the side.', "U': Turn white so white-green meets its gap."]],
    ['U', 1, "U'", ["U': All four already fit. Just turn white."]],
    ["F2 R2 D'", 3, 'D R2 F2', ['D: One yellow turn lines up white-red and white-green.']],
    ["U' R' F' L' B' R'", 6, 'R B L F R U', ['R: White-red is flipped, so bring it out to the side.', 'B L F: Each side turn drops one edge in and gets the next ready.']],
    ["U' R' F2 L'", 4, 'L F2 R U', ['L: Place the others around white-red; one white turn at the end fixes all four.', 'F2: Turning green drops white-orange in beside white-blue and gets white-green ready.']],
    ["F' L' B2 D2 U'", 5, 'U D2 B2 L F', ['U: Put white-green on the orange side first.', 'B2 L: Each side turn drops one edge in and gets the next ready.']],
  ])('%s', (scramble, best, text, ideas) => {
    expect(said(scramble)).toEqual({ best, text, ideas });
  });

  it('lines up two edges with one white turn', () => {
    const { best, text, ideas } = said("U R F U'");
    expect([best, text]).toEqual([4, "U F' R' U'"]);
    expect(ideas[0]).toBe('U: One white turn lines up white-red and white-blue.');
  });

  it('picks a longer route when the shortest is awkward', () => {
    const { best, route, others } = planCross(applyTurns(SOLVED, "U L' U R2 D' F R'"));
    expect([best, route.turns.length]).toEqual([6, 7]);
    const shortest = others.find(({ turns }) => turns.length === 6)!;
    expect(shortest.effort).toBeGreaterThan(route.effort);
  });

  it('gives the answer away one step at a time', () => {
    const { route } = planCross(applyTurns(SOLVED, "B' R D'"));
    expect(crossHints(route)).toEqual([
      { text: 'Look at white-red and white-blue.', edges: ['R', 'B'], from: 0, to: 0 },
      { text: 'Put white-blue on the red side first.', edges: ['R', 'B'], from: 0, to: 0 },
      { text: null, edges: ['R', 'B'], from: 0, to: 1 },
      { text: 'Turning red drops white-red in and gets white-blue ready.', edges: ['R', 'B'], from: 1, to: 3 },
    ]);
    // White underneath and green in front, the red side is on the left.
    expect(route.held).toBe("U L' B");
    expect(parseTurns(route.held)).toHaveLength(3);
  });
});
