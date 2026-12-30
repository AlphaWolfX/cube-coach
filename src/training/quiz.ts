import { type Face, type Turn, CORNER_SLOTS, EDGE_SLOTS, SOLVED, applyTurn, applyTurns, formatTurns, parseTurns, toPieces } from '../cube/state';
import { COLOUR, SOLVING_HOLD, type Hold, cubeFace, heldFace, heldText } from '../cube/hold';
import { dayOf } from './days';
import { shuffled } from './random';
import type { Attempt } from './types';

/** A piece and where it belongs: slot 0 to 7 for corners and 0 to 11 for edges, as in `toPieces`. */
export interface Piece { type: 'corner' | 'edge'; home: number }

/** What the pairs part supplies. */
export interface QuizSource {
  /** The turns that solve the next pair, in cube names, and the pieces to look for meanwhile. Null when no pair is left. */
  next(state: string): { turns: string; pieces: readonly Piece[] } | null;
  /** A cube with pairs to solve. */
  start(): string;
}

/** "After these turns, where will this piece be?" The answers are places, to be tapped on the cube. */
export interface Question {
  piece: Piece;
  /** The first `ahead` of the turns, in cube names. */
  turns: readonly Turn[];
  answer: number;
  /** Places to choose from, the answer among them. */
  options: readonly number[];
}

const OPTIONS = 3;

const slotsOf = ({ type }: Piece) => (type === 'corner' ? CORNER_SLOTS : EDGE_SLOTS);

export function whereIs(state: string, { type, home }: Piece): number {
  const pieces = toPieces(state);
  return (type === 'corner' ? pieces.cp : pieces.ep).indexOf(home);
}

/** Asks only about a piece the turns move to where it can be seen: one that stays put teaches nothing. Null if there's none. */
export function ask(state: string, turns: string, pieces: readonly Piece[], ahead: number, random = Math.random): Question | null {
  const coming = parseTurns(turns).slice(0, ahead);
  const states = coming.reduce((list, turn) => [...list, applyTurn(list[list.length - 1], turn)], [state]);
  const moved = pieces.filter((piece) => {
    const end = whereIs(states[states.length - 1], piece);
    return end !== whereIs(state, piece) && isInView(piece, end);
  });
  const piece = moved[Math.floor(random() * moved.length)];
  if (!piece) return null;
  const answer = whereIs(states[states.length - 1], piece);
  // The most tempting wrong answers are where it is now and where it passes on the way.
  const passed = states.map((s) => whereIs(s, piece));
  const others = shuffled(slotsOf(piece).map((_, slot) => slot).filter((slot) => isOnTop(piece, slot)), random);
  const wrong = [...new Set([...passed, ...others])].filter((slot) => slot !== answer && isInView(piece, slot)).slice(0, OPTIONS - 1);
  return { piece, turns: coming, answer, options: shuffled([answer, ...wrong], random) };
}

/** A pair hardly ever takes more turns than this. */
const FARTHEST = 8;

/** How many turns to look ahead: one more after two right in a row, one fewer after a wrong one. */
export function turnsAhead(answers: readonly boolean[], start = 3): number {
  let ahead = start;
  let right = 0;
  for (const answer of answers) {
    right = answer ? right + 1 : 0;
    if (!answer) ahead = Math.max(1, ahead - 1);
    else if (right % 2 === 0) ahead = Math.min(FARTHEST, ahead + 1);
  }
  return ahead;
}

const facesOf = (piece: Piece, slot: number) => slotsOf(piece)[slot].map((i) => SOLVED[i] as Face);
const isOnTop = (piece: Piece, slot: number) => facesOf(piece, slot).includes(SOLVING_HOLD.up);
/** The cube on screen shows its top, front and right. */
const IN_VIEW = (['U', 'F', 'R'] as const).map((side) => cubeFace(SOLVING_HOLD, side));
const isInView = (piece: Piece, slot: number) => facesOf(piece, slot).some((face) => IN_VIEW.includes(face));

/** Such as "Front left, on top", as the solver holds it. */
export function placeText(piece: Piece, slot: number, hold: Hold = SOLVING_HOLD): string {
  const held = facesOf(piece, slot).map((face) => heldFace(hold, face));
  const words = ([['F', 'front'], ['B', 'back'], ['L', 'left'], ['R', 'right']] as const)
    .filter(([face]) => held.includes(face)).map(([, word]) => word).join(' ');
  const level = held.includes('U') ? ', on top' : held.includes('D') ? ', underneath' : '';
  return words[0].toUpperCase() + words.slice(1) + level;
}

/** As the 3D cube knows it. */
export const pieceName = (piece: Piece): string => facesOf(piece, piece.home).join('');

/** The same cube, but with this piece in another place: what an answer would look like. */
export function movedTo(state: string, piece: Piece, slot: number): string {
  const [here, there] = [whereIs(state, piece), slot].map((place) => slotsOf(piece)[place]);
  const stickers = [...state];
  here.forEach((sticker, i) => { [stickers[there[i]], stickers[sticker]] = [stickers[sticker], stickers[there[i]]]; });
  return stickers.join('');
}

/** Such as "red-green corner". White needn't be said. */
export const pieceText = (piece: Piece): string =>
  `${facesOf(piece, piece.home).filter((face) => face !== 'U').map((face) => COLOUR[face]).join('-')} ${piece.type}`;

/** Such as "After R U R', where's the red-green corner?" */
export const questionText = ({ piece, turns }: Question, hold: Hold = SOLVING_HOLD): string =>
  `After ${heldText(hold, formatTurns(turns))}, where’s the ${pieceText(piece)}?`;

export interface QuizOptions {
  source: QuizSource;
  /** How many questions, and every answer given before, oldest first, which set how far to look ahead. */
  goes: number;
  before: readonly Attempt[];
  save: (attempt: Attempt) => void;
  now?: () => number;
  today?: () => Date;
  random?: () => number;
}

/** Give up on finding a question after this many pairs without one. */
const TRIES = 50;

/**
 * Asks one question after another, all on screen: the real cube isn't needed. Show the cube in
 * `state` with the question, then do its turns on it to show the answer.
 */
export class Quiz {
  state = SOLVED;
  /** Null once it's over. */
  question: Question | null = null;
  /** The place that was tapped, until the next question. */
  chosen: number | null = null;
  readonly attempts: Attempt[] = [];

  /** The cube once this pair is in. */
  private after: string | null = null;
  private askedAt = 0;
  private readonly now: () => number;
  private readonly today: () => Date;
  private readonly random: () => number;

  constructor(private readonly options: QuizOptions) {
    this.now = options.now ?? (() => performance.now());
    this.today = options.today ?? (() => new Date());
    this.random = options.random ?? Math.random;
    this.next();
  }

  /** Whether that's where the piece will be. */
  answer(slot: number): boolean {
    const { question } = this;
    if (!question || this.chosen !== null) return false;
    this.chosen = slot;
    const ok = slot === question.answer;
    const ms = Math.round(this.now() - this.askedAt);
    const attempt: Attempt = {
      item: 'look:quiz', at: this.today().toISOString(), day: dayOf(this.today()), source: 'drill', mode: 'test', ok, helped: false,
      firstMs: ms, seeMs: ms, turnMs: 0, turns: question.turns.length, slips: 0,
    };
    this.attempts.push(attempt);
    this.options.save(attempt);
    return ok;
  }

  /** On to the next pair, on the same cube while it has any left. */
  next(): void {
    const { source, goes, before } = this.options;
    const answers = [...before.filter(({ item }) => item === 'look:quiz'), ...this.attempts].map(({ ok }) => ok);
    this.question = null;
    this.chosen = null;
    for (let i = 0; i < TRIES && this.attempts.length < goes && !this.question; i++) {
      const state: string = this.after ?? source.start();
      const pair = source.next(state);
      this.after = pair && applyTurns(state, pair.turns);
      if (!pair) continue;
      this.state = state;
      this.question = ask(state, pair.turns, pair.pieces, turnsAhead(answers), this.random);
    }
    this.askedAt = this.now();
  }
}
