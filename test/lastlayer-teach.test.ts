import { describe, expect, it } from 'vitest';
import { type Hold, OPPOSITE, SOLVING_HOLD, algTurns, readAlg } from '../src/cube/hold';
import { type Face, SOLVED, applyTurn, applyTurns, toPieces } from '../src/cube/state';
import {
  CASES, type CaseId, OLL, PLL, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf, couldBe, does, f2lSolved, follow, hint, learningOrder,
  matchAlg, mentions, misturned, nameOf, nextToLearn, oriented, readyState, recipe, recognise, related, secondsSaved, swaps,
  tidy, twoLook, twoSides,
} from '../src/lastlayer';

/** The top layer by place, for yellow up and green in front, typed by hand so it doesn't depend on the code's geometry. */
const TOP = [35, 34, 33, 32, 31, 30, 29, 28, 27];
const SIDES = { F: [26, 25, 24], R: [44, 43, 42], B: [53, 52, 51], L: [17, 16, 15] };
type Side = keyof typeof SIDES;
const ALL: Side[] = ['F', 'R', 'B', 'L'];
const FRONTS: Hold[] = (['F', 'L', 'B', 'R'] as const).map((front) => ({ up: 'D', front }));
const QUARTERS = [0, 1, 2, 3] as const;
const turnTop = (state: string, quarters: number) => applyTurns(state, 'D '.repeat(quarters));
const start = (id: CaseId) => readyState(caseOf(id));
const side = (state: string, name: Side) => SIDES[name].map((i) => state[i]);

/*
 * What to look for. Every phrase in a `look` line is read here and checked against the stickers, and together
 * they have to leave exactly one case, held one way.
 */
const PLACE: Record<string, Side> = { 'in front': 'F', 'on the right': 'R', 'at the back': 'B', 'on the left': 'L' };
const CORNER: Record<string, number> = { 'back-left': 0, 'back-right': 2, 'front-left': 6, 'front-right': 8 };
const sideIn = (text: string) => PLACE[Object.keys(PLACE).find((place) => text.endsWith(place))!];
const NUMBER: Record<string, number> = { no: 0, one: 1, two: 2 };

const SHAPES: Record<string, string> = {
  'Small lightning': '.Y./YY./Y..', Fish: 'YY./YY./..Y', 'Small fish': '.Y./YY./..Y', P: 'YYY/YY./...',
  T: 'Y../YYY/Y..', C: 'Y.Y/YYY/...', W: '.YY/YY./Y..', 'Big lightning': '..Y/YYY/Y..', 'Small L': '.Y./YY./...',
  Square: 'YY./YY./...',
};
const turnPicture = (p: string) => [6, 3, 0, 7, 4, 1, 8, 5, 2].map((i) => p[i]).join('');
const mirrorPicture = (p: string) => [2, 1, 0, 5, 4, 3, 8, 7, 6].map((i) => p[i]).join('');
const looksLike = (top: string, shape: string) => {
  let p = shape.replaceAll('/', '');
  for (let i = 0; i < 4; i++, p = turnPicture(p)) if (p === top || mirrorPicture(p) === top) return true;
  return false;
};

function ollPhrase(phrase: string, state: string): boolean {
  const top = TOP.map((i) => (state[i] === 'D' ? 'Y' : '.')).join('');
  const yellow = (name: Side) => side(state, name).map((c) => (c === 'D' ? 'Y' : '.')).join('');
  const total = (name: Side) => [...yellow(name)].filter((c) => c === 'Y').length;
  const corners = [0, 2, 6, 8].filter((i) => top[i] === 'Y');
  const edges = [1, 3, 5, 7].filter((i) => top[i] === 'Y');
  const count = (kind: string) => ALL.filter((name) => yellow(name) === kind).length;
  const at = (name: Side) => ({ F: [6, 8], R: [2, 8], B: [0, 2], L: [0, 6] })[name];
  if (phrase === 'no yellow corners') return corners.length === 0;
  if (phrase.startsWith('Square ')) return looksLike(top, SHAPES.Square) && ollPhrase(phrase.toLowerCase(), state);
  if (SHAPES[phrase]) return looksLike(top, SHAPES[phrase]);
  if (phrase === 'Dot') return edges.length === 0;
  if (phrase === 'Cross') return edges.length === 4;
  if (phrase === 'L') return edges.length === 2 && !['3,5', '1,7'].includes(edges.join());
  if (phrase === 'Line left to right') return top === '...YYY...';
  if (phrase === 'Line front to back') return top === '.Y..Y..Y.';
  if (phrase === 'no bar') return count('YYY') === 0;
  if (phrase === 'one bar') return count('YYY') === 1;
  if (phrase === 'no headlights') return count('Y.Y') === 0;
  if (phrase === 'one yellow corner') return corners.length === 1;
  if (phrase === 'four yellow corners') return corners.length === 4;
  if (phrase === 'yellow on every side') return ALL.every((name) => total(name) > 0);
  if (phrase === 'bars on the left and right') return yellow('L') === 'YYY' && yellow('R') === 'YYY';
  if (phrase === 'headlights on the left and right' || phrase === 'headlights at both ends') return yellow('L') === 'Y.Y' && yellow('R') === 'Y.Y';
  if (phrase === 'headlights on the left only') return yellow('L') === 'Y.Y' && count('Y.Y') === 1;
  if (phrase === 'stem on the left') return top[3] === 'Y' && corners.join() === '2,8';
  if (phrase === 'open at the front') return top[7] === '.' && corners.join() === '6,8';
  let match: RegExpExecArray | null;
  if ((match = /^Line left to right plus the (.+) corner$/.exec(phrase))) {
    return [...top].every((c, i) => (c === 'Y') === [3, 4, 5, CORNER[match![1]]].includes(i));
  }
  if ((match = /^(front|back|right) edge to (.+) corner$/.exec(phrase))) {
    return edges.includes({ front: 7, back: 1, right: 5 }[match[1]]!) && corners.join() === `${CORNER[match[2]]}`;
  }
  if ((match = /^(?:yellow corner |square )?((?:front|back)-(?:left|right))$/.exec(phrase))) {
    const corner = CORNER[match[1]];
    if (!phrase.startsWith('square')) return top[corner] === 'Y';
    const row = corner < 3 ? 0 : 3;
    const col = corner % 3 ? 1 : 0;
    return [0, 1, 3, 4].every((i) => top[row * 1 + col + i] === 'Y');
  }
  if ((match = /^the (front-(?:left|right)) (?:one|corner) faces (you|left)$/i.exec(phrase))) {
    const left = match[1] === 'front-left';
    return match[2] === 'you' ? yellow('F')[left ? 0 : 2] === 'Y' : left && yellow('L')[2] === 'Y';
  }
  if ((match = /^(?:yellow corners )?((?:front|back)-(?:left|right)) (?:and|to) ((?:front|back)-(?:left|right))$/.exec(phrase))) {
    return corners.join() === [CORNER[match[1]], CORNER[match[2]]].sort((a, b) => a - b).join();
  }
  if ((match = /^all yellow but the (\w+) and (\w+) edges$/i.exec(phrase))) {
    const off = [match[1], match[2]].map((name) => ({ back: 1, left: 3, right: 5, front: 7 })[name]);
    return [...top].every((c, i) => (c === 'Y') !== off.includes(i));
  }
  if ((match = /^(front|back) and (left|right)$/.exec(phrase))) {
    return edges.join() === [{ front: 7, back: 1 }[match[1]]!, { left: 3, right: 5 }[match[2]]!].sort((a, b) => a - b).join();
  }
  // "In front" alone would also mean the front row of the top, so counting stickers has to say which side.
  if ((match = /^(no|one|two) yellows? on the (front|right|back|left) side$/.exec(phrase))) {
    return total(match[2][0].toUpperCase() as Side) === NUMBER[match[1]];
  }
  if (phrase === 'two yellows each on the front and right sides') return total('F') === 2 && total('R') === 2;
  if (phrase.startsWith('two yellow corners ')) return corners.length === 2 && at(sideIn(phrase)).every((i) => top[i] === 'Y');
  if (phrase.startsWith('bar ') || phrase in PLACE) return yellow(sideIn(phrase)) === 'YYY';
  if (phrase.startsWith('headlights ')) return yellow(sideIn(phrase)) === 'Y.Y';
  throw new Error(`Can't check “${phrase}”`);
}

function pllPhrase(phrase: string, state: string): boolean {
  const kind = (name: Side) => {
    const [a, b, c] = side(state, name);
    return a === c ? (a === b ? 'bar' : 'headlights') : a === b ? 'left block' : b === c ? 'right block' : 'nothing';
  };
  const kinds = ALL.map(kind);
  const blocks = kinds.filter((k) => k.includes('block')).length;
  // The side to the right of a side touches it with its left end, and the side to the left with its right end.
  const touching = (name: Side) => {
    const i = ALL.indexOf(name);
    return ALL.filter((_, k) => (k === (i + 1) % 4 && kinds[k] === 'left block') || (k === (i + 3) % 4 && kinds[k] === 'right block'));
  };
  const main = ALL.find((name) => kind(name) === 'headlights' || kind(name) === 'bar')!;
  const homeOf = (name: Side) => side(state, name)[0];
  switch (phrase) {
    case 'Headlights on every side': return kinds.every((k) => k === 'headlights');
    case 'opposite color between': return ALL.every((name) => side(state, name)[1] === OPPOSITE[side(state, name)[0] as Face]);
    case 'front and right edges swapped': return side(state, 'F')[1] === homeOf('R') && side(state, 'R')[1] === homeOf('F');
    case 'No headlights': return !kinds.includes('headlights') && !kinds.includes('bar');
    case 'No blocks or headlights': return kinds.every((k) => k === 'nothing');
    case 'nothing else matches': return kinds.filter((k) => k === 'nothing').length === 3;
    case 'blocks touching them in front and at the back': return main === 'L' && touching('L').length === 2 && blocks === 2;
    case 'touching them': return touching(main).length === 1;
    case 'block in front touching it': return main === 'L' && kind('F') === 'left block';
    case 'block in front away from it': return main === 'L' && kind('F') === 'right block';
    case 'away from them': return main === 'L' && touching('L').length === 0 && !kind('R').includes('block');
    case 'near you': return kind('R') === 'left block';
    case 'at the far end': return kind('R') === 'right block';
    case 'two blocks meeting front-left': return blocks === 2 && kind('F') === 'left block' && kind('L') === 'right block';
    case "blocks in front and on the right that don’t touch": return kind('F') === 'left block' && kind('R') === 'right block' && blocks === 2;
    case 'A block on every side': return blocks === 4;
    case 'at the right end': return kinds.every((k) => k === 'right block');
    case 'at the left end': return kinds.every((k) => k === 'left block');
    case 'The front edge belongs on the right': return side(state, 'F')[1] === homeOf('R');
    case 'The front edge belongs on the left': return side(state, 'F')[1] === homeOf('L');
    case 'The front’s corner colors are on the left and right edges':
      return side(state, 'F')[0] === side(state, 'L')[1] && side(state, 'F')[2] === side(state, 'R')[1];
  }
  if (phrase.startsWith('one block ')) return blocks === 1 && kind(sideIn(phrase)).includes('block');
  if (/^headlights /i.test(phrase)) return kind(sideIn(phrase)) === 'headlights';
  if (/^bar /i.test(phrase)) return kind(sideIn(phrase)) === 'bar';
  throw new Error(`Can't check “${phrase}”`);
}

const phrasesOf = (look: string) => look.replace(/\.$/, '').split(/, |\. /);

describe('what to look for', () => {
  it.each([['OLL', OLL, ollPhrase], ['PLL', PLL, pllPhrase]] as const)('is true for each %s, and fits only that case held that way', (_, cases, holds) => {
    const views = cases.flatMap((c) => QUARTERS.map((q) => ({ id: c.id, state: turnTop(readyState(c), q) })));
    // For PLL the colours can also be moved on together, because the top may be turned.
    const sight = (state: string) => (cases === PLL
      ? ALL.map((name) => side(state, name).map((c) => ('FLBR'.indexOf(c) - 'FLBR'.indexOf(side(state, 'F')[0]) + 4) % 4).join('')).join()
      : [...TOP, ...Object.values(SIDES).flat()].map((i) => state[i] === 'D').join());
    const problems = cases.flatMap((c) => {
      const phrases = phrasesOf(c.look);
      const wrong = phrases.filter((phrase) => !holds(phrase, readyState(c)));
      if (wrong.length) return [`${c.id}: ${c.look} Not true: ${wrong.join()}`];
      const fits = views.filter(({ state }) => phrases.every((phrase) => holds(phrase, state)));
      const others = [...new Set(fits.map(({ id }) => id))].filter((id) => id !== c.id);
      if (others.length) return [`${c.id}: ${c.look} Also fits ${others.join()}`];
      const waysToHold = (list: typeof views) => new Set(list.map(({ state }) => sight(state))).size;
      if (waysToHold(fits) > 1) return [`${c.id}: ${c.look} Fits held ${waysToHold(fits)} ways`];
      // After the shape, every phrase has to be needed.
      return phrases.filter((_, i) => i > 0 && waysToHold(views.filter(({ state }) => phrases.every((phrase, k) => k === i || holds(phrase, state)))) === 1)
        .map((phrase) => `${c.id}: ${c.look} Doesn’t need “${phrase}”`);
    });
    expect(problems).toEqual([]);
  });

  it('is short', () => {
    for (const c of CASES) for (const text of [c.look, c.idea ?? '', does(c)]) expect(text.split(' ').length, text).toBeLessThanOrEqual(17);
  });
});

const run = (alg: string, state = SOLVED) => algTurns(alg, SOLVING_HOLD).reduce(applyTurn, state);
const first = (id: CaseId) => caseOf(id).algs[0].text;
const whole = (id: CaseId) => caseOf(id).algs[0].chunks.map((chunk) => chunk.text).join(' ');
const flip = (turn: string) => (turn.endsWith('2') ? turn : turn.endsWith("'") ? turn.slice(0, -1) : `${turn}'`);
const flipped = (alg: string) => alg.split(' ').map(flip).join(' ');
const backwards = (alg: string) => flipped(alg).split(' ').reverse().join(' ');
const HANDS: Record<string, string> = { R: 'L', L: 'R', r: 'l', l: 'r' };
const otherHand = (alg: string) => flipped(alg).replace(/[RLrl]/g, (side) => HANDS[side]);
const SEXY = "R U R' U'";
const SLEDGE = "R' F R F'";
const SUNE = "R U R' U R U2 R'";
const BACK_SUNE = "R' U' R U' R' U2 R";
const LINE = `F ${SEXY} F'`;
const L = `f ${SEXY} f'`;
/** The F2L pairs that are out after each chunk: 0 front-right, 1 back-right, 2 back-left, 3 front-left. */
const out = (id: CaseId) => follow(caseOf(id).algs[0]).map((step) => step.out.join(''));
/** The case an algorithm solves. */
const solves = (alg: string) => {
  const reading = recognise(run(backwards(alg)));
  return 'case' in reading ? reading.case.id : null;
};

const movesThreeCorners = (alg: string) => {
  const { cp, ep } = toPieces(run(alg));
  return cp.filter((piece, i) => piece !== i).length === 3 && ep.every((piece, i) => piece === i);
};
const wideEnds = (alg: string) => alg.replace(/^R/, 'r').replace(/R'$/, "r'");
/** The F2L pairs with a piece in the top layer after each turn. The corner and edge of each are typed by hand, in cube places. */
const PAIRS = [[1, 9], [2, 10], [3, 11], [0, 8]];
const up = (id: CaseId) => {
  let state = SOLVED;
  return readAlg(whole(id), SOLVING_HOLD).map(({ turns }) => {
    state = turns.reduce(applyTurn, state);
    const { cp, ep } = toPieces(state);
    const inTop = (place: number) => place > 3 && place < 8;
    return PAIRS.flatMap(([corner, edge], i) => (inTop(cp.indexOf(corner)) || inTop(ep.indexOf(edge)) ? [i] : [])).join('');
  });
};
/**
 * The rule for the U and Z perms: both quarter turns of the top go the way the front edge has to. From the same
 * hold, `other` turns the top the other way, and is right when the front edge has to go the other way.
 */
const followsTheEdge = (id: CaseId, turn: string, way: 'left' | 'right', other: string) => {
  const topQuarters = (alg: string) => alg.split(' ').filter((t) => /^U'?$/.test(t)).join(' ');
  const sees = (alg: string, to: string) => [phrasesOf(caseOf(id).look)[0], `The front edge belongs on the ${to}`]
    .every((phrase) => pllPhrase(phrase, run(backwards(alg))));
  return topQuarters(first(id)) === `${turn} ${turn}` && topQuarters(other) === flipped(`${turn} ${turn}`)
    && first(id).replaceAll("U'", 'U') === other.replaceAll("U'", 'U') && sees(first(id), way) && sees(other, way === 'left' ? 'right' : 'left');
};

/**
 * The turns an `idea` spells out, or null if it only says how one algorithm is like another. Leaving a turn out
 * breaks the first two layers for anyone who follows the words.
 */
function spelled(idea: string, middleOut: string): string | null {
  const parts = idea.replace(/\.$/, '').split(/\. |, (?:then )?| and /).filter((part) => part !== 'Don’t stop between them');
  const beginning = parts[0].replace(/ first$/, '');
  const words: Record<string, string> = {
    'sexy move': SEXY, 'undo the sexy move': backwards(SEXY), 'a sledgehammer': SLEDGE, sune: SUNE, 'back sune': BACK_SUNE,
    'the line move': LINE, 'the l move': L, 'middle out': middleOut, 'middle back': flip(middleOut), 'undo the start': backwards(beginning),
    't corners': whole('OLL 24'), 'the t perm': whole('T'), jb: whole('Jb'), 'oll 7': whole('OLL 7'), 'oll 8': whole('OLL 8'),
  };
  const read = (part: string): string | undefined => (/^(?:[URFDLBMrf][2']? ?)+$/.test(part) ? part : words[part.toLowerCase()]);
  const turns = parts.map((part) => {
    const [, known, added] = /^(.+) with (.+?)(?: added)? in the middle$/.exec(part) ?? [];
    if (!known) return read(part.replace(/ first$/, ''));
    // With two halves something goes between them. With a middle already there, it's replaced.
    const halves = known === 'Sune' ? ["R U R' U", "R U2 R'"] : caseOf(known as CaseId).algs[0].chunks.map((chunk) => chunk.text);
    return [halves[0], read(added), halves.at(-1)].join(' ');
  });
  return turns.includes(undefined) ? null : turns.join(' ');
}

/** Every `idea` makes a claim. This checks each of them, word for word: new words need a new check. */
const IDEAS: Record<string, () => boolean> = {
  'OLL 1: Ends like OLL 17.':
    () => whole('OLL 1').endsWith(`${SLEDGE} U2 ${SLEDGE}`) && whole('OLL 17').endsWith(`${SLEDGE} U2 ${SLEDGE}`),
  'OLL 2: The line move, then the L move.':
    () => first('OLL 2') === `${LINE} ${L}`,
  "OLL 3: The L move, U', then the line move.":
    () => first('OLL 3') === `${L} U' ${LINE}`,
  'OLL 4: The L move, U, then the line move.':
    () => first('OLL 4') === `${L} U ${LINE}`,
  'OLL 5: OLL 8 backwards.':
    () => first('OLL 5') === backwards(first('OLL 8')),
  'OLL 6: Antisune with r at both ends, so edges flip too.':
    () => first('OLL 6') === wideEnds(backwards(SUNE)) && misturned(caseOf('OLL 6'))[1].length > 0,
  'OLL 7: Sune with r at both ends, so edges flip too.':
    () => first('OLL 7') === wideEnds(SUNE) && misturned(caseOf('OLL 7'))[1].length > 0,
  'OLL 8: OLL 7 with every turn the other way.':
    () => first('OLL 8') === flipped(first('OLL 7')),
  'OLL 10: Sune with a sledgehammer in the middle.':
    () => whole('OLL 10') === `R U R' U ${SLEDGE} R U2 R'`,
  'OLL 11: Middle out, Sune, U, middle back.':
    () => first('OLL 11') === `M ${SUNE} U M'`,
  'OLL 12: OLL 11 with every turn the other way.':
    () => first('OLL 12') === flipped(first('OLL 11')),
  'OLL 13: OLL 9 backwards.':
    () => run(first('OLL 13')) === run(backwards(first('OLL 9'))),
  "OLL 14: R' F R takes the front-left pair out, F U' F' puts it back.":
    () => out('OLL 14').join() === '3,3,3,' && whole('OLL 14').startsWith("R' F R ") && whole('OLL 14').endsWith(" F U' F'"),
  'OLL 15: OLL 16 with every turn the other way.':
    () => first('OLL 15') === flipped(first('OLL 16')),
  'OLL 18: OLL 7, then OLL 8.':
    () => whole('OLL 18') === `${first('OLL 7')} ${first('OLL 8')}`,
  "OLL 19: M U, then OLL 33 with M' in the middle.":
    () => first('OLL 19') === `M U ${SEXY} M' ${SLEDGE}`,
  "OLL 20: OLL 28 with M2 in the middle, then U' M'.":
    () => run(first('OLL 20')) === run(`${whole('OLL 28').replace(' M ', ' M2 ')} U' M'`),
  "OLL 21: Sune with R U' R' U added in the middle.":
    () => first('OLL 21') === `R U R' U R U' R' U R U2 R'`,
  'OLL 22: Reads the same from both ends.':
    () => first('OLL 22').split(' ').reverse().join(' ') === first('OLL 22'),
  // In the top layer, R D R' changes the back-right corner and nothing else.
  "OLL 23: R D R' takes a corner out, U2 brings another over, R D' R' undoes it.":
    () => first('OLL 23') === "R2 D R' U2 R D' R' U2 R'"
    && [...TOP, ...Object.values(SIDES).flat()].every((i) => run("R D R'")[i] === SOLVED[i] || [TOP[2], SIDES.R[2], SIDES.B[0]].includes(i)),
  'OLL 25: T corners with the last turn moved to the front.':
    () => `${first('OLL 25').replace(/^F' /, '')} F'` === first('OLL 24'),
  'OLL 26: Sune backwards.':
    () => first('OLL 26') === backwards(SUNE),
  'OLL 27: The front-right pair comes out, goes round the top and drops back in.':
    () => first('OLL 27') === SUNE && up('OLL 27').join() === '0,0,0,0,0,0,',
  'OLL 28: A sexy move that takes the middle along. Middle back, then undo the sexy move.':
    () => run(first('OLL 28')) === run(`r U R' U' M ${backwards(SEXY)}`) && run("r M") === run('R'),
  "OLL 29: Only the front-right pair comes out. The last R U R' drops it back in.":
    () => up('OLL 29').join('') === '0'.repeat(12) && whole('OLL 29').endsWith("R U R'"),
  'OLL 32: OLL 33 with S added at the start and undone at the end.':
    () => run(first('OLL 32')) === run(`S ${SEXY} ${SLEDGE} S'`),
  'OLL 33: The second half of the Y perm. The front-right pair comes out and goes back another way.':
    () => whole('Y').endsWith(first('OLL 33')) && out('OLL 33').join() === '0,',
  'OLL 36: OLL 38 with the left hand.':
    () => first('OLL 36') === otherHand(first('OLL 38')),
  'OLL 37: The first half of the Y perm.':
    () => whole('Y').startsWith(first('OLL 37')),
  'OLL 39: OLL 40 with the left hand.':
    () => first('OLL 39') === otherHand(first('OLL 40')),
  "OLL 40: The line move between R' and U R.":
    () => first('OLL 40') === `R' ${LINE} U R`,
  'OLL 41: Sune, then the line move.':
    () => first('OLL 41') === `${SUNE} ${LINE}`,
  'OLL 42: Back Sune, then the line move.':
    () => first('OLL 42') === `${BACK_SUNE} ${LINE}`,
  'OLL 44: The L move on its own.':
    () => first('OLL 44') === L,
  'OLL 45: The line move on its own.':
    () => first('OLL 45') === LINE,
  'OLL 47: OLL 46 with two sledgehammers.':
    () => first('OLL 47') === `R' U' ${SLEDGE} ${SLEDGE} U R`,
  'OLL 48: The line move with two sexy moves.':
    () => first('OLL 48') === `F ${SEXY} ${SEXY} F'`,
  'OLL 49: OLL 50 with every turn the other way.':
    () => first('OLL 49') === flipped(first('OLL 50')),
  'OLL 50: Reads the same from both ends.':
    () => first('OLL 50').split(' ').reverse().join(' ') === first('OLL 50'),
  'OLL 51: The L move with two sexy moves.':
    () => first('OLL 51') === `f ${SEXY} ${SEXY} f'`,
  "OLL 52: R' brings the back-right pair up top. The last R drops it back in.":
    () => up('OLL 52').join('') === '1'.repeat(9) && /^R' .* R$/.test(whole('OLL 52')),
  'OLL 53: OLL 54 with every turn the other way.':
    () => first('OLL 53') === flipped(first('OLL 54')),
  'OLL 54: H corners with r at both ends, so edges flip too.':
    () => first('OLL 54') === wideEnds(first('OLL 21')) && misturned(caseOf('OLL 54'))[1].length > 0,
  'OLL 55: Both right pairs come out. The front-right one goes back first.':
    () => up('OLL 55').includes('01') && up('OLL 55').findLastIndex((now) => now.includes('0')) < up('OLL 55').findLastIndex((now) => now.includes('1')),
  'OLL 56: The line move, then T corners. Don’t stop between them.':
    () => first('OLL 56') === `${LINE} ${first('OLL 24')}`,
  'OLL 57: Sexy move, middle out, undo the sexy move, middle back.':
    () => run(first('OLL 57')) === run(`${SEXY} M' ${backwards(SEXY)} M`),
  // One corner out (R U R'), the next one over (D2), the first one back (R U' R'), all inside x R2 D2 and R2 x'.
  'Ab: Same trick as Headlights: one corner out, the next one over, the first one back.':
    () => run(first('Ab')) === run("x R2 D2 R U R' D2 R U' R' R2 x'") && first('OLL 23').includes("D R' U2 R D' R'"),
  'Aa: Same trick as Headlights: one corner out, the next one over, the first one back.':
    () => run(first('Aa')) === run(backwards("x R2 D2 R U R' D2 R U' R' R2 x'").replace(/^x' /, 'x ').replace(/ x'?$/, " x'")),
  "E: The trick in Aa twice: with R U' R' first, then with R U R'.":
    () => whole('E') === "x' R U' R' D R U R' D' R U R' D R U' R' D' x"
      && ["x' R U' R' D R U R' D' x", "x' R U R' D R U' R' D' x", whole('Aa')].every((alg) => movesThreeCorners(alg)),
  "F: R' U' F' first, then the T perm, then undo the start.":
    () => run(first('F')) === run(`R' U' F' ${first('T')} F U R`),
  'Ga: Gc with every turn the other way.':
    () => first('Ga') === flipped(first('Gc')),
  'Gb: Ga backwards.':
    () => run(first('Gb')) === run(backwards(first('Ga'))),
  'Gd: Gc backwards.':
    () => run(first('Gd')) === run(backwards(first('Gc'))),
  'H: M2 takes two edges down, the top turns, M2 brings them back.':
    () => {
      // M turns the centres too, so "down" means away from the yellow corners. The pairs are a yellow place and the side next to it.
      const white = [[1, 46], [3, 37], [5, 10], [7, 19]];
      const yellow = [[28, 25], [30, 16], [32, 43], [34, 52]];
      const withCorners = (alg: string) => {
        const state = run(alg);
        const layer = [0, 2, 6, 8].every((i) => state[i] === 'D') ? white : yellow;
        return layer.filter(([up, out]) => state[up] === 'D' && 'FB'.includes(state[out])).length;
      };
      return first('H') === 'M2 U M2 U2 M2 U M2' && withCorners('M2') === 0 && withCorners('M2 U M2') === 2;
    },
  'Jb: T perm with its last four turns moved to the front.':
    () => `${first('Jb').replace(/^R U R' F' /, '')} U' R U R' F'` === first('T'),
  "Na: R U R' U first, then Jb and U', then undo the start.":
    () => run(first('Na')) === run(`R U R' U ${first('Jb')} U' ${backwards("R U R' U")}`),
  'T: The sexy move takes the front-right pair out, the rest puts it back.':
    () => first('T').startsWith(SEXY) && out('T')[0] === '0' && out('T').at(-1) === '',
  "Ua: The front edge goes right, so U both times. If it goes left, U'.":
    () => followsTheEdge('Ua', 'U', 'right', first('Ub')),
  "Ub: The front edge goes left, so U' both times. If it goes right, U.":
    () => followsTheEdge('Ub', "U'", 'left', first('Ua')),
  "Z: The front edge goes right, so U both times. If it goes left, U'.":
    () => followsTheEdge('Z', 'U', 'right', caseOf('Z').algs[1].text),
  "Y: Two halves. The first ends at F'.":
    () => whole('Y') === `F R U' R' U' R U R' F' ${SEXY} ${SLEDGE}` && solves("F R U' R' U' R U R' F'") === 'OLL 37' && solves(`${SEXY} ${SLEDGE}`) === 'OLL 33',
};

describe('what each algorithm does', () => {
  it('only claims what’s true', () => {
    const ideas = CASES.flatMap((c) => (c.idea ? [`${c.id}: ${c.idea}`] : []));
    expect(Object.keys(IDEAS).sort()).toEqual([...ideas].sort());
    expect(ideas.filter((idea) => !IDEAS[idea]())).toEqual([]);
  });

  it('leaves no turn out when it spells an algorithm out', () => {
    const solved = (c: (typeof CASES)[number], words: string) => QUARTERS.some((q) => turnTop(run(words, readyState(c)), q) === SOLVED);
    const ids = CASES.flatMap((c) => {
      const said = c.idea ? ['M', "M'"].flatMap((out) => spelled(c.idea!, out) ?? []) : [];
      if (said.length) expect(said.some((words) => solved(c, words)), `${c.id}: ${c.idea}`).toBe(true);
      return said.length ? [c.id] : [];
    });
    expect(ids).toEqual(['F', 'Na', ...[2, 3, 4, 10, 11, 18, 19, 20, 21, 41, 42, 56, 57].map((n) => `OLL ${n}`)]);
    // The check itself notices a missing turn.
    expect(solved(caseOf('OLL 11'), spelled('Middle out, Sune, middle back.', 'M')!)).toBe(false);
  });

  it('is explained only with cases that come first', () => {
    const known: CaseId[] = [];
    for (const { id } of learningOrder([])) {
      for (const other of mentions(caseOf(id))) expect(known, id).toContain(other);
      known.push(id);
    }
    expect(mentions(caseOf('OLL 36'))).toEqual(['OLL 38']);
    expect(mentions(caseOf('OLL 49'))).toEqual(['OLL 50']);
    expect(mentions(caseOf('Na'))).toEqual(['Jb']);
    expect(mentions(caseOf('Y'))).toEqual([]);
    expect(mentions(caseOf('Jb'))).toEqual(['T']);
    expect(mentions(caseOf('Aa'))).toEqual(['OLL 23']);
    expect(mentions(caseOf('OLL 56'))).toEqual(['OLL 45', 'OLL 24']);
    expect(mentions(caseOf('OLL 42'))).toEqual(['OLL 45']);
  });

  it('says which pieces move, in one sentence', () => {
    expect(does(caseOf('T'))).toBe('Swaps the two right corners, and the left and right edges.');
    expect(does(caseOf('Ua'))).toBe('Moves three edges round: front to right to left.');
    expect(does(caseOf('Ga'))).toBe('Swaps the two right corners, and sends all four edges round.');
    expect(does(caseOf('OLL 44'))).toBe('Flips the back and left edges, and twists two corners.');
    expect(does(caseOf('OLL 27'))).toBe('Twists three corners.');
    // Following the loops by hand gives the same cube as the algorithm, up to a top turn.
    const NAMES = [['F', 'L'], ['L', 'B'], ['B', 'R'], ['R', 'F']];
    for (const c of PLL) {
      const { corners, edges } = swaps(c.algs[0]);
      const state = [...SOLVED];
      for (const loop of edges) loop.forEach((from, i) => { state[SIDES[ALL[loop[(i + 1) % loop.length]]][1]] = NAMES[from][0]; });
      for (const loop of corners) loop.forEach((from, i) => {
        const to = loop[(i + 1) % loop.length];
        state[SIDES[ALL[to]][2]] = NAMES[from][0];
        state[SIDES[ALL[(to + 1) % 4]][0]] = NAMES[from][1];
      });
      expect(QUARTERS.map((q) => turnTop(run(c.algs[0].text), q)), c.id).toContain(state.join(''));
    }
  });

  it('puts every pair back at the end', () => {
    for (const { algs } of CASES) for (const alg of algs) expect(follow(alg).at(-1)!.out, alg.text).toEqual([]);
    // A turn of the whole cube moves nothing, but a wide turn does.
    expect(follow(caseOf('V').algs[0]).map((step) => step.out.join(''))[1]).toBe(follow(caseOf('V').algs[0]).map((step) => step.out.join(''))[0]);
    expect(out('OLL 53')[0]).toBe('1');
  });

  it('can be said in a few words', () => {
    expect(recipe(caseOf('OLL 33').algs[0])).toBe('Sexy move, sledgehammer');
    expect(recipe(caseOf('OLL 48').algs[0])).toBe("F, sexy move twice, F'");
    expect(recipe(caseOf('OLL 6').algs[0])).toBe('Wide Antisune');
    expect(hint(recognise(turnTop(start('OLL 48'), 3)))).toEqual({
      turn: 'U', see: 'Small L, back and left, headlights on the left, no bar.', do: "F, sexy move twice, F'.",
    });
    expect(hint(recognise(start('OLL 27')))).toMatchObject({ turn: null, do: 'Sune.' });
    expect(hint(recognise(SOLVED))).toBeNull();
  });

  it('describes the cube in the solver’s hands, once the top turn before it is done', () => {
    const top = { U: 1, U2: 2, "U'": 3 };
    const EDGES_SEEN: Record<string, (state: string) => boolean> = {
      'Line, left to right.': (state) => [1, 3, 5, 7].filter((i) => state[TOP[i]] === 'D').join() === '3,5',
      'L, front and right.': (state) => ollPhrase('L', state) && ollPhrase('front and right', state),
      'Dot.': (state) => ollPhrase('Dot', state),
      'Two matching corners on the left.': (state) => side(state, 'L')[0] === side(state, 'L')[2],
      'No side has two matching corners.': (state) => ALL.every((name) => side(state, name)[0] !== side(state, name)[2]),
    };
    for (const c of CASES) for (const q of QUARTERS) {
      const state = turnTop(readyState(c), q);
      const isTrue = (see: string, now: string) => (EDGES_SEEN[see] ? EDGES_SEEN[see](now)
        : phrasesOf(see).every((phrase) => (c.step === 'oll' ? ollPhrase : pllPhrase)(phrase, now)));
      const { turn, see, do: moves } = hint(recognise(state))!;
      expect(isTrue(see, turnTop(state, turn ? top[turn] : 0)), `${c.id} ${turn} ${see}`).toBe(true);
      expect(moves).toBe(`${recipe(c.algs[0])}.`);
      let now = state;
      for (const look of twoLook(state)) {
        const { turn: first, see: seen } = look.hint;
        expect(isTrue(seen, turnTop(now, first ? top[first] : 0)), `${c.id} ${first} ${seen}`).toBe(true);
        now = look.then;
      }
    }
  });

  it('calls the seven crosses by the names people know them by', () => {
    expect([21, 22, 23, 24, 25, 26, 27].map((n) => caseOf(`OLL ${n}`).name))
      .toEqual(['H corners', 'Pi', 'Headlights', 'T corners', 'Bowtie', 'Antisune', 'Sune']);
    expect(new Set(CASES.map((c) => c.name)).size).toBe(78);
    expect([nameOf('line'), nameOf('L'), nameOf('OLL 27'), nameOf('OLL 33'), nameOf('Jb')]).toEqual(['Line', 'L', 'Sune', 'OLL 33', 'Jb']);
  });

  it('says when an algorithm is only another grip', () => {
    const onlyGrips = CASES.filter((c) => c.algs.slice(1).every((alg) => alg.sameTurns)).map((c) => c.id);
    expect(onlyGrips).toEqual([5, 6, 14, 15, 16, 43, 44, 48, 49, 50, 51].map((n) => `OLL ${n}`));
    for (const c of CASES) {
      expect(c.algs[0].sameTurns).toBe(false);
      c.algs.forEach((alg, n) => {
        const turns = (text: string, hold: Hold) => JSON.stringify(tidy(algTurns(text, hold)).filter((turn, i, all) => turn.face !== 'D' || (i > 0 && i < all.length - 1)));
        const again = c.algs.slice(0, n).some((other) => FRONTS.some((hold) => turns(other.text, hold) === turns(alg.text, SOLVING_HOLD)));
        expect(alg.sameTurns, `${c.id} ${alg.text}`).toBe(again);
      });
    }
  });
});

describe('a PLL from two sides', () => {
  const views = PLL.flatMap((c) => FRONTS.flatMap((hold) => QUARTERS.map((q) => ({ c, hold, state: turnTop(readyState(c), q) }))));

  it('always comes down to one case, and never rules out the right one', () => {
    for (const { c, hold, state } of views) {
      const glances = twoSides(state, hold);
      for (const glance of glances) expect(glance.fits).toContain(c.id);
      expect(glances.at(-1)!.fits).toEqual([c.id]);
      expect(glances.length).toBeLessThanOrEqual(5);
      expect(couldBe(state, hold, 2)).toEqual([c.id]);
      expect([5, 6]).toContain(couldBe(state, hold, 1).length);
    }
  });

  it('counts exactly the cases that would have looked the same so far', () => {
    const seen = new Map<string, Set<string>>([['Bar in front.', new Set(['skip'])]]);
    const chains = views.map(({ c, hold, state }) => {
      const glances = twoSides(state, hold);
      return glances.map((glance, i) => {
        const chain = glances.slice(0, i + 1).map(({ see }) => see).join(' ');
        if (!seen.has(chain)) seen.set(chain, new Set());
        seen.get(chain)!.add(c.id);
        return { chain, fits: glance.fits };
      });
    });
    for (const { chain, fits } of chains.flat()) expect([...fits].sort(), chain).toEqual([...seen.get(chain)!].sort());
  });

  it('only describes stickers on those two sides, truthfully', () => {
    for (const { hold, state } of views) {
      for (const { see, look, stickers } of twoSides(state, hold)) {
        const colours = stickers.map((i) => state[i] as Face);
        const [a, b, c] = colours;
        if (see.endsWith(' match.')) expect(a).toBe(b);
        else if (see.endsWith('opposite colors.')) expect(OPPOSITE[a]).toBe(b);
        else if (see.endsWith('neighboring colors.')) expect([a, OPPOSITE[a]]).not.toContain(b);
        else if (see.startsWith('Headlights')) expect(a === c && a !== b).toBe(true);
        else if (see.startsWith('Bar')) expect(a === b && b === c).toBe(true);
        else if (/on the left\.|near you/.test(see)) expect(a === b && b !== c).toBe(true);
        else if (see.startsWith('Block')) expect(b === c && a !== b).toBe(true);
        else expect(new Set(colours).size, see).toBe(3);
        expect(look.length).toBeGreaterThan(0);
      }
    }
  });

  it('gives the answers a good solver would', () => {
    const states = {
      T: 'UUUUUUUUURRRRRRRLRFFFFFFLFFDDDDDDDDDLLLLLLFRBBBBBBBBBL',
      Ua: 'UUUUUUUUURRRRRRRFRFFFFFFFLFDDDDDDDDDLLLLLLLRLBBBBBBBBB',
    };
    expect(couldBe(states.T, SOLVING_HOLD, 1).sort()).toEqual(['Ab', 'Gc', 'Ja', 'Ra', 'T']);
    expect(couldBe(states.Ua, SOLVING_HOLD, 1).sort()).toEqual(['Aa', 'Gc', 'Rb', 'Ua', 'Z']);
    expect(twoSides(states.Ua).slice(0, 2).map((glance) => glance.see)).toEqual(['Headlights in front.', 'Headlights on the right.']);
    expect(twoSides(applyTurns(SOLVED, 'R'))).toEqual([]);
  });
});

describe('two looks', () => {
  it('solves every case the 2-look way, with at most two known algorithms', () => {
    const oll: CaseId[] = [...TWO_LOOK_OLL];
    for (const c of CASES) for (const hold of FRONTS) for (const q of QUARTERS) {
      let state = turnTop(readyState(c), q);
      const looks = twoLook(state, hold);
      expect(looks.length).toBeGreaterThan(0);
      expect(looks.length).toBeLessThanOrEqual(2);
      for (const { alg, before, id, then } of looks) {
        if (!['line', 'L', 'dot'].includes(id)) expect(c.step === 'oll' ? oll : TWO_LOOK_PLL).toContain(id);
        state = algTurns(alg.text, hold).reduce(applyTurn, turnTop(state, before));
        expect(state).toBe(then);
      }
      const end = recognise(state);
      expect(end.step === 'done' || (c.step === 'oll' && end.step === 'pll'), c.id).toBe(true);
    }
  });

  it('looks at the edges first, then the corners, and the other way round for PLL', () => {
    expect(twoLook(start('OLL 33')).map((look) => look.id)).toEqual(['line', 'OLL 24']);
    expect(twoLook(start('OLL 35')).map((look) => look.id)).toEqual(['L', 'OLL 27']);
    expect(twoLook(start('Jb')).map((look) => look.id)).toEqual(['T', 'Ua']);
    expect(twoLook(start('E')).map((look) => look.id)[0]).toBe('Y');
    expect(twoLook(SOLVED)).toEqual([]);
  });
});

describe('what to learn next', () => {
  const order = learningOrder();
  const ids = order.map((pick) => pick.id);

  it('puts 2-look first, then the common PLLs, then the halves of the Y perm', () => {
    expect(ids.slice(0, 6)).toEqual(['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    const common = PLL.filter((c) => c.chance === 4 && !TWO_LOOK_PLL.includes(c.id)).map((c) => c.id);
    expect(new Set(ids.slice(6, 6 + common.length))).toEqual(new Set(common));
    expect(ids.slice(6 + common.length).slice(0, 2)).toEqual(['OLL 33', 'OLL 37']);
    expect(new Set([...ids, ...TWO_LOOK_OLL]).size).toBe(78);
    expect(ids.length).toBe(78 - TWO_LOOK_OLL.length);
  });

  it('puts the 2-look PLLs in the order they’re needed', () => {
    const uses: Partial<Record<CaseId, number>> = {};
    for (const c of PLL) for (const { id } of twoLook(readyState(c))) uses[id as CaseId] = (uses[id as CaseId] ?? 0) + c.chance;
    const counts = TWO_LOOK_PLL.map((id) => uses[id]!);
    expect(counts[0]).toBe(Math.max(...counts));
    expect(counts.at(-1)).toBe(Math.min(...counts));
  });

  it('knows what a case is worth', () => {
    expect(order.find((pick) => pick.id === 'Jb')).toMatchObject({ every: 18 });
    expect(order.find((pick) => pick.id === 'H')).toEqual({ id: 'H', every: 72, saves: 0 });
    // Jb takes 13 turns. T and then a U perm takes 21, with a top turn three times in four, and another look.
    expect(secondsSaved(caseOf('Jb'), { turnsPerSecond: 4, look: 2 })).toBeCloseTo((14 + 7 + 0.75 - 13) / 4 + 2);
    for (const c of CASES) expect(secondsSaved(c), c.id).toBeGreaterThanOrEqual(0);
  });

  it('holds a mirror image back until the first one is solid', () => {
    const known = new Set<CaseId>([...TWO_LOOK_OLL, ...TWO_LOOK_PLL, 'OLL 33', 'OLL 37']);
    // The T perm's own turns in another order, so there's hardly anything new to it.
    expect(nextToLearn(known)!.id).toBe('Jb');
    known.add('Jb');
    const next = nextToLearn(known)!;
    const twin = nextToLearn(new Set([...known, next.id]))!;
    expect([next.id, twin.id].sort()).toEqual(['Aa', 'Ab']);
    expect(['Aa', 'Ab']).not.toContain(nextToLearn(known, new Set([next.id]))!.id);
    expect(nextToLearn(new Set(CASES.map((c) => c.id)))).toBeNull();
  });

  it('never suggests a case explained by one the solver hasn’t met, all the way to the last', () => {
    const known = new Set<CaseId>([...TWO_LOOK_OLL, ...TWO_LOOK_PLL]);
    for (let now = nextToLearn(known); now;) {
      const next = nextToLearn(known, new Set([now.id]));
      known.add(now.id);
      if (next) for (const other of mentions(caseOf(next.id))) expect([...known], `${next.id} while learning ${now.id}`).toContain(other);
      now = next;
    }
    expect(known.size).toBe(78);
    // Gb is explained by Ga, and OLL 18 by 7 and 8.
    expect(nextToLearn(new Set([...CASES.map((c) => c.id)].filter((id) => !['Ga', 'Gb', 'Gc', 'E'].includes(id))), new Set(['Gc']))!.id).toBe('E');
  });

  it('links cases that belong together', () => {
    const links = (id: CaseId, how: string) => related(caseOf(id)).filter((r) => r.how === how).map((r) => r.id);
    expect(links('OLL 43', 'mirror')).toEqual(['OLL 44']);
    expect(links('OLL 45', 'mirror')).toEqual([]);
    expect(links('Ga', 'backwards')).toEqual(['Gb']);
    expect(links('Y', 'contains').sort()).toEqual(['OLL 33', 'OLL 37']);
    expect(links('OLL 33', 'top')).toEqual(['OLL 45']);
    expect(links('OLL 9', 'backwards')).toEqual(['OLL 13']);
    // Every link by picture goes both ways.
    for (const c of CASES) for (const { id, how } of related(c)) {
      if (how === 'mirror' || how === 'top') expect(related(caseOf(id)), `${c.id} ${id}`).toContainEqual({ id: c.id, how });
      if (how === 'contains') expect(matchAlg(algTurns(first(id), SOLVING_HOLD))?.case.id).toBe(id);
    }
  });
});
