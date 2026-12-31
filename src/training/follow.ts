import { type Face, type Turn, applyTurn, formatTurns, invertTurn } from '../cube/state';
import { heldText } from '../cube/hold';
import { type Line, SIDES, TOP, after, heldName, isWhole, left, linesFrom, stepAt, withoutTop } from './lines';
import { type Route, add, axisOf, begins, quarterCount, turnCount, turnsOf } from './route';
import { type Coach, type Goal, type ItemId, type Mistake, isLastLayer } from './types';

/** One of the coach's ways, as it goes from where the cube is. */
export interface ShownWay {
  /** Its place in the coach's list. */
  alg: number;
  /** Quarter turns of the top before it. */
  top: number;
  /** The side that faces the solver when it begins. */
  front: Face;
  /** Quarter turns done of it, those of the top included. */
  done: number;
  /** The cube it starts from. */
  from: string;
}

/** The solver's own way may be this many turns longer than ours. More isn't one way any longer. */
const DETOUR = 5;

export interface Verdict {
  ok: boolean;
  slips: number;
  mistake?: Mistake;
  /** It worked, with turns that aren't on the list (held names). */
  own?: string;
  /** Doing the same turns once more reaches the goal. */
  again?: Route;
}

/**
 * Compares the turns of one go with every way that's right. It leaves judging to the goal: turns
 * that fit none of the ways may still be the solver's own, so they only count as wrong if they're
 * taken back or lead nowhere.
 */
export class Follower {
  private lines: readonly Line[] = [];
  /** The way being followed, and the turns since it began. */
  private line: Line | null = null;
  private done: Route = [];
  /** Every turn of this go. */
  private all: Route = [];
  /** Set while the turns fit none of the ways: where they left, and how often one was taken back since. */
  private off: { mistake?: Mistake; undone: number; at: number } | null = null;
  /** The last turn, unless it took back the one before. */
  private previous: Turn | null = null;
  private slips = 0;
  private mistake: Mistake | undefined;
  private state: string;
  /** Where the ways start. */
  private from = '';
  /** One algorithm was finished without reaching the goal, and then another was started. */
  private second = false;

  /** `front`: the side that faces the solver, if it matters. Of all the ways, it's best to show one that begins like that. */
  constructor(
    private readonly item: ItemId, private readonly coach: Coach, private readonly start: string, private readonly goal: Goal, private readonly front?: Face,
  ) {
    this.state = start;
    this.lookFrom(start);
  }

  /** Whether there are any turns to show. */
  get knowsAWay(): boolean { return this.line !== null; }
  get isOff(): boolean { return this.off !== null; }

  /** What's left to do, starting with taking back what doesn't fit. */
  get ahead(): Turn[] {
    const turns = this.line ? left(this.line, this.done) : [];
    // The side opposite the one that's due was turned: taking that back comes first, though either would do.
    const isSecond = this.off && turns.length > 1 && turns[1].face === this.previous?.face && axisOf(turns[0].face) === axisOf(turns[1].face);
    return isSecond ? [turns[1], turns[0], ...turns.slice(2)] : turns;
  }

  /** How many quarter turns have to be taken back before it's on its way again. */
  get astray(): number { return this.off ? Math.abs(quarterCount(this.done) - this.off.at) : 0; }

  /** Which way is being followed, and how far along it is, or was before a wrong turn. */
  get way(): ShownWay | null {
    const { line, off } = this;
    return line && { alg: line.alg, top: line.top, front: SIDES[line.angle].front, done: off?.at ?? quarterCount(this.done), from: this.from };
  }

  /** The step of the algorithm that's due, and how many came before it. */
  get due(): { step: number; text: string } | null {
    const due = this.line && !this.off ? stepAt(this.line, this.done) : null;
    return due && { step: due.step, text: due.text };
  }

  /** Starts over from where the cube is now, if the coach knows a way on. */
  lookFrom(state: string): boolean {
    const lines = linesFrom(state, this.coach.solutions(this.item, state), this.goal);
    if (!lines.length) return false;
    [this.lines, this.line, this.done, this.off, this.from] = [lines, this.best(lines), [], null, state];
    return true;
  }

  follow(turn: Turn): void {
    const undone = this.previous?.face === turn.face && this.previous.quarters === invertTurn(turn).quarters;
    const before = this.done;
    // The first two layers were whole again, and now they aren't. Lining up the top doesn't count.
    if (turn.face !== TOP && withoutTop(this.all).length && this.coach.over?.(this.state)) this.second = true;
    this.state = applyTurn(this.state, turn);
    this.done = add(before, turn);
    this.all = add(this.all, turn);
    this.previous = undone ? null : turn;

    const fitting = this.lines.filter(({ route }) => begins(this.done, route));
    if (fitting.length) {
      if (this.off) {
        this.slips++;
        this.mistake ??= this.off.mistake;
        this.off = null;
        // Trying the top one way and then the other is still looking.
      } else if (undone && withoutTop(before).length) this.slips++;
      if (!this.line || !fitting.includes(this.line)) this.line = this.best(fitting);
    } else if (!this.off) this.off = { mistake: this.wrongTurn(turn, before), undone: 0, at: quarterCount(before) };
    else if (undone) this.off.undone++;
  }

  private best = (lines: readonly Line[]): Line => lines.find(({ alg, angle }) => alg === lines[0].alg && SIDES[angle].front === this.front) ?? lines[0];

  /** Looks back over the go once it's over. `reached`: the goal was. `helped`: turns were shown. */
  judge(reached: boolean, helped: boolean, state: string): Verdict {
    const { slips, mistake, off } = this;
    if (!reached) {
      const found = this.wholeAlgorithm() ?? off?.mistake ?? mistake;
      const isOther = found?.kind === 'twin' || found?.kind === 'other';
      const again = isOther && this.goal(after(state, this.all)) ? this.all : undefined;
      return { ok: false, slips, mistake: found, again };
    }
    if (!off || helped) return { ok: true, slips, mistake };
    const all = slips + off.undone;
    if (!this.line) return { ok: true, slips: all, mistake };
    // Any turns that reach the goal are right, but two algorithms where one would do say nothing about knowing that one.
    const [used, turns] = [turnCount(this.all), turnCount(this.line.route)];
    if (used > turns + DETOUR || (this.second && used >= turns)) return { ok: true, slips: all, mistake: { kind: 'long', turns } };
    return { ok: true, slips: all, mistake, ...(isLastLayer(this.item) && { own: this.ownWay() }) };
  }

  private wrongTurn(turn: Turn, before: Route): Mistake | undefined {
    const due = this.line && isLastLayer(this.item) ? stepAt(this.line, before) : null;
    return due ? { kind: 'turn', step: due.step, due: due.text, did: heldName(turn, due.hold) } : undefined;
  }

  /** A whole algorithm was done, but it was another case's, or it was started from the wrong side. */
  private wholeAlgorithm(): Mistake | undefined {
    if (!isLastLayer(this.item) || !this.off) return undefined;
    const isOne = (item: ItemId) => isWhole(this.all, this.coach.solutions(item, this.start));
    if (isOne(this.item)) return { kind: 'angle' };
    const other = this.coach.whose?.(turnsOf(withoutTop(this.all)));
    if (other && other.item !== this.item) return { kind: 'other', ...other };
    const twin = this.coach.twin?.(this.item);
    return twin && isOne(twin) ? { kind: 'twin' } : undefined;
  }

  /** The solver's own algorithm as it's best held: with as few turns at the back and left as possible. */
  private ownWay(): string {
    const turns = formatTurns(turnsOf(withoutTop(this.all)));
    const awkward = (text: string) => [...text].reduce((sum, c) => sum + (c === 'B' ? 3 : c === 'L' ? 2 : c === 'F' ? 1 : 0), 0);
    return SIDES.map((hold) => heldText(hold, turns)).toSorted((a, b) => awkward(a) - awkward(b))[0];
  }
}
