import { type Face, NORMALS, type NextTurn, type Turn, type Vec, formatTurn, parseTurn } from './state';

/**
 * How the cube is held: which of its faces are up and in front.
 *
 * The cube itself always reports turns by colour, with U white, F green and
 * R red ("cube names"). People name turns by position, so with yellow up and
 * green in front, the orange side is R ("held names").
 */
export interface Hold { up: Face; front: Face }

/** White cross underneath, green in front: how the app asks for the cube to be held, for the scramble as well. */
export const SOLVING_HOLD: Hold = { up: 'D', front: 'F' };
/** White on top, green in front: every turn has the name that the cube itself gives it. */
export const WHITE_UP: Hold = { up: 'U', front: 'F' };

export const COLOUR: Record<Face, string> = {
  U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue',
};
export const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

const cross = (a: Vec, b: Vec): Vec =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const FACE_AT = new Map((Object.keys(NORMALS) as Face[]).map((face) => [NORMALS[face].map((v) => v + 0).join(), face]));
const rightOf = ({ up, front }: Hold): Face => FACE_AT.get(cross(NORMALS[up], NORMALS[front]).map((v) => v + 0).join())!;

/** The cube's face at a held position, for example the colour on the right. */
export function cubeFace(hold: Hold, held: Face): Face {
  switch (held) {
    case 'U': return hold.up;
    case 'D': return OPPOSITE[hold.up];
    case 'F': return hold.front;
    case 'B': return OPPOSITE[hold.front];
    case 'R': return rightOf(hold);
    case 'L': return OPPOSITE[rightOf(hold)];
  }
}

/** Where one of the cube's faces is while it's held this way. */
export const heldFace = (hold: Hold, face: Face): Face =>
  (['U', 'R', 'F', 'D', 'L', 'B'] as const).find((held) => cubeFace(hold, held) === face)!;

export const toHeld = (hold: Hold, turns: readonly Turn[]): Turn[] =>
  turns.map(({ face, quarters }) => ({ face: heldFace(hold, face), quarters }));

/** After turning the whole cube: x follows R, y follows U, z follows F. */
export function rotateHold(hold: Hold, axis: 'x' | 'y' | 'z', quarters: 1 | 2 | 3): Hold {
  let next = hold;
  for (let q = 0; q < quarters; q++) {
    next = axis === 'x' ? { up: next.front, front: OPPOSITE[next.up] }
      : axis === 'y' ? { up: next.up, front: rightOf(next) }
        : { up: OPPOSITE[rightOf(next)], front: next.front };
  }
  return next;
}

/** Every one of the 24 ways to hold a cube. */
export const HOLDS: readonly Hold[] = (Object.keys(NORMALS) as Face[]).flatMap((up) =>
  (Object.keys(NORMALS) as Face[]).filter((front) => front !== up && front !== OPPOSITE[up]).map((front) => ({ up, front })));

/** One token of an algorithm, such as R, U2, r', M or y. */
export interface AlgStep {
  text: string;
  /** What the cube reports, in cube names. Empty for rotations, two turns for slices. */
  turns: Turn[];
  /** How the cube is held after this step. */
  hold: Hold;
  /** For a slice: the middle layer's own turn, named by the side it goes along with. */
  middle?: Turn;
  /** For a wide turn: the side that the hand turns, the middle layer with it. The cube reports the side opposite. */
  wide?: Turn;
}

/** Wide turns and slices are an outer turn plus a rotation of the whole cube. */
const WIDE: Record<string, { face: Face; axis: 'x' | 'y' | 'z'; reverse: boolean }> = {
  r: { face: 'L', axis: 'x', reverse: false }, l: { face: 'R', axis: 'x', reverse: true },
  u: { face: 'D', axis: 'y', reverse: false }, d: { face: 'U', axis: 'y', reverse: true },
  f: { face: 'B', axis: 'z', reverse: false }, b: { face: 'F', axis: 'z', reverse: true },
};
const SLICE: Record<string, { along: Face; turns: [Face, 1 | 3][]; axis: 'x' | 'y' | 'z'; reverse: boolean }> = {
  M: { along: 'L', turns: [['R', 1], ['L', 3]], axis: 'x', reverse: true },
  E: { along: 'D', turns: [['U', 1], ['D', 3]], axis: 'y', reverse: true },
  S: { along: 'F', turns: [['F', 3], ['B', 1]], axis: 'z', reverse: false },
};

const times = (a: number, b: number) => ((a * b) % 4) as 1 | 2 | 3;

/** Reads an algorithm as a person would do it, starting from a given hold. Brackets are ignored. */
export function readAlg(alg: string, hold: Hold): AlgStep[] {
  let now = hold;
  return alg.replace(/[()[\]]/g, ' ').trim().split(/\s+/).filter(Boolean).map((text) => {
    const match = /^([URFDLBurfdlbMESxyz])(w?)(2'?|')?$/.exec(text);
    if (!match) throw new Error(`Not a turn: "${text}"`);
    const name = match[2] ? match[1].toLowerCase() : match[1];
    const quarters = match[3]?.startsWith('2') ? 2 : match[3] ? 3 : 1;
    const turn = (held: Face, q: number): Turn => ({ face: cubeFace(now, held), quarters: times(q, quarters) });
    let turns: Turn[] = [];
    let middle: Turn | undefined;
    let wide: Turn | undefined;
    if (/[xyz]/.test(name)) {
      now = rotateHold(now, name as 'x', quarters);
    } else if (WIDE[name]) {
      const { face, axis, reverse } = WIDE[name];
      turns = [turn(face, 1)];
      wide = { face: OPPOSITE[turns[0].face], quarters: turns[0].quarters };
      now = rotateHold(now, axis, times(reverse ? 3 : 1, quarters));
    } else if (SLICE[name]) {
      const slice = SLICE[name];
      turns = slice.turns.map(([face, q]) => turn(face, q));
      middle = turn(slice.along, 1);
      now = rotateHold(now, slice.axis, times(slice.reverse ? 3 : 1, quarters));
    } else {
      turns = [turn(name as Face, 1)];
    }
    return { text, turns, hold: now, ...(middle && { middle }), ...(wide && { wide }) };
  });
}

/**
 * Whether a side that the cube reported was the one that stayed in a turn of two layers: the hold went from `before` to
 * `after` the way it does in such a turn. Asked in the cube's own sides, so it holds whichever way the room is taken to be.
 */
export const wasWide = ({ face, quarters }: Turn, before: Hold, after: Hold): boolean =>
  quarters !== 2 && Object.keys(WIDE).some((name) => ['', "'"].some((way) => {
    const [step] = readAlg(name + way, before);
    return step.turns[0].face === face && step.turns[0].quarters === quarters && step.hold.up === after.up && step.hold.front === after.front;
  }));

/** An algorithm as the turns the cube will report, in cube names. */
export const algTurns = (alg: string, hold: Hold): Turn[] => readAlg(alg, hold).flatMap((step) => step.turns);

export const heldText = (hold: Hold, cubeTurns: string): string =>
  toHeld(hold, cubeTurns.trim().split(/\s+/).filter(Boolean).map(parseTurn)).map(formatTurn).join(' ');

/**
 * The turn of the middle layer that's due, if that's all that's left of a slice: after half of an M2 it's an M. `ahead`
 * is what the cube still has to report. Null once only one of its two sides is to be turned, or if it's no slice.
 */
export function middleOf({ middle, wide }: Pick<AlgStep, 'middle' | 'wide'>, ahead: readonly Turn[]): NextTurn | null {
  // Two layers in one hand: what's left of it is as much as the side opposite still has to report.
  if (wide) return ahead[0]?.face === OPPOSITE[wide.face] ? { face: wide.face, quarters: ahead[0].quarters, wide: true } : null;
  if (!middle) return null;
  const [own, other] = [middle.face, OPPOSITE[middle.face]].map((face) => ahead.slice(0, 2).find((turn) => turn.face === face));
  return own && other && (own.quarters + other.quarters) % 4 === 0 ? { face: own.face, quarters: times(3, own.quarters), middle: true } : null;
}

/** A turn of two layers as someone holding the cube like this writes it: `f` for the front and the layer behind it. */
export const wideText = (hold: Hold, { face, quarters }: Turn): string => heldFace(hold, face).toLowerCase() + ['', '', '2', "'"][quarters];

/** A turn of the middle layer as someone holding the cube like this writes it. */
export function middleText(hold: Hold, { face, quarters }: Turn): string {
  for (const [name, { along }] of Object.entries(SLICE)) {
    const side = cubeFace(hold, along);
    if (side === face || side === OPPOSITE[face]) return name + ['', '', '2', "'"][side === face ? quarters : times(3, quarters)];
  }
  throw new Error(`No layer between ${face} and the side opposite`);
}
