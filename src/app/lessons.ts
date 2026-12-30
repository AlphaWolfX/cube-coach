import { type CrossEdge, crossHints, planCross, reviewCross } from '../cross';
import { type AlgStep, type Hold, heldText, readAlg } from '../cube/hold';
import { formatTurns } from '../cube/state';
import { type Slot, type Way, caseOf as pairCaseOf, chooseNext, crossDone, pairName, reviewPair, upright, waysToSolve } from '../f2l';
import { type Alg, PLL, caseOf, lookCase, nameOf, recognise, reviewLastLayer, tidy, twoLook } from '../lastlayer';
import { type Review, type StepReview, pairSlot } from '../review';
import type { ItemId } from '../training';
import type { Highlight } from '../view3d';
import { itemOf } from './coaches';
import { plural } from './words';

/** A few turns that belong together. */
export interface Idea {
  /** One sentence. Empty if the cube says it all. */
  text: string;
  /** As written for whoever holds the cube that way. None if it's only something to see. */
  turns: readonly AlgStep[];
  /** What the sentence is about. */
  pieces: readonly string[];
  /** The others can be seen faintly, because they matter here too. */
  faint?: boolean;
}

/** A better way through one step, from the cube as it was. */
export interface Better {
  /** What it takes, and what it took. */
  headline: readonly [now: string, before: string];
  state: string;
  hold: Hold;
  ideas: readonly Idea[];
  /** Everything else is black. */
  lit: Highlight;
  /** What to do on the real cube to have it in the hands, one thing after the other, from a cube like this. */
  practice: { items: readonly ItemId[]; state: string; slot?: Slot };
}

/** What a teacher would say about one step of a solve. */
export interface Lesson {
  /** What happened. */
  text: string;
  better: Better | null;
}

const CENTRES = ['U', 'F', 'R', 'B', 'L'];
const CROSS = [...CENTRES, 'UF', 'UR', 'UB', 'UL'];
const LAST_LAYER = ['D', 'F', 'R', 'B', 'L', 'DF', 'DR', 'DB', 'DL', 'DFR', 'DRB', 'DBL', 'DLF'];
/** Stops shorter than this in one step aren't worth a word. */
const LONG_STOP_MS = 1_000;
const LONG_LOOK_MS = 2_000;
const LOOKS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];
/** More turns than the way that's taught, before it's worth showing. */
const EXTRA_TURNS = 3;
/** Nobody has eyes for anything else before these. */
const LAST_CROSS_TURNS = 4;

const seconds = (ms: number) => `${(ms / 1_000).toFixed(1)} s`;
const used = (turns: number) => `You used ${turns}.`;
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const stops = ({ pauses }: StepReview) => pauses.reduce((sum, { length }) => sum + length, 0);
/** Turning the whole cube doesn't count. */
const countOf = (ideas: readonly Idea[]) => ideas.reduce((sum, { turns }) => sum + turns.filter((turn) => turn.turns.length).length, 0);
const inHands = (hold: Hold, turns: string) => readAlg(heldText(hold, turns), hold);

/** One lesson for each step. `knows` are the last layer cases they do in one look, or are learning to. */
export const lessonsOf = (review: Review, knows: readonly ItemId[]): Lesson[] => review.steps.map((step, i) => {
  if (!step.done) {
    const better = step.kind === 'cross' ? crossWay(step) : step.kind === 'pair' ? nextPair(step) : lastLayerWay(step, true);
    return { text: `You stopped here after ${seconds(step.end - step.start)}.`, better };
  }
  if (step.from === step.to) return { text: 'This was already done.', better: null };
  if (step.kind === 'cross') return cross(review, step);
  return step.kind === 'pair' ? pair(review, i) : lastLayer(review, step, knows);
});

const turnsIn = ({ turns }: Review, { from, to }: StepReview) => turns.slice(from, to);

function cross(review: Review, step: StepReview): Lesson {
  const { used: count, best, verdict } = reviewCross(step.state, turnsIn(review, step), step.hold);
  if (verdict === 'longer') {
    const better = crossWay(step, count);
    const enough = countOf(better.ideas);
    return { text: `${plural(count, 'turn')}; ${enough} ${enough === 1 ? 'was' : 'were'} enough.`, better };
  }
  const stopped = stops(step);
  return {
    text: stopped > LONG_STOP_MS ? `You stopped for ${seconds(stopped)}: plan all four edges before your first turn.`
      : count === best ? `${plural(count, 'turn')}. It can’t be done in fewer.` : `${plural(count, 'turn')}. The shortest takes ${best}.`,
    better: null,
  };
}

function crossWay({ state, hold }: StepReview, count?: number): Better {
  const { best, route } = planCross(state, hold);
  const piecesOf = (edges: readonly CrossEdge[]) => edges.map((edge) => `U${edge}`);
  let opening = '';
  // The first hint only says where to look, for someone who wants to find it alone.
  const ideas = crossHints(route).slice(1).flatMap(({ text, edges, from, to }): Idea[] => {
    if (from === to) { opening = text ?? ''; return []; }
    const said = text ?? opening;
    opening = '';
    return [{ text: said, pieces: piecesOf(edges), turns: inHands(hold, formatTurns(route.turns.slice(from, to))) }];
  });
  return {
    headline: [`${plural(route.turns.length, 'turn')}.`, count === undefined ? '' : used(count)],
    state, hold, ideas, lit: { pieces: CROSS }, practice: { items: [`cross:${best}`], state },
  };
}

const pairPieces = (slot: Slot) => [`U${slot}`, slot];
const wayIdeas = ({ slot, rotation, hold, steps }: Way, held: Hold): Idea[] => [
  ...(rotation ? [{ text: rotation.say, turns: readAlg(rotation.text, held), pieces: pairPieces(slot) }] : []),
  ...steps.map(({ say, turns }) => ({ text: say, turns: inHands(hold, turns), pieces: pairPieces(slot) })),
];
const aPair = (state: string, hold: Hold, slot: Slot): Pick<Better, 'state' | 'hold' | 'lit' | 'practice'> =>
  ({ state, hold, lit: { pieces: [...slot, ...pairPieces(slot)] }, practice: { items: [itemOf('f2l', pairCaseOf(state, slot)!)], state, slot } });

function pair(review: Review, index: number): Lesson {
  const step = review.steps[index];
  const { state, from, to, start } = step;
  const hold = upright(step.hold);
  const holds = review.moves.filter((move) => move.from >= from && move.to <= to)
    .flatMap((move) => (move.rotation ? [{ at: move.rotation.at, hold: move.before }] : []));
  const found = reviewPair({
    start: state, turns: formatTurns(turnsIn(review, step)), times: review.times.slice(from, to), from: start, hold,
    ...(review.holds.tilt && { holds }),
  });
  if (!found) return { text: `${plural(step.turns, 'turn')}.`, better: null };
  const { turns, costs: [cost], say, slot } = found;
  if (!cost) return { text: `${plural(turns, 'turn')}, hardly a stop.`, better: null };
  const [best] = waysToSolve(state, slot, hold);
  const way = found.better ?? (best.count < turns ? best : null);
  const better = cost.kind === 'search' ? seenSooner(review, index) : null;
  return {
    text: say,
    better: better ?? (way && { headline: [`${plural(way.count, 'turn')}.`, used(turns)], ideas: wayIdeas(way, hold), ...aPair(state, hold, slot) }),
  };
}

/** The end of the step before it once more, with this pair's pieces in colour: by then it can be seen where they end up. */
function seenSooner({ steps, turns, states }: Review, index: number): Better | null {
  const step = steps[index];
  const before = steps.findLast(({ to, from }, i) => i < index && to === step.from && to > from);
  if (!before) return null;
  const slot = pairSlot(step.slot!);
  const hold = upright(before.hold);
  const isCross = before.kind === 'cross';
  const from = isCross ? Math.max(before.from, before.to - LAST_CROSS_TURNS) : before.from;
  const pieces = pairPieces(slot);
  const text = `Watch the ${pairName(slot)} pair while the ${isCross ? 'cross is finished' : 'last one goes in'}.`;
  return {
    headline: ['See it sooner.', ''], ...aPair(step.state, hold, slot), state: states[from],
    ideas: [
      { text, turns: inHands(hold, formatTurns(tidy(turns.slice(from, before.to)))), pieces, faint: true },
      ...wayIdeas(waysToSolve(step.state, slot, hold)[0], hold),
    ],
  };
}

/** The pair to do from where a solve was given up. */
function nextPair({ state, hold: held }: StepReview): Better | null {
  const hold = upright(held);
  const choice = crossDone(state) ? chooseNext(state, hold) : null;
  return choice && { headline: [`${plural(choice.way.count, 'turn')}.`, ''], ideas: wayIdeas(choice.way, hold), ...aPair(state, hold, choice.slot) };
}

function lastLayer(review: Review, step: StepReview, knows: readonly ItemId[]): Lesson {
  const kind = step.kind as 'oll' | 'pll';
  const look = reviewLastLayer({
    start: step.state, turns: turnsIn(review, step), times: review.times.slice(step.from, step.to), since: step.start,
  })?.[kind];
  if (!look) return { text: 'Only the top was left to turn.', better: null };
  const { name, look: see } = caseOf(look.case);
  const [miss] = step.misses;
  const inOne = look.looks.length === 1 && !miss;
  const extra = look.turns - look.best.turns;
  const looks = `${LOOKS[look.looks.length] ?? 'Many'} looks`;
  const text = miss ? `One algorithm didn’t help, and cost ${seconds(miss.end - miss.start)}.`
    : !inOne && kind === 'pll' ? `${looks}. In one, this is the ${name} perm.`
      : !inOne ? `${looks}: ${look.looks.map(({ id }) => (id ? nameOf(id) : 'your own way')).join(', then ')}.`
        : extra > EXTRA_TURNS ? `${plural(look.turns, 'turn')}; ${look.best.turns} are enough.`
          : step.thinking > LONG_LOOK_MS ? `You looked for ${seconds(step.thinking)}. ${see}`
            : `One look, ${plural(look.turns, 'turn')}.`;
  if (inOne && extra <= EXTRA_TURNS) return { text, better: null };

  // PLL in one look comes first, and until that's known, OLL in two is the right way.
  const whole = kind === 'pll' || knows.includes(itemOf(kind, look.case)) || PLL.every(({ id }) => knows.includes(itemOf('pll', id)));
  const way = lastLayerWay(step, whole);
  const isBetter = way && (whole || miss || look.turns > countOf(way.ideas) + EXTRA_TURNS);
  return { text, better: isBetter ? { ...way, headline: [way.headline[0], used(look.turns)] } : null };
}

/** In one look, or in two. Null if there's nothing left but to turn the top. */
function lastLayerWay({ state, hold }: StepReview, whole: boolean): Better | null {
  const reading = recognise(state, hold);
  if (!('case' in reading)) return null;
  const step = reading.step;
  const lit: Highlight = step === 'oll' ? { colour: 'D' } : { pieces: LAST_LAYER };
  const looks = whole ? [{ ...reading.ways[0], id: reading.case.id, see: reading.case.look }]
    : twoLook(state, hold).map((look) => ({ ...look, after: 0, see: look.hint.see }));
  let now = reading.hold;
  const ideas = looks.flatMap(({ alg, before, after, see }) => {
    const own = algIdeas(alg, before, after, see, now);
    now = own.findLast(({ turns }) => turns.length)?.turns.at(-1)?.hold ?? now;
    return own;
  });
  return {
    headline: [`${plural(countOf(ideas), 'turn')}.`, ''],
    state, hold: reading.hold, ideas, lit, practice: { items: looks.map(({ id }) => itemOf(step, lookCase(id))), state },
  };
}

const TOPS = ['', 'U', 'U2', "U'"];
const FEW = 3;

/** What to see, and then the algorithm in pieces that are long enough to be learned as one. */
function algIdeas({ chunks }: Alg, before: number, after: number, see: string, hold: Hold): Idea[] {
  const parts: { names: string[]; alg: string[]; known: boolean }[] = [];
  const lengthOf = (alg: readonly string[]) => alg.join(' ').split(' ').length;
  for (const { text, name } of chunks) {
    const last = parts.at(-1);
    const part = last && (lengthOf(last.alg) < FEW || lengthOf([text]) < FEW) ? last : { names: [], alg: [], known: false };
    if (part !== last) parts.push(part);
    part.alg.push(text);
    part.names.push(name ?? text);
    part.known ||= name !== null;
  }
  if (after) parts.at(-1)!.alg.push(TOPS[after]);
  let now = hold;
  const idea = (text: string, alg: string): Idea => {
    const turns = readAlg(alg, now);
    now = turns.at(-1)?.hold ?? now;
    return { text, turns, pieces: [] };
  };
  return [
    idea(see, TOPS[before]),
    ...parts.map(({ names, alg, known }) => idea(known ? `${capital(names.join(', ')).replaceAll("'", '′')}.` : '', alg.join(' '))),
  ];
}
