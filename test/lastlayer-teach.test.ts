import { describe, expect, it } from 'vitest';
import { type Hold, OPPOSITE, SOLVING_HOLD, algTurns, readAlg } from '../src/cube/hold';
import { type Face, SOLVED, applyTurn, applyTurns, toPieces } from '../src/cube/state';
import {
  CASES, type CaseId, OLL, PLL, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf, casesIn, couldBe, does, f2lSolved, follow, hint, learningOrder,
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
 * What to look for. Every sentence in a `look` line is read here and checked against the stickers, and together
 * they have to leave exactly one case, held one way.
 */
const CORNER: Record<string, number> = { 'back-left': 0, 'back-right': 2, 'front-left': 6, 'front-right': 8 };
const EDGE: Record<string, number> = { back: 1, left: 3, right: 5, front: 7 };
const PLACE: Record<string, Side> = { 'in front': 'F', 'on the right': 'R', 'at the back': 'B', 'on the left': 'L' };
const sideIn = (text: string) => PLACE[Object.keys(PLACE).find((place) => text.endsWith(place))!];
const at = (name: Side) => ({ F: [6, 8], R: [2, 8], B: [0, 2], L: [0, 6] })[name];

/** Each shape as it lies in one hold. */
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

/** What one side shows, as the words after "Front:" say it. */
const ON_A_SIDE: Record<string, string> = {
  blank: '...', 'middle only': '.Y.', bar: 'YYY', headlights: 'Y.Y',
  'one on the left': 'Y..', 'one on the right': '..Y', 'two on the left': 'YY.', 'two on the right': '.YY',
};

function ollPhrase(phrase: string, state: string): boolean {
  const top = TOP.map((i) => (state[i] === 'D' ? 'Y' : '.')).join('');
  const yellow = (name: Side) => side(state, name).map((c) => (c === 'D' ? 'Y' : '.')).join('');
  const corners = [0, 2, 6, 8].filter((i) => top[i] === 'Y');
  const edges = [1, 3, 5, 7].filter((i) => top[i] === 'Y');
  const are = (list: number[], ...places: number[]) => list.join() === [...places].sort((a, b) => a - b).join();
  /** The corners it speaks of, and no others. */
  const cornersAre = (text: string): boolean => {
    if (text === 'No corners') return are(corners);
    if (text === 'all four corners') return corners.length === 4;
    const one = /^(?:one )?corner,? (\S+)$/i.exec(text) ?? /^square (\S+)$/i.exec(text);
    if (one) return corners.includes(CORNER[one[1]]) && (text.toLowerCase().startsWith('square') || corners.length === 1);
    const two = /^corners (\S+) and (\S+)$/.exec(text) ?? /^(\S+) to (\S+)$/.exec(text);
    if (two) return are(corners, CORNER[two[1]], CORNER[two[2]]);
    if (text === 'Two corners, across') return ['0,8', '2,6'].includes(corners.join());
    if (/^(?:two )?corners /i.test(text)) return are(corners, ...at(sideIn(text)));
    throw new Error(`Can't check “${text}”`);
  };
  // The usual view shows the top, the front and the right side, so nothing else may be named.
  const sides = /^Headlights in front$/.test(phrase) ? { F: 'headlights' }
    : /^Front:? (blank|middle only|bar|(?:one|two) on the (?:left|right))(?:, (bar|headlights) on the right)?$/.exec(phrase);
  if (sides) {
    const [front, right] = Array.isArray(sides) ? [sides[1], sides[2]] : ['headlights', undefined];
    return yellow('F') === ON_A_SIDE[front] && (!right || yellow('R') === ON_A_SIDE[right]);
  }
  const onTheRight = /^Right side: (two|one, at the back|middle only)$/.exec(phrase)?.[1];
  if (onTheRight === 'two') return yellow('R').replaceAll('.', '').length === 2;
  if (onTheRight) return yellow('R') === (onTheRight === 'middle only' ? '.Y.' : '..Y');
  const without = /^All but the (\w+) and (\w+) edges$/.exec(phrase);
  if (without) return [...top].every((c, i) => (c === 'Y') !== [EDGE[without[1]], EDGE[without[2]]].includes(i));
  // Where only corners are named, all four edges are there.
  if (/^(?:One|Two|No) corner/.test(phrase)) return edges.length === 4 && cornersAre(phrase);

  const [shape, ...rest] = phrase.split(', ');
  if (shape === 'Dot') return !edges.length && (rest.length ? cornersAre(rest[0]) : !corners.length);
  if (shape === 'Line') return are(edges, 3, 5) && cornersAre(rest[0]);
  if (shape === 'Line left to right') return top === '...YYY...';
  if (shape === 'Line front to back') return top === '.Y..Y..Y.';
  const l = /^L (front|back) and (left|right)$/.exec(shape);
  if (l) return are(edges, EDGE[l[1]], EDGE[l[2]]) && cornersAre(rest[0]);
  const [name, place] = /^Square (\S+)$/.exec(shape) ? ['Square', shape] : [shape, rest[0]];
  if (!SHAPES[name] || !looksLike(top, SHAPES[name])) return false;
  if (name === 'T') return place === 'stem left' && edges.includes(3) && are(corners, 2, 8);
  if (name === 'C') return are(corners, ...at(sideIn(place.replace('open ', ''))));
  if (place === 'three along the right') return [2, 5, 8].every((i) => top[i] === 'Y');
  if (name === 'Small L') return are(edges, EDGE[place.split(' and ')[0]], EDGE[place.split(' and ')[1]]);
  if (!/^square/i.test(place)) return cornersAre(place);
  const corner = CORNER[place.split(' ')[1]];
  return [corner, corner < 3 ? 1 : 7, corner % 3 ? 5 : 3].every((i) => top[i] === 'Y');
}

function pllPhrase(phrase: string, state: string): boolean {
  const kind = (name: Side) => {
    const [a, b, c] = side(state, name);
    return a === c ? (a === b ? 'bar' : 'headlights') : a === b ? 'left block' : b === c ? 'right block' : 'nothing';
  };
  const kinds = ALL.map(kind);
  const isBlock = (name: Side) => kind(name).includes('block');
  const blocks = ALL.filter(isBlock);
  // The side to the right of a side touches it with its left end, and the side to the left with its right end.
  const isTouching = (name: Side, main: Side) => {
    const [i, k] = [ALL.indexOf(main), ALL.indexOf(name)];
    return (k === (i + 1) % 4 && kinds[k] === 'left block') || (k === (i + 3) % 4 && kinds[k] === 'right block');
  };
  const mains = ALL.filter((name) => kind(name) === 'headlights' || kind(name) === 'bar');
  /** The colour a side's corners agree on. */
  const homeOf = (name: Side) => (side(state, name)[0] === side(state, name)[2] ? side(state, name)[0] : null);
  const nothingElse = (...names: Side[]) => ALL.every((name) => names.includes(name) || kind(name) === 'nothing');
  switch (phrase) {
    case 'Headlights all around, opposite color between':
      return kinds.every((k) => k === 'headlights') && ALL.every((name) => side(state, name)[1] === OPPOSITE[side(state, name)[0] as Face]);
    case 'Headlights all around, front and right edges swapped':
      return kinds.every((k) => k === 'headlights') && side(state, 'F')[1] === homeOf('R') && side(state, 'R')[1] === homeOf('F');
    case 'No headlights': return !mains.length;
    case 'Nothing matches': return nothingElse();
    case 'Nothing else matches': return mains.length === 1 && nothingElse(...mains);
    case 'A block touches each end': return mains.length === 1 && blocks.length === 2 && blocks.every((name) => isTouching(name, mains[0]));
    case 'The front block touches it': return isBlock('F') && isTouching('F', mains[0]);
    case 'The front block doesn’t touch it': return isBlock('F') && !isTouching('F', mains[0]);
    case 'Two blocks meet front-left': return blocks.length === 2 && kind('F') === 'left block' && kind('L') === 'right block';
    case 'Two blocks that don’t meet, in front and on the right': return blocks.length === 2 && kind('F') === 'left block' && kind('R') === 'right block';
    case 'A block on every side, always at the right end': return kinds.every((k) => k === 'right block');
    case 'A block on every side, always at the left end': return kinds.every((k) => k === 'left block');
    case 'The front edge matches the right side': return side(state, 'F')[1] === homeOf('R');
    case 'The front edge matches the left side': return side(state, 'F')[1] === homeOf('L');
    case 'The front’s left sticker matches the left edge': return side(state, 'F')[0] === side(state, 'L')[1];
  }
  const one = /^One block, (touching )?((?:in|at|on) (?:the )?\w+)(?:, (not touching|far end|near you))?$/.exec(phrase);
  if (one) {
    const [where, more] = [sideIn(one[2]), one[3]];
    if (blocks.join() !== where) return false;
    if (more === 'near you' || more === 'far end') return where === 'R' && kind('R') === (more === 'near you' ? 'left block' : 'right block');
    return mains.length === 1 && isTouching(where, mains[0]) === (one[1] !== undefined);
  }
  if (phrase.startsWith('Headlights ')) return kind(sideIn(phrase)) === 'headlights';
  if (phrase.startsWith('Bar ')) return kind(sideIn(phrase)) === 'bar';
  throw new Error(`Can't check “${phrase}”`);
}

const phrasesOf = (look: string) => look.replace(/\.$/, '').split('. ');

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
      const waysToHold = new Set(fits.map(({ state }) => sight(state))).size;
      return waysToHold > 1 ? [`${c.id}: ${c.look} Fits held ${waysToHold} ways`] : [];
    });
    expect(problems).toEqual([]);
  });

  it('is two short parts, and only what the usual view shows', () => {
    for (const { look, step } of CASES) {
      expect(phrasesOf(look).length, look).toBeLessThanOrEqual(2);
      expect(look.split(' ').length, look).toBeLessThanOrEqual(15);
      if (step === 'oll') expect(look, look).not.toMatch(/on the left side|at the back side|left side|back side/i);
    }
  });

  it('never calls a case by a number', () => {
    for (const { name, look, idea } of CASES) expect([name, look, idea].join(' ')).not.toMatch(/OLL|\d{2}/);
    expect([21, 22, 23, 24, 25, 26, 27, 6, 7].map((n) => caseOf(`OLL ${n}`).name))
      .toEqual(['H corners', 'Pi', 'Headlights', 'T corners', 'Bowtie', 'Antisune', 'Sune', 'Fat Antisune', 'Fat Sune']);
    expect([nameOf('line'), nameOf('L'), nameOf('OLL 27'), nameOf('OLL 33'), nameOf('Jb')]).toEqual(['Line', 'L', 'Sune', 'T', 'Jb']);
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

/** With two layers at both ends. */
const wideEnds = (alg: string, begin = 'r', end = "r'") => [begin, ...alg.split(' ').slice(1, -1), end].join(' ');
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
/** Only the turns of the top. */
const tops = (id: CaseId) => first(id).split(' ').filter((turn) => turn.startsWith('U')).join(' ');
const isSameBackwards = (id: CaseId) => first(id).split(' ').reverse().join(' ') === first(id);

/** Every idea that compares an algorithm with another one, with itself, or with where the pieces go. This checks what it claims. */
const CLAIMS: Partial<Record<CaseId, () => boolean>> = {
  F: () => run(first('F')) === run(`R' U' F' ${first('T')} F U R`),
  Ga: () => tops('Ga') === "U U U' U' U' U",
  Gb: () => tops('Gb').endsWith("U U U' U'") && first('Gb').startsWith("R' U' R U D'"),
  Gc: () => tops('Gc') === "U' U' U U U U'",
  Gd: () => tops('Gd').endsWith("U' U' U U") && first('Gd').startsWith(`${SEXY} D`),
  H: () => first('H') === 'M2 U M2 U2 M2 U M2',
  Jb: () => `${first('Jb').replace(/^R U R' F' /, '')} U' R U R' F'` === first('T'),
  Na: () => run(first('Na')) === run(`R U R' U ${first('Jb')} U' ${backwards("R U R' U")}`),
  T: () => first('T').startsWith(SEXY) && first('T').endsWith("R U R' F'"),
  Y: () => whole('Y') === `F R U' R' U' R U R' F' ${SEXY} ${SLEDGE}`,
  'OLL 2': () => first('OLL 2') === `${LINE} ${L}`,
  'OLL 3': () => first('OLL 3') === `${L} U' ${LINE}`,
  'OLL 4': () => first('OLL 4') === `${L} U ${LINE}`,
  'OLL 5': () => first('OLL 5') === wideEnds(flipped(backwards(SUNE)), "r'", 'r'),
  'OLL 6': () => first('OLL 6') === wideEnds(backwards(SUNE)),
  'OLL 7': () => first('OLL 7') === wideEnds(SUNE),
  'OLL 8': () => first('OLL 8') === wideEnds(BACK_SUNE, "r'", 'r'),
  'OLL 10': () => whole('OLL 10') === `R U R' U ${SLEDGE} R U2 R'`,
  'OLL 11': () => first('OLL 11') === `M ${SUNE} U M'`,
  'OLL 12': () => first('OLL 12') === `M' ${BACK_SUNE} U' M`,
  'OLL 13': () => run(first('OLL 13')) === run(`F ${backwards(SEXY)} R' F' R ${backwards(SEXY)}`),
  'OLL 14': () => first('OLL 14') === `R' F R U ${backwards("R' F R")} F U' F'`,
  'OLL 15': () => first('OLL 15').startsWith("r' U' r ") && first('OLL 15').endsWith(` ${backwards("r' U' r")}`),
  'OLL 16': () => first('OLL 16') === `r U r' ${SEXY} ${backwards("r U r'")}`,
  'OLL 17': () => first('OLL 17') === `R U R' U ${SLEDGE} U2 ${SLEDGE}`,
  'OLL 18': () => whole('OLL 18') === `${wideEnds(SUNE)} ${wideEnds(BACK_SUNE, "r'", 'r')}`,
  'OLL 20': () => run(first('OLL 20')) === run(`r U R' U' M2 ${backwards(SEXY)} U' M'`),
  'OLL 21': () => first('OLL 21') === "R U R' U R U' R' U R U2 R'",
  'OLL 22': () => isSameBackwards('OLL 22') && tops('OLL 22') === "U2 U' U' U2",
  'OLL 25': () => `${first('OLL 25').replace(/^F' /, '')} F'` === first('OLL 24'),
  'OLL 26': () => first('OLL 26') === backwards(SUNE),
  'OLL 27': () => first('OLL 27') === SUNE && up('OLL 27').join() === '0,0,0,0,0,0,',
  'OLL 28': () => first('OLL 28') === `r U R' U' M ${backwards(SEXY)}`,
  // The pair stays out until the last three turns, and only that one is.
  'OLL 29': () => up('OLL 29').join('') === '0'.repeat(12) && whole('OLL 29').endsWith("R U R'"),
  'OLL 31': () => first('OLL 31') === `R' U' F ${backwards(SEXY)} F' R`,
  'OLL 36': () => first('OLL 36') === otherHand(first('OLL 38')),
  'OLL 37': () => first('OLL 37') === "F R U' R' U' R U R' F'",
  'OLL 39': () => run(first('OLL 39')) === run(`L ${otherHand(LINE)} U' L'`),
  'OLL 38': () => first('OLL 38') === `R U R' U R U' R' U' ${SLEDGE}`,
  'OLL 40': () => first('OLL 40') === `R' ${LINE} U R`,
  'OLL 41': () => first('OLL 41') === `${SUNE} ${LINE}`,
  'OLL 42': () => first('OLL 42') === `${BACK_SUNE} ${LINE}`,
  'OLL 43': () => first('OLL 43') === "R' U' F' U F R",
  'OLL 46': () => first('OLL 46') === `R' U' ${SLEDGE} U R`,
  'OLL 47': () => first('OLL 47') === `R' U' ${SLEDGE} ${SLEDGE} U R`,
  'OLL 48': () => first('OLL 48') === `F ${SEXY} ${SEXY} F'`,
  'OLL 49': () => isSameBackwards('OLL 49') && tops('OLL 49') === "U' U U U'",
  'OLL 50': () => isSameBackwards('OLL 50') && tops('OLL 50') === "U U' U' U",
  'OLL 51': () => first('OLL 51') === `f ${SEXY} ${SEXY} f'`,
  'OLL 52': () => first('OLL 52').endsWith(SUNE.split(' ').slice(0, 5).join(' ')),
  'OLL 53': () => first('OLL 53') === wideEnds(flipped(first('OLL 21')), "r'", 'r'),
  'OLL 54': () => first('OLL 54') === wideEnds(first('OLL 21')),
  'OLL 55': () => up('OLL 55').includes('01') && up('OLL 55').findLastIndex((now) => now.includes('0')) < up('OLL 55').findLastIndex((now) => now.includes('1')),
  'OLL 56': () => first('OLL 56') === `${LINE} ${first('OLL 24')}`,
  'OLL 57': () => first('OLL 57') === `${SEXY} M' U R U' r'`,
};

describe('what each algorithm does', () => {
  it('is what its idea says', () => {
    for (const id of Object.keys(CLAIMS) as CaseId[]) expect(CLAIMS[id]!(), `${id}: ${caseOf(id).idea}`).toBe(true);
    // Whatever is like another one, or the same from both ends, is checked.
    for (const { id, idea } of CASES) if (casesIn(idea).length || /Same|backwards|from the back/.test(idea)) expect([id, id in CLAIMS]).toEqual([id, true]);
  });

  it('is explained only with cases that come first', () => {
    const known: CaseId[] = [];
    for (const { id } of learningOrder([])) {
      for (const other of mentions(caseOf(id))) expect(known, id).toContain(other);
      known.push(id);
    }
    expect(mentions(caseOf('Na'))).toEqual(['Jb']);
    expect(mentions(caseOf('Y'))).toEqual([]);
    expect(mentions(caseOf('Jb'))).toEqual(['T']);
    expect(mentions(caseOf('OLL 36'))).toEqual(['OLL 27']);
    expect(mentions(caseOf('OLL 56'))).toEqual(['OLL 24', 'OLL 45']);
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
      turn: 'U', see: 'Small L, back and left. Front: two on the right.', do: "F, sexy move twice, F'.",
    });
    expect(hint(recognise(start('OLL 27')))).toMatchObject({ turn: null, do: 'Sune.' });
    expect(hint(recognise(SOLVED))).toBeNull();
  });

  it('describes the cube in the solver’s hands, once the top turn before it is done', () => {
    const top = { U: 1, U2: 2, "U'": 3 };
    const EDGES_SEEN: Record<string, (state: string) => boolean> = {
      'Line, left to right.': (state) => [1, 3, 5, 7].filter((i) => state[TOP[i]] === 'D').join() === '3,5',
      'L, front and right.': (state) => [1, 3, 5, 7].filter((i) => state[TOP[i]] === 'D').join() === '5,7',
      'Dot. Any side.': (state) => [1, 3, 5, 7].every((i) => state[TOP[i]] !== 'D'),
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
