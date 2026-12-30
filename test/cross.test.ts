import { describe, expect, it } from 'vitest';
import {
  CROSS_EDGES, type CrossEdge, type Route, crossHints, crossRoutes, crossTurnsLeft, planCross, restText, reviewCross, turnHints,
} from '../src/cross';
import { CROSS_COUNT, distancesFrom, solvedDistances } from '../src/cross/distance';
import { COLOUR, HOLDS, SOLVING_HOLD, heldText } from '../src/cube/hold';
import {
  EDGE_SLOTS, FACES, type Face, SOLVED, type Turn, applyTurn, applyTurns, formatTurns, invertTurns, parseTurns,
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
/** Whether another white edge is where this one has to go. */
const gapIsTaken = (state: string, edge: CrossEdge, toCome: readonly Turn[]) => {
  const [, side] = whereIs(applyTurns(SOLVED, invertTurns(formatTurns(toCome.filter(({ face }) => face === 'U')))), edge);
  return CROSS_EDGES.some((other) => other !== edge && whereIs(state, other).includes('U') && whereIs(state, other).includes(side));
};
const COLOURS = Object.fromEntries(FACES.map((face) => [COLOUR[face], face])) as Record<string, Face>;
const edgeNamed = (name: string) => COLOURS[name] as CrossEdge;
const edgesIn = (text: string) => (text.match(/white-\w+/gi) ?? []).map((name) => edgeNamed(name.slice(6)));
const statesAlong = (start: string, turns: readonly Turn[]): string[] => {
  const states = [start];
  for (const turn of turns) states.push(applyTurn(states.at(-1)!, turn));
  return states;
};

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
    expect(longer.length).toBeGreaterThan(0);
    expect(longer.length / plans.length).toBeLessThan(0.1);
    for (const { plan: { best, route, others } } of plans) {
      expect(others.length).toBeLessThanOrEqual(2);
      for (const other of others) if (other.turns.length > best) expect(other.turns[0]).not.toEqual(route.turns[0]);
    }
  });

  it('avoids the side at the back, and says when another side in front is easier', () => {
    const turnsOf = (face: Face) => plans.flatMap(({ plan }) => plan.route.turns).filter((turn) => turn.face === face).length;
    expect(turnsOf('B') * 1.25).toBeLessThan(turnsOf('L'));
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
      const [look, idea] = hints;
      expect([look.text!.startsWith('Look at '), look.to]).toEqual([true, 0]);
      // The second one says how to begin, before any turn. Now and then there's nothing to say, and the turn comes at once.
      expect([idea.text, idea.to]).toEqual(route.opening ? [route.opening.text, 0] : [null, 1]);
      expect(hints[route.opening ? 2 : 1]).toMatchObject({ text: null, from: 0 });
      // After that, a sentence is only shown while the turns it's about are.
      for (const { text, from, to } of hints.slice(2)) if (text) expect(route.ideas).toContainEqual(expect.objectContaining({ text, from, to }));
      hints.slice(1).forEach(({ from, to }, i) => expect([from, to > from || i === 0]).toEqual([hints[i].to, true]));
      expect(hints.at(-1)!.to).toBe(route.turns.length);
    }
  });

  it('has a hint and an idea for every single turn, and never the same twice in a row', () => {
    for (const { state, plan } of plans) {
      for (const route of [plan.route, ...plan.others]) {
        const states = statesAlong(state, route.turns);
        const told = turnHints(state, route);
        expect(told).toHaveLength(route.turns.length);
        if (route.opening) expect(told[0].idea).toBe(route.opening.text);
        told.forEach(({ look, idea, edges }, i) => {
          expect(look).toMatch(/^Look at /);
          if (edges.length < 4) expect(edgesIn(look).sort()).toEqual([...edges].sort());
          else expect(look).toBe('Look at all four white edges.');
          expect(idea).not.toBe(told[i - 1]?.idea);
          if (i || !route.opening) checkSentence(idea, { ...route, turns: route.turns.slice(i), jobs: route.jobs.slice(i), ideas: [], opening: null }, states.slice(i), 0, 1);
        });
      }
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
        const states = statesAlong(state, route.turns);
        checkJobs(route, states);
        for (const idea of route.ideas) {
          said.add(idea.kind);
          checkSentence(idea.text, route, states, idea.from, idea.to);
        }
        if (route.opening) {
          expect(route.opening.from).toBe(0);
          checkSentence(route.opening.text, route, states, 0, route.opening.to);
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
function checkSentence(text: string, { turns, jobs, ideas }: Route, states: string[], from: number, to: number): void {
  expect(text.split(' ').length).toBeLessThanOrEqual(15);
  expect(text).not.toMatch(/\b[URFDLB]['2]?(?=[ .,;:]|$)|left (?!white)|\bright\b|\btop\b|\bbottom\b|clockwise|optimal|solution|slot|orient/);
  const before = states[from];
  const after = states[to];
  const toCome = turns.slice(to);
  const match = (pattern: RegExp) => pattern.exec(text)?.slice(1);
  let m;
  if ((m = match(/^(Then p|P)(ut|ark) white-(\w+) on the (\w+) side( first| for now)?(?:, so turning (\w+) (gets it ready|unflips it))?\.$/))) {
    const [then, verb, name, side, , carrying, helps] = m;
    const edge = edgeNamed(name);
    expect(whereIs(after, edge)).toContain(COLOURS[side]);
    expect(whereIs(before, edge)).not.toContain(COLOURS[side]);
    // On its own side it isn't solved, only parked.
    expect(verb).toBe(name === side ? 'ark' : 'ut');
    expect(ideas.some((idea) => idea.kind === 'park' && idea.from < from)).toBe(then === 'Then p');
    // The next edge to go in there takes it along, and it's said why that helps: here, or when it happens.
    const carrier = turns.findIndex(({ face }, i) => i >= to && face === COLOURS[side]);
    const [was, is] = [whereIs(states[carrier], edge), whereIs(states[carrier + 1], edge)];
    expect(was).not.toEqual(is);
    expect(was).toEqual(whereIs(after, edge));
    expect(jobs[carrier].places).not.toBeNull();
    if (carrying) {
      expect(carrying).toBe(side);
      if (helps === 'gets it ready') expect(isReady(states[carrier + 1], edge, turns.slice(carrier + 1))).toBe(true);
      else expect([isFlipped(states[carrier], edge), isFlipped(states[carrier + 1], edge)]).toEqual([true, false]);
    } else {
      const reason = ideas.find((idea) => idea.from <= carrier && carrier < idea.to)!;
      expect(reason.kind === 'chain' || edgesIn(reason.text).includes(edge)).toBe(true);
      expect(['chain', 'double', 'swap']).toContain(reason.kind);
    }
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
  } else if ((m = match(/^Turning (\w+) drops white-(\w+) in(?:(, off-center for now)| (beside|opposite) white-(\w+))?\.$/))) {
    const [side, placed, isFirst, where, near] = m;
    expect(turns[from].face).toBe(COLOURS[side]);
    expect([isIn(before, edgeNamed(placed), turns.slice(from)), isIn(after, edgeNamed(placed), toCome)]).toEqual([false, true]);
    expect(isHome(after, edgeNamed(placed))).toBe(!isFirst && !where);
    if (where) expect(['FR', 'FL', 'BL', 'BR'].includes([placed, near].map((edge) => whereIs(after, edgeNamed(edge))[1]).sort().join(''))).toBe(where === 'beside');
  } else if ((m = match(/^Turning (\w+) takes white-(\w+) along\. It goes in later\.$/))) {
    expect(turns[from].face).toBe(COLOURS[m[0]]);
    expect(whereIs(before, edgeNamed(m[1]))).not.toEqual(whereIs(after, edgeNamed(m[1])));
    expect(isIn(after, edgeNamed(m[1]), toCome)).toBe(false);
  } else if ((m = match(/^White-(\w+) is in white-(\w+)’s place: turning (\w+) drops white-(\w+) in and leaves white-(\w+) ready\.$/))) {
    expect([m[3], m[4]]).toEqual([m[1], m[0]]);
    expect(whereIs(before, edgeNamed(m[0])).sort()).toEqual(['U', edgeNamed(m[1])].sort());
    expect(turns[from].face).toBe(COLOURS[m[2]]);
    expect(isHome(before, edgeNamed(m[1]))).toBe(false);
    expect(isHome(after, edgeNamed(m[1]))).toBe(true);
    expect(isReady(after, edgeNamed(m[0]), toCome)).toBe(true);
  } else if ((m = match(/^One (\w+) turn (lines up|gets) (.*?)(?: ready to drop in)?\.$/))) {
    expect(turns[from].face).toBe(COLOURS[m[0]]);
    for (const edge of edgesIn(m[2])) {
      expect([isReady(before, edge, turns.slice(from)), isReady(after, edge, toCome)]).toEqual([false, true]);
      if (m[1] === 'lines up') expect(gapIsTaken(after, edge, toCome)).toBe(false);
    }
  } else if ((m = match(/^Turn (\w+) so white-(\w+) meets its gap/))) {
    expect(turns[from].face).toBe(COLOURS[m[0]]);
    expect([isReady(before, edgeNamed(m[1]), turns.slice(from)), isReady(after, edgeNamed(m[1]), toCome)]).toEqual([false, true]);
    expect(gapIsTaken(after, edgeNamed(m[1]), toCome)).toBe(false);
  } else if ((m = match(/^White-(\w+) is flipped/))) {
    expect([isFlipped(before, edgeNamed(m[0])), isFlipped(after, edgeNamed(m[0]))]).toEqual([true, false]);
  } else if ((m = match(/^(?:Place the others around white-(\w+)|White-(\w+) can go in off-center)([;:] one white turn at the end fixes all four)?/))) {
    // Which of the two it is, is whether it was in already.
    expect(isIn(before, edgeNamed(m[0] ?? m[1]), turns.slice(from))).toBe(!!m[0]);
    m = [m[0] ?? m[1], m[2]];
    expect(isIn(after, edgeNamed(m[0]), toCome)).toBe(true);
    expect(isHome(after, edgeNamed(m[0]))).toBe(false);
    if (m[1]) expect(toCome.findIndex(({ face }) => face === 'U')).toBe(toCome.length - 1);
  } else if ((m = match(/^Start with white-(\w+)\. (It goes straight in)?/))) {
    expect([from, isIn(after, edgeNamed(m[0]), toCome)]).toEqual([0, true]);
    expect(isHome(after, edgeNamed(m[0]))).toBe(m[1] !== undefined);
  } else if ((m = match(/^White-(\w+) steps out,? to (get|unflip) white-(\w+)(?: ready)?(, then goes back| on its way back)\.$/))) {
    const [edge, helped] = [edgeNamed(m[0]), edgeNamed(m[2])];
    expect(isIn(before, edge, turns.slice(from))).toBe(true);
    expect(isIn(after, edge, toCome)).toBe(false);
    const helps = m[3] === ', then goes back' ? from : jobs.findIndex(({ places }) => places === edge);
    const ready = (at: number) => isReady(states[at], helped, turns.slice(at));
    if (m[1] === 'get') expect([ready(helps), ready(helps + 1)]).toEqual([false, true]);
    else expect([isFlipped(states[helps], helped), isFlipped(states[helps + 1], helped)]).toEqual([true, false]);
  } else if ((m = match(/^Match (.*) to (?:its|their) centers? first/))) {
    expect(jobs.slice(0, from).every(({ places }) => places === null)).toBe(true);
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

it('says what the turns in between put in', () => {
  const random = seeded(5);
  for (let i = 0; i < 60; i++) {
    const start = scrambled(random);
    if (crossDone(start)) continue;
    const { route } = planCross(start);
    const states = statesAlong(start, route.turns);
    for (const { text, from, to } of crossHints(route)) {
      if (text !== null || from === to) continue;
      const said = restText(route, from, to);
      const placed = CROSS_EDGES.filter((edge) => !isIn(states[from], edge, route.turns.slice(from)) && isIn(states[to], edge, route.turns.slice(to)));
      expect(edgesIn(said).sort(), said).toEqual(placed.sort());
      expect(said.includes('lines all four up')).toBe(to === route.turns.length && route.turns[to - 1].face === 'U');
      expect(said.startsWith('Then')).toBe(!!said && from > 0);
      expect(said.split(' ').length).toBeLessThanOrEqual(20);
    }
  }
});

/** Follows the coach, but does something else now and then. */
function clumsy(start: string, random: () => number): Turn[] {
  const turns: Turn[] = [];
  for (let state = start; !crossDone(state) && turns.length < 14; state = applyTurn(state, turns.at(-1)!)) {
    const good = planCross(state).route.turns[0];
    const others = ALL_TURNS.filter(({ face }) => face !== turns.at(-1)?.face);
    turns.push(random() < 0.35 ? others[Math.floor(random() * others.length)] : good);
  }
  return turns;
}

/** Whether the cross can be finished in this many turns without a side turn that moves this edge. */
function canKeep(state: string, edge: CrossEdge, turns: number): boolean {
  return crossDone(state) || (crossTurnsLeft(state) <= turns && ALL_TURNS.some((turn) => {
    const next = applyTurn(state, turn);
    const stays = turn.face === 'U' || whereIs(next, edge).join() === whereIs(state, edge).join();
    return stays && canKeep(next, edge, turns - 1);
  }));
}

/** Reads back why a turn was wasted, and checks it on the cube just before that turn. */
function checkReason(text: string, done: Turn, before: string): void {
  expect(text.split(' ').length).toBeLessThanOrEqual(15);
  const after = applyTurn(before, done);
  const { route } = planCross(before);
  const states = statesAlong(before, route.turns);
  const [first] = route.turns;
  const toCome = route.turns.slice(1);
  const moved = (edge: CrossEdge) => whereIs(before, edge).join() !== whereIs(after, edge).join();
  const wouldBeReady = (edge: CrossEdge) => [isReady(before, edge, route.turns), isReady(states[1], edge, toCome)];
  const match = (pattern: RegExp) => pattern.exec(text)?.slice(1);
  let m;
  if ((m = match(/^Turning (\w+) here moved no cross edge\.$/))) {
    expect([done.face, CROSS_EDGES.some(moved)]).toEqual([COLOURS[m[0]], false]);
  } else if ((m = match(/^White-(\w+) went in too early: the best way on takes it out again\.$/))) {
    const edge = edgeNamed(m[0]);
    expect([moved(edge), whereIs(after, edge)[0], canKeep(after, edge, crossTurnsLeft(after))]).toEqual([true, 'U', false]);
  } else if ((m = match(/^White-(\w+) was already in and could have stayed\.$/))) {
    const edge = edgeNamed(m[0]);
    expect([moved(edge), whereIs(before, edge)[0], canKeep(before, edge, route.turns.length)]).toEqual([true, 'U', true]);
  } else if ((m = match(/^Turning (\w+) left white-(\w+) flipped, so it couldn’t go straight in\.$/))) {
    expect([done.face, isFlipped(before, edgeNamed(m[1])), isFlipped(after, edgeNamed(m[1]))]).toEqual([COLOURS[m[0]], false, true]);
  } else if ((m = match(/^White-(\w+) could go in (beside|opposite) white-(\w+) before you match the centers\.$/))) {
    const [edge, by] = [edgeNamed(m[0]), edgeNamed(m[2])];
    // One side turn puts the two in so that white alone could then bring both home.
    const bothFit = (state: string) => ['', 'U', 'U2', "U'"].some((white) =>
      [edge, by].every((one) => isHome(applyTurns(state, white), one)));
    const sides = ALL_TURNS.filter(({ face }) => !'UD'.includes(face));
    expect([bothFit(before), sides.some((turn) => bothFit(applyTurn(before, turn)))]).toEqual([false, true]);
    // The white turn brought that one home, but left this one further away.
    expect([done.face, isHome(after, by), sides.some((turn) => isHome(applyTurn(after, turn), edge))]).toEqual(['U', true, false]);
    expect(m[1] === 'opposite').toBe(['RL', 'LR', 'FB', 'BF'].includes(edge + by));
  } else if ((m = match(/^(Turning (\w+) (?:here|the other way)|A (?:half|quarter) turn of (\w+)) would (.*)\.$/))) {
    const [how, turned, of, what] = m;
    expect(COLOURS[turned ?? of]).toBe(first.face);
    expect(how.includes('here')).toBe(first.face !== done.face);
    if (how.startsWith('A half')) expect(first.quarters).toBe(2);
    if (how.startsWith('A quarter')) expect(done.quarters).toBe(2);
    if (how.endsWith('way')) expect(first.quarters + done.quarters).toBe(4);
    if ((m = /^drop white-(\w+) in(| off-center| beside white-\w+| opposite white-\w+) and (get|unflip) white-(\w+)/.exec(what)?.slice(1))) {
      const [placed, helped] = [edgeNamed(m[0]), edgeNamed(m[3])];
      expect([isIn(before, placed, route.turns), isIn(states[1], placed, toCome)]).toEqual([false, true]);
      expect(isHome(states[1], placed)).toBe(m[1] === '');
      for (const near of edgesIn(m[1])) expect(isIn(states[1], near, toCome)).toBe(true);
      if (m[2] === 'get') expect(wouldBeReady(helped)).toEqual([false, true]);
      else expect([isFlipped(before, helped), isFlipped(states[1], helped)]).toEqual([true, false]);
    } else if (/^get .* ready$/.test(what)) {
      for (const edge of edgesIn(what)) expect(wouldBeReady(edge)).toEqual([false, true]);
    } else {
      expect(what).toMatch(/^match .* to (its|their) centres?$/);
      for (const edge of edgesIn(what)) expect([isHome(before, edge), isHome(states[1], edge)]).toEqual([false, true]);
    }
  } else if ((m = match(/^White-(\w+) could go (straight in here|in here, off-center for now|in (?:beside|opposite) white-\w+ here)\.$/))) {
    const edge = edgeNamed(m[0]);
    expect([isIn(before, edge, route.turns), isIn(states[1], edge, toCome)]).toEqual([false, true]);
    expect(isHome(states[1], edge)).toBe(m[1].startsWith('straight'));
    for (const near of edgesIn(m[1])) expect(isIn(states[1], near, toCome)).toBe(true);
  } else if ((m = match(/^White-(\w+) could step out to (get|unflip) white-(\w+)(?: ready)?, then go back\.$/))) {
    expect([isIn(before, edgeNamed(m[0]), route.turns), isIn(states[1], edgeNamed(m[0]), toCome)]).toEqual([true, false]);
    if (m[1] === 'get') expect(wouldBeReady(edgeNamed(m[2]))).toEqual([false, true]);
    else expect([isFlipped(before, edgeNamed(m[2])), isFlipped(states[1], edgeNamed(m[2]))]).toEqual([true, false]);
  } else if (text !== 'There’s a shorter way from here.') {
    // Advice about the better way's first turn. Nothing else that's said about a route fits here.
    expect(text).toMatch(/^(Put|Park) .*, so turning|^White-\w+ is flipped|^Place the others around|^White-\w+ can go in off-center[:]|^All four already fit/);
    checkSentence(text, route, states, 0, 1);
  }
}

describe('what a review says', () => {
  const random = seeded(31);
  const reviews = Array.from({ length: 120 }, () => {
    const start = scrambled(random);
    const turns = clumsy(start, random);
    return { start, turns, review: reviewCross(start, turns) };
  }).filter(({ review }) => review.verdict === 'longer'
    // The cube is never seen between two turns of opposite sides that overlap. See `cross-review.test.ts` for those.
    && review.turns.every(({ from }, i) => i === 0 || from >= review.turns[i - 1].to));

  it('is true just before the turn it’s about', () => {
    const said: string[] = [];
    let vague = 0;
    for (const { start, review } of reviews) {
      const states = statesAlong(start, review.turns.map(({ turn }) => turn));
      review.turns.forEach(({ turn, why }, i) => {
        if (!why) return;
        checkReason(why.text, turn, states[i]);
        expect([...why.edges].sort()).toEqual(expect.arrayContaining([...new Set(edgesIn(why.text))].sort()));
        said.push(why.kind);
        if (why.text === 'There’s a shorter way from here.') vague++;
      });
    }
    expect(new Set(said)).toEqual(new Set([...said, 'centres', 'flipped', 'lifted', 'missed']));
    expect(vague / said.length).toBeLessThan(0.05);
  });

  it('doesn’t tell people to place edges around each other when that’s what they did', () => {
    const cube = 'UFBFULUUDLBDRRBFFUFBFLFBBDRDLUDDRDFBBLLRLURRRLURDBULDF';
    const attempts = [reviewCross(cube, "L B' U R' L' F L U")];
    // Someone who never turns white puts every edge at its center. If the colours were one side further round,
    // the same turns would put every edge in its place around the others, with one white turn left at the end.
    const next: Record<string, string> = { R: 'F', F: 'L', L: 'B', B: 'R' };
    const random = seeded(8);
    const sides = ALL_TURNS.filter(({ face }) => face !== 'U');
    for (let i = 0; i < 40; i++) {
      const start = scrambled(random);
      const slips = [0, 1].map(() => sides[Math.floor(random() * sides.length)]);
      const route = crossRoutes(slips.reduce(applyTurn, start), 20).find(({ turns }) => turns.every(({ face }) => face !== 'U'));
      if (!route) continue;
      const shifted = [...start].map((letter, at) => (at % 9 === 4 ? letter : next[letter] ?? letter)).join('');
      const turns = [...slips, ...route.turns];
      const white = ALL_TURNS.find((turn) => turn.face === 'U' && crossDone(applyTurn(turns.reduce(applyTurn, shifted), turn)))!;
      attempts.push(reviewCross(shifted, [...turns, white]));
    }
    const lessons = attempts.flatMap(({ takeaway }) => takeaway?.text ?? []);
    expect(lessons.length).toBeGreaterThan(5);
    for (const text of lessons) expect(text).not.toMatch(/^Place the others/);
  });
});

describe('worked examples', () => {
  const said = (scramble: string) => {
    const { best, route } = planCross(applyTurns(SOLVED, scramble));
    const ideas = route.ideas.map(({ from, to, text }) => `${formatTurns(route.turns.slice(from, to))}: ${text}`);
    return { best, text: route.text, ideas };
  };

  it.each([
    ["B' R D'", 3, "D R' B", ['D: Put white-blue on the red side first.', "R': Turning red drops white-red in and gets white-blue ready."]],
    ["B' R'", 2, 'R B', ['R: White-blue is in white-red’s place: turning red drops white-red in and leaves white-blue ready.']],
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
      { text: 'Turning red drops white-red in and gets white-blue ready.', edges: ['R', 'B'], from: 1, to: 2 },
      { text: null, edges: ['B'], from: 2, to: 3 },
    ]);
    // White underneath and green in front, the red side is on the left.
    expect(route.held).toBe("U L' B");
    expect(parseTurns(route.held)).toHaveLength(3);
  });
});
