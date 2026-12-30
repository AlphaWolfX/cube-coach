import { describe, expect, it } from 'vitest';
import { type Hold, OPPOSITE, SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { type Face, SOLVED, applyTurn, applyTurns } from '../src/cube/state';
import {
  CASES, type CaseId, OLL, PLL, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf, couldBe, does, follow, hint, learningOrder,
  matchAlg, mentions, nextToLearn, readyState, recipe, recognise, related, secondsSaved, swaps, twoLook, twoSides,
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
const NUMBER: Record<string, number> = { one: 1, two: 2, four: 4 };

const SHAPES: Record<string, string> = {
  'Small lightning': '.Y./YY./Y..', Fish: 'YY./YY./..Y', 'Small fish': '.Y./YY./..Y', Awkward: '.YY/YY./..Y', P: 'YYY/YY./...',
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
  if ((match = /^(front|back) edge yellow$/.exec(phrase))) return top[match[1] === 'front' ? 7 : 1] === 'Y';
  if (phrase.startsWith('no yellow ')) return total(sideIn(phrase)) === 0;
  if ((match = /^(one|two) yellows? in front( and on the right)?$/.exec(phrase))) {
    const amount = NUMBER[match[1]];
    return total('F') === amount && (!match[2] || total('R') === amount);
  }
  if (phrase.startsWith('two yellow corners ')) return corners.length === 2 && at(sideIn(phrase)).every((i) => top[i] === 'Y');
  if (phrase.startsWith('two yellows ')) return total(sideIn(phrase)) === 2;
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
    case 'opposite colour between': return ALL.every((name) => side(state, name)[1] === OPPOSITE[side(state, name)[0] as Face]);
    case 'front and right edges swapped': return side(state, 'F')[1] === homeOf('R') && side(state, 'R')[1] === homeOf('F');
    case 'No headlights': return !kinds.includes('headlights') && !kinds.includes('bar');
    case 'Nothing matches on any side': return kinds.every((k) => k === 'nothing');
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
    case 'Each front corner matches the edge on the next side':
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
      const ways = new Set(fits.map(({ state }) => sight(state))).size;
      return ways > 1 ? [`${c.id}: ${c.look} Fits held ${ways} ways`] : [];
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

/** Every `idea` makes a claim. This checks each of them. */
const IDEAS: Partial<Record<CaseId, () => boolean>> = {
  'OLL 1': () => whole('OLL 1').endsWith(`${SLEDGE} U2 ${SLEDGE}`) && whole('OLL 17').endsWith(`${SLEDGE} U2 ${SLEDGE}`),
  'OLL 2': () => first('OLL 2') === `F ${SEXY} S ${SEXY} f'` && run("F' f") === run('S') && run(`${LINE} ${L}`) === run(first('OLL 2')),
  'OLL 3': () => first('OLL 3') === `${L} U' ${LINE}`,
  'OLL 4': () => first('OLL 4') === `${L} U ${LINE}`,
  'OLL 5': () => first('OLL 5') === backwards(first('OLL 8')),
  'OLL 6': () => first('OLL 6') === backwards(first('OLL 7')),
  'OLL 7': () => first('OLL 7') === SUNE.replace(/^R/, 'r').replace(/R'$/, "r'"),
  'OLL 8': () => first('OLL 8') === flipped(first('OLL 7')),
  'OLL 9': () => whole('OLL 9') === `${SEXY} R' F R ${SEXY} F'`,
  'OLL 10': () => whole('OLL 10') === `R U R' U ${SLEDGE} R U2 R'`,
  'OLL 11': () => first('OLL 11') === `M ${SUNE} U M'`,
  'OLL 12': () => first('OLL 12') === flipped(first('OLL 11')),
  'OLL 13': () => run(first('OLL 13')) === run(backwards(first('OLL 9'))),
  'OLL 14': () => out('OLL 14').join() === '3,3,3,' && whole('OLL 14').startsWith("R' F R ") && whole('OLL 14').endsWith(" F U' F'"),
  'OLL 15': () => first('OLL 15') === flipped(first('OLL 16')),
  'OLL 16': () => first('OLL 16') === `r U r' ${SEXY} r U' r'`,
  'OLL 17': () => whole('OLL 17') === `R U R' U ${SLEDGE} U2 ${SLEDGE}`,
  'OLL 18': () => whole('OLL 18') === `${first('OLL 7')} ${first('OLL 8')}`,
  'OLL 19': () => first('OLL 19') === `M U ${SEXY} M' ${SLEDGE}`,
  'OLL 20': () => first('OLL 20').startsWith(first('OLL 28').replace(' M ', ' M2 ')),
  'OLL 21': () => first('OLL 21') === `R U R' U R U' R' U R U2 R'`,
  'OLL 22': () => first('OLL 22').split(' ').reverse().join(' ') === first('OLL 22'),
  // In the top layer, R D R' changes the back-right corner and nothing else.
  'OLL 23': () => first('OLL 23') === "R2 D R' U2 R D' R' U2 R'"
    && [...TOP, ...Object.values(SIDES).flat()].every((i) => run("R D R'")[i] === SOLVED[i] || [TOP[2], SIDES.R[2], SIDES.B[0]].includes(i)),
  'OLL 24': () => first('OLL 24').replaceAll('r', 'R') === `${SEXY} ${SLEDGE}`,
  'OLL 25': () => `${first('OLL 25').replace(/^F' /, '')} F'` === first('OLL 24'),
  'OLL 26': () => first('OLL 26') === backwards(SUNE),
  'OLL 27': () => first('OLL 27') === SUNE && [1, 2, 3].every((pair) => !out('OLL 27').join().includes(`${pair}`)),
  'OLL 28': () => run(first('OLL 28')) === run(`r U R' U' M ${backwards(SEXY)}`) && run("r M") === run('R'),
  'OLL 29': () => out('OLL 29').join() === '0,0,0,' && whole('OLL 29').endsWith("R U R'"),
  'OLL 31': () => first('OLL 31') === `R' U' F ${backwards(SEXY)} F' R`,
  'OLL 32': () => run(first('OLL 32')) === run(`S ${SEXY} ${SLEDGE} S'`),
  'OLL 33': () => whole('Y').endsWith(first('OLL 33')) && out('OLL 33').join() === '0,',
  'OLL 35': () => whole('OLL 35') === `R U2 R' ${SLEDGE} R U2 R'`,
  'OLL 36': () => first('OLL 36') === otherHand(first('OLL 38')),
  'OLL 37': () => whole('Y').startsWith(first('OLL 37')),
  'OLL 38': () => first('OLL 38').startsWith("R U R' U ") && first('OLL 38').endsWith(SLEDGE),
  'OLL 39': () => first('OLL 39') === otherHand(first('OLL 40')),
  'OLL 40': () => first('OLL 40') === `R' ${LINE} U R`,
  'OLL 41': () => first('OLL 41') === `${SUNE} ${LINE}`,
  'OLL 42': () => first('OLL 42') === `${BACK_SUNE} ${LINE}`,
  'OLL 43': () => solves(otherHand(first('OLL 44'))) === 'OLL 43',
  'OLL 44': () => first('OLL 44') === L,
  'OLL 45': () => first('OLL 45') === LINE,
  'OLL 46': () => first('OLL 46') === `R' U' ${SLEDGE} U R`,
  'OLL 47': () => first('OLL 47') === `R' U' ${SLEDGE} ${SLEDGE} U R`,
  'OLL 48': () => first('OLL 48') === `F ${SEXY} ${SEXY} F'`,
  'OLL 49': () => first('OLL 49') === flipped(first('OLL 50')),
  'OLL 50': () => first('OLL 50').split(' ').reverse().join(' ') === first('OLL 50'),
  'OLL 51': () => first('OLL 51') === `f ${SEXY} ${SEXY} f'`,
  'OLL 52': () => out('OLL 52').join() === '01,01,01,01,' && /^R' .* R$/.test(whole('OLL 52')),
  'OLL 53': () => first('OLL 53') === flipped(first('OLL 54')),
  'OLL 54': () => first('OLL 54').replaceAll('r', 'R') === first('OLL 21'),
  'OLL 55': () => out('OLL 55').join() === '0,1,1,',
  'OLL 56': () => first('OLL 56') === `${LINE} ${first('OLL 24')}`,
  'OLL 57': () => run(first('OLL 57')) === run(`${SEXY} M' ${backwards(SEXY)} M`),
  // One corner out (R U R'), the next one over (D2), the first one back (R U' R'), all inside x R2 D2 and R2 x'.
  Ab: () => run(first('Ab')) === run("x R2 D2 R U R' D2 R U' R' R2 x'") && first('OLL 23').includes("D R' U2 R D' R'"),
  Aa: () => run(first('Aa')) === run(backwards("x R2 D2 R U R' D2 R U' R' R2 x'").replace(/^x' /, 'x ').replace(/ x'?$/, " x'")),
  E: () => whole('E') === "x' R U' R' D R U R' D' R U R' D R U' R' D' x",
  F: () => run(first('F')) === run(`R' U' F' ${first('T')} F U R`),
  Ga: () => first('Ga') === flipped(first('Gc')),
  Gb: () => run(first('Gb')) === run(backwards(first('Ga'))),
  Gd: () => run(first('Gd')) === run(backwards(first('Gc'))),
  H: () => {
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
  Ja: () => solves(otherHand(first('Jb'))) === 'Ja',
  Jb: () => `${first('Jb').replace(/^R U R' F' /, '')} U' R U R' F'` === first('T'),
  Na: () => run(first('Na')) === run(`R U R' U ${first('Jb')} U' ${backwards("R U R' U")}`),
  Nb: () => solves(otherHand(first('Na'))) === 'Nb',
  Rb: () => whole('Rb').includes(` R' F ${SEXY} R' F' `),
  Ra: () => solves(otherHand(first('Rb'))) === 'Ra',
  T: () => first('T').startsWith(SEXY) && out('T')[0] === '0' && out('T').at(-1) === '',
  Ua: () => first('Ua') === first('Ub').replaceAll("U'", 'u').replaceAll(/U(?!2)/g, "U'").replaceAll('u', 'U'),
  Ub: () => swaps(caseOf('Ub').algs[0]).edges[0].join() === '0,3,1' && first('Ub').startsWith("M2 U'"),
  // From the same hold, the other algorithm is ready when the front and left edges have to swap.
  Z: () => {
    const other = readyState(caseOf('Z'), caseOf('Z').algs[1]);
    return first('Z').startsWith("M' U'") && caseOf('Z').algs[1].text === first('Z').replaceAll("U'", 'U')
      && pllPhrase('The front edge belongs on the right', readyState(caseOf('Z'))) && pllPhrase('The front edge belongs on the left', other);
  },
  Y: () => whole('Y') === `F R U' R' U' R U R' F' ${SEXY} ${SLEDGE}`,
};

describe('what each algorithm does', () => {
  it('only claims what’s true', () => {
    for (const c of CASES) {
      if (!c.idea) continue;
      expect(IDEAS[c.id], `${c.id}: ${c.idea}`).toBeDefined();
      expect(IDEAS[c.id]!(), `${c.id}: ${c.idea}`).toBe(true);
    }
  });

  it('is explained only with cases that come first', () => {
    const known: CaseId[] = [];
    for (const { id } of learningOrder([])) {
      if (!TWO_LOOK_OLL.includes(id) && !TWO_LOOK_PLL.includes(id)) for (const other of mentions(caseOf(id))) expect(known, id).toContain(other);
      known.push(id);
    }
    expect(mentions(caseOf('OLL 36'))).toEqual(['OLL 38']);
    expect(mentions(caseOf('OLL 49'))).toEqual(['OLL 50']);
    expect(mentions(caseOf('Na'))).toEqual(['Jb']);
    expect(mentions(caseOf('Y'))).toEqual([]);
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
    expect(out('OLL 53')[0]).toBe('01');
  });

  it('can be said in a few words', () => {
    expect(recipe(caseOf('OLL 33').algs[0])).toBe('Sexy move, sledgehammer');
    expect(recipe(caseOf('OLL 48').algs[0])).toBe("F, sexy move twice, F'");
    expect(hint(recognise(turnTop(start('OLL 48'), 3)))).toEqual({
      see: 'Small L, back edge yellow, headlights on the left, no bar.', do: "U, then F, sexy move twice, F'.",
    });
    expect(hint(recognise(turnTop(start('OLL 27'), 2)))?.do).toBe('U2, then Sune.');
    expect(hint(recognise(SOLVED))).toBeNull();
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
        else if (see.endsWith('opposite colours.')) expect(OPPOSITE[a]).toBe(b);
        else if (see.endsWith('neighbouring colours.')) expect([a, OPPOSITE[a]]).not.toContain(b);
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
      for (const { alg, before, name, then } of looks) {
        if (!['line', 'L', 'dot'].includes(name)) expect(c.step === 'oll' ? oll : TWO_LOOK_PLL).toContain(name);
        state = algTurns(alg.text, hold).reduce(applyTurn, turnTop(state, before));
        expect(state).toBe(then);
      }
      const end = recognise(state);
      expect(end.step === 'done' || (c.step === 'oll' && end.step === 'pll'), c.id).toBe(true);
    }
  });

  it('looks at the edges first, then the corners, and the other way round for PLL', () => {
    expect(twoLook(start('OLL 33')).map((look) => look.name)).toEqual(['line', 'OLL 24']);
    expect(twoLook(start('OLL 35')).map((look) => look.name)).toEqual(['L', 'OLL 27']);
    expect(twoLook(start('Jb')).map((look) => look.name)).toEqual(['T', 'Ua']);
    expect(twoLook(start('E')).map((look) => look.name)[0]).toBe('Y');
    expect(twoLook(SOLVED)).toEqual([]);
  });
});

describe('what to learn next', () => {
  const order = learningOrder();
  const ids = order.map((pick) => pick.id);

  it('puts 2-look first, then the halves of Y, then the common PLLs', () => {
    expect(ids.slice(0, 6)).toEqual(['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    expect(ids.slice(6, 8)).toEqual(['OLL 33', 'OLL 37']);
    const common = PLL.filter((c) => c.chance === 4 && !TWO_LOOK_PLL.includes(c.id)).map((c) => c.id);
    expect(new Set(ids.slice(8, 8 + common.length))).toEqual(new Set(common));
    expect(new Set([...ids, ...TWO_LOOK_OLL]).size).toBe(78);
    expect(ids.length).toBe(78 - TWO_LOOK_OLL.length);
  });

  it('puts the 2-look PLLs in the order they’re needed', () => {
    const uses: Partial<Record<CaseId, number>> = {};
    for (const c of PLL) for (const { name } of twoLook(readyState(c))) uses[name as CaseId] = (uses[name as CaseId] ?? 0) + c.chance;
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
    const next = nextToLearn(known)!;
    const twin = nextToLearn(new Set([...known, next.id]))!;
    expect([next.id, twin.id].sort()).toEqual(['Aa', 'Ab']);
    expect(['Aa', 'Ab']).not.toContain(nextToLearn(known, new Set([next.id]))!.id);
    expect(nextToLearn(new Set(CASES.map((c) => c.id)))).toBeNull();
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
