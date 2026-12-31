/**
 * Decides what the cube looks like at any moment: turns, tilt, camera, which pieces are lit, and the
 * arrow for the next turn. Pure: it's told the time and never touches the page.
 *
 * Commands return whether anything changed, so the view can stay asleep when nothing did.
 */
import type { Hold } from '../cube/hold';
import { type Face, NORMALS, type NextTurn, type Turn, type Vec, placeAfter } from '../cube/state';
import {
  type Band, type Look, type Placed, READABLE, USUAL_LOOK, arrowBand, clearerSide, facing, fromBehind, furtherLooks, holdTurn, lookAngle, lookTurn, marksSeen,
  nearestHold, peekLook, placedStickers, readable,
} from './look';
import { Motion, axisOf, axisVector, glide, settle } from './motion';
import type { Ghost, Path, Picture } from './painter';
import { PIECES, type Sticker, pieceIndex, posesOf, stickersOf } from './pieces';
import { DEGREE, type Quat, STILL, angleBetween, around, dot, invert, multiply, rotate } from './quat';

/** A piece, and the place it goes to. That's named by its sides too, each in the place of the piece's side that gets there. */
export interface Goal {
  piece: string;
  place: string;
  /** The place goes along when this side turns. */
  rides?: Face;
  /** The piece stays where it is, and white brings the place here. */
  comesTo?: string;
}

/** Which stickers keep their colour. */
export interface Highlight {
  /** By name, such as UB for the white-blue edge or U for the white centre. Left out: all of them. */
  pieces?: readonly string[];
  /** Only stickers of this side's colour, such as D for yellow. */
  colour?: Face;
  /** These keep some of their colour: they belong to it, but it's about the others now. */
  quiet?: readonly string[];
  /** Single stickers that keep all of it, whatever else is said: the side of a piece, both by name. */
  stickers?: readonly { piece: string; side: Face }[];
  /** Where pieces go. */
  goals?: readonly Goal[];
  /** The ways of all of them come first, on top, as in the usual picture of a case. Only then there's an arrow for the turn. */
  asPicture?: boolean;
  /** What happens to the rest. Ghosts let you see pieces behind them. */
  others?: 'black' | 'ghost';
}

export interface DirectorOptions {
  hold?: Hold;
  look?: Look;
  /** For people who asked their phone for less movement: turns stay, swings and nudges go. */
  calm?: boolean;
}

const LIGHT_MS = 180;
const LOOK_MS = 320;
const PEEK_MS = 460;
const PEEK_STAY_MS = 1_200;
const SPRING_MS = 350;
/** More pieces than this in colour are a picture of the whole, not marks to find. */
const FEW = 3;
/** It only goes round or below once the hands have been still this long, so nothing swings in the middle of an algorithm. */
const FAR_CALM_MS = 600;
/** After the real cube was tilted, it's looked at anew once that has stopped for this long. */
const TILT_CALM_MS = 350;
const TILT = 8 * DEGREE;
/** A usual side has to show a mark this much more clearly to go back to it, so a cube held at the edge of that doesn't swing to and fro. */
const FAR_MARGIN = 0.08;
const GHOST = 0.13;
const QUIET = 0.35;

/** The way of a piece shows once everything else has come to rest, and grows from there. */
const PATH_WAIT_MS = 260;
const PATH_MS = 520;
/** The second one comes after the first. */
const PATH_NEXT_MS = 300;
const PATH_OUT_MS = 120;
/** With a whole case they come faster, and stay long enough to be seen as one picture. */
const PICTURE_NEXT_MS = 170;
const PICTURE_MS = 2_400;
const TRADE_FROM = 0.3;
/** It stays on the same stickers unless others show clearly better. */
const PATH_STAY = 0.3;

/** The next turn's layer leans this far, in quarter turns, this often, and then rests. */
const NUDGE = 12 / 90;
const NUDGE_EVERY_MS = 1_600;
const NUDGE_MS = 760;
const NUDGES = 4;
const NUDGE_WAIT_MS = 350;

interface Glide<T> { from: T; to: T; start: number; ms: number; ease: (p: number) => number }
const progress = ({ start, ms }: { start: number; ms: number }, now: number) => (ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - start) / ms)));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const ZERO: Look = { turn: 0, height: 0 };

const isSame = (a: Vec, b: Vec) => a.every((v, k) => v === b[k]);
const placesOf = (goals: readonly Goal[]) => goals.map(({ piece, place, comesTo = '' }) => `${piece} ${place} ${comesTo}`).join();

interface Lights { stickers: Float32Array; focus: number; solid: number; /** How much of the places is there. */ goals: number }

/** From 0 for black to 1 for each sticker, three to a piece in the order of its own directions. */
function lightsFor(highlight: Highlight | null): Lights {
  const stickers = new Float32Array(PIECES.length * 3).fill(1);
  const { pieces, colour, quiet, stickers: single = [], others } = highlight ?? {};
  const goals = highlight?.goals?.length ? 1 : 0;
  if (!pieces && !colour) return { stickers, focus: 0, solid: 1, goals };
  const wanted = pieces && new Set(pieces.map(pieceIndex));
  const lesser = new Set(quiet?.map(pieceIndex));
  PIECES.forEach(({ sides }, i) => {
    const light = !wanted || wanted.has(i) ? 1 : lesser.has(i) ? QUIET : 0;
    sides.forEach((side, axis) => { stickers[i * 3 + axis] = side && (!colour || side === colour) ? light : 0; });
  });
  for (const { piece, side } of single) {
    const i = pieceIndex(piece);
    stickers[i * 3 + PIECES[i].sides.indexOf(side)] = 1;
  }
  return { stickers, focus: 1, solid: others === 'ghost' ? GHOST : 1, goals };
}

/** What the picture may expect of the hands without showing it. */
export interface Unshown { turn?: NextTurn | null; likely?: boolean }

export class Director {
  private readonly motion = new Motion();
  private readonly calm: boolean;
  private look: Look;
  /** The look it was given. It's seen from there, or from its mirror on the other side, unless a mark is hidden from both. */
  private home: Look;
  private lookGlide: Glide<Look> | null = null;
  /** What's kept in view by itself. */
  private kept: { pieces: readonly string[]; colour?: Face } | null = null;
  /** Which marks these are, whatever turns take them along. */
  private marked = '';
  /** Looking from further round or from below, because a mark is hidden from both usual sides. With a turn due, only until then. */
  private far: { marked: string; arrive: number; until: number | null } | null = null;
  /** The marks that had their moment while a turn was due. The arrow for it is read from a usual side. */
  private had: string | null = null;
  private backAt = -Infinity;
  private calmAt = -Infinity;
  /** When to see again where to look from. */
  private aimAt: number | null = null;
  private aimedFor: Quat = STILL;
  private tiltedTo: Quat = STILL;
  /** Added to the camera while dragging or peeking. */
  private aside: Look = ZERO;
  private asideGlide: Glide<Look> | null = null;
  private dragged = false;
  private peeking: { until: number; back: () => void } | null = null;

  private lights = lightsFor(null);
  private lightsGlide: Glide<Lights> | null = null;
  private highlighted = 'null';
  /** What tells a case, if it isn't all in one colour. It's looked at from where that shows. */
  private telling: NonNullable<Highlight['stickers']> = [];
  private hasStickers = false;
  /** Where they are by now: a white turn takes some of them along. They stay while they fade away. */
  private goals: readonly Goal[] = [];
  private hasGoals = false;
  private isPicture = false;
  private paths: { sticker: number; path: Path }[] = [];
  private pathsFrom = 0;
  private pathsGone: number | null = null;

  private next: { turn: NextTurn; wrong: boolean; since: number } | null = null;
  private band: Band | null = null;
  private rear = false;
  private wakeAt: number | null = null;

  constructor({ hold, look = USUAL_LOOK, calm = false }: DirectorOptions = {}) {
    this.look = this.home = look;
    this.calm = calm;
    if (hold) this.motion.holdAt(holdTurn(hold), true);
  }

  get state(): string { return this.motion.state; }

  /** Which sides are up and in front, or will be in a moment. Leaves out any drag or peek. */
  get heldAs(): Hold { return nearestHold(this.motion.goal); }

  show(state: string): boolean {
    const changed = this.motion.show(state);
    if (changed && this.kept) this.aimAt = 0;
    return changed;
  }

  turn(turn: Turn, now: number, ms?: number): boolean {
    this.motion.turn(turn, now, ms);
    this.next = null;
    this.isPicture = false;
    this.goals = this.goals.map((goal) => (goal.rides === turn.face ? { ...goal, place: placeAfter(goal.place, turn) } : goal));
    this.pathsFrom = now + PATH_WAIT_MS;
    if (this.far) this.far.until = null;
    this.calmAt = now + FAR_CALM_MS;
    // It may have brought a mark into view, or taken one out of it.
    this.aim(now);
    return true;
  }

  setTurn(face: Face, amount: number, now: number): boolean {
    this.motion.setTurn(face, amount, now);
    return true;
  }

  hold(orientation: Quat, now: number): boolean {
    const changed = this.motion.follow(orientation, now);
    // Tilting the real cube may show a mark by itself, or hide it. Not while it's still on its way: but a hand is never quite still.
    if (changed && this.kept) {
      const goal = this.motion.goal;
      if (angleBetween(goal, this.aimedFor) > TILT && (this.aimAt === null || angleBetween(goal, this.tiltedTo) > TILT / 4)) {
        this.aimAt = now + TILT_CALM_MS;
        this.tiltedTo = goal;
      }
    }
    return changed;
  }

  setHold(hold: Hold, atOnce = this.calm): boolean {
    const changed = this.motion.holdAt(holdTurn(hold), atOnce);
    if (changed && this.kept) this.aimAt = 0;
    return changed;
  }

  /** Looks from here, and no longer keeps anything in view by itself. */
  setLook(look: Look, now: number, atOnce = this.calm): boolean {
    this.home = look;
    this.kept = null;
    this.aimAt = null;
    return this.glideTo(look, now, atOnce ? 0 : this.far ? PEEK_MS : LOOK_MS);
  }

  private glideTo(look: Look, now: number, ms: number): boolean {
    const target = this.lookGlide?.to ?? this.look;
    if (target.turn === look.turn && target.height === look.height) return false;
    this.lookGlide = { from: this.look, to: look, start: now, ms: this.calm ? 0 : ms, ease: glide };
    return true;
  }

  highlight(highlight: Highlight | null, now: number): boolean {
    const key = JSON.stringify(highlight);
    const { goals = [], stickers = [], colour } = highlight ?? {};
    const isElsewhere = goals.length > 0 && placesOf(goals) !== placesOf(this.goals);
    if (key === this.highlighted && !isElsewhere) return false;
    this.highlighted = key;
    this.hasStickers = stickers.length > 0;
    this.marked = JSON.stringify([goals.map(({ piece }) => piece), highlight?.pieces ?? null, stickers, colour ?? null]);
    this.telling = stickers.filter(({ side }) => side !== colour);
    if (isElsewhere) this.lights = { ...this.lights, goals: 0 };
    if (goals.length) this.goals = goals;
    if (isElsewhere || !this.hasGoals) this.pathsFrom = now + PATH_WAIT_MS;
    this.hasGoals = goals.length > 0;
    this.isPicture = this.hasGoals && !!highlight?.asPicture;
    this.lightsGlide = { from: this.lights, to: lightsFor(highlight), start: now, ms: LIGHT_MS, ease: glide };
    return true;
  }

  /** `unshown`: no arrow, but the picture is told which turn to expect, or that a slice is likely, so that it can draw one as the hand makes it. */
  showNext(turn: NextTurn | null, now: number, wrong = false, unshown: Unshown = {}): boolean {
    this.motion.expect(turn ?? unshown.turn ?? null, !turn && !!unshown.likely);
    const same = turn && this.next && turn.face === this.next.turn.face && turn.quarters === this.next.turn.quarters && !turn.middle === !this.next.turn.middle && !turn.wide === !this.next.turn.wide && wrong === this.next.wrong;
    if (same || (!turn && !this.next)) return false;
    this.next = turn && { turn, wrong, since: now + NUDGE_WAIT_MS };
    // Its arrow is read from a usual side: what's marked has a moment further round, and then it's back.
    if (this.far) this.far.until = turn ? Math.max(now, this.far.arrive + PEEK_STAY_MS) : null;
    this.band = null;
    this.pathsFrom = now + PATH_WAIT_MS;
    return true;
  }

  setRearView(on: boolean): boolean {
    const changed = on !== this.rear;
    this.rear = on;
    return changed;
  }

  /**
   * Looks from the left or the right, whichever shows more of these pieces and where they go. Says whether they can all be seen, and where the first goes.
   * Single stickers in colour come first: they're all there is to see, and yellow ones show from where it's always looked at.
   */
  bringIntoView(pieces: readonly string[], now: number, colour?: Face): boolean {
    this.kept = null;
    this.aimAt = null;
    const look = this.side(pieces, colour);
    this.glideTo(look, now, this.far ? PEEK_MS : LOOK_MS);
    if (this.hasStickers) return true;
    const goals = this.hasGoals ? this.goals.map(({ place }) => this.stickersAt(place)) : [];
    const placed = [...this.placedPieces(pieces, colour), ...goals.flat()];
    const hold = holdTurn(this.heldAs);
    const seen = readable(placed, multiply(lookTurn(look), hold));
    return pieces.every((name) => seen.some(({ sticker }) => sticker.piece === pieceIndex(name)))
      // A place that's on its way to a piece ends up in view with it, and the second one comes along.
      && (!goals.length || !!this.goals[0].comesTo || goals[0].some((sticker) => seen.includes(sticker)));
  }

  /** The usual side that shows more of these pieces and of where they go, or of the single stickers that tell a case. */
  private side(pieces: readonly string[], colour?: Face): Look {
    const hold = holdTurn(this.heldAs);
    if (this.hasStickers) return clearerSide(this.tellingPlaced(), hold, this.home);
    const goals = this.hasGoals ? this.goals.flatMap(({ place }) => this.stickersAt(place)) : [];
    return clearerSide([...this.placedPieces(pieces, colour), ...goals], hold, this.home);
  }
  private tellingPlaced(): Placed[] {
    const own = this.telling.map(({ piece, side }) => `${pieceIndex(piece)}${side}`);
    return this.placed((sticker) => own.includes(`${sticker.piece}${sticker.colour}`));
  }

  /**
   * Keeps what's marked in view by itself, for as long as it's asked for: after every turn, and when the real cube is
   * tilted. From one of the two usual sides wherever either shows it all. A mark that's hidden from both, at the back
   * or underneath, is looked at from just far enough round or below, and it's back as soon as a usual side shows it or
   * the mark has gone. With a turn due, that's only for a moment: its arrow is read from a usual side.
   */
  keepInView(pieces: readonly string[], now: number, colour?: Face): boolean {
    this.kept = { pieces, colour };
    this.aim(now);
    return true;
  }

  /**
   * What has to be found: each piece that's on its way and the place it goes to, the single stickers that tell a case,
   * or else the few pieces it's about. Centres only say which side is which, and many pieces at once are the whole picture.
   */
  private marks(): Placed[][] {
    if (!this.kept) return [];
    if (this.hasStickers) return this.tellingPlaced().map((one) => [one]);
    if (this.hasGoals) return this.goals.flatMap(({ piece, place, comesTo }) => [this.stickersOf(piece), ...(comesTo ? [] : [this.stickersAt(place)])]);
    const { pieces, colour } = this.kept;
    const few = pieces.filter((name) => name.length > 1);
    return few.length > FEW ? [] : few.map((name) => this.placedPieces([name], colour));
  }

  private aim(now: number): boolean {
    this.aimAt = null;
    const kept = this.kept;
    if (!kept) return false;
    // As the cube is really held, so that tilting it to see the spot is enough.
    const orientation = this.aimedFor = this.motion.goal;
    const marks = this.marks();
    const usual = this.side(kept.pieces, kept.colour);
    const other = { turn: -usual.turn, height: usual.height };
    const at = this.lookGlide?.to ?? this.look;
    const least = this.far ? READABLE + FAR_MARGIN : READABLE;
    const seen = (look: Look, clearly = READABLE) => marksSeen(marks, multiply(lookTurn(look), orientation), clearly);
    let to = usual;
    let isFar = false;
    if (seen(usual, least) < marks.length) {
      if (seen(other, least) === marks.length) to = other;
      else {
        // The nearest one that shows more than either side does.
        let most = Math.max(seen(usual, least), seen(other, least));
        let further: Look | null = null;
        for (const look of furtherLooks(this.home).sort((a, b) => lookAngle(a, usual) - lookAngle(b, usual))) {
          const count = seen(look);
          if (count > most) { most = count; further = look; }
        }
        // It stays where it is if that shows as much.
        if (further && this.far && seen(at) >= most) further = at;
        if (further && this.next && this.had === this.marked) further = null;
        else if (further && now < this.calmAt) {
          this.aimAt = this.calmAt;
          further = this.far && seen(at) > Math.max(seen(usual, least), seen(other, least)) ? at : null;
        }
        if (further) { to = further; isFar = true; }
      }
    }
    const ms = isFar || this.far ? PEEK_MS : LOOK_MS;
    const changed = this.glideTo(to, now, ms);
    if (isFar) {
      if (this.far?.marked !== this.marked) this.far = { marked: this.marked, arrive: now + (changed && !this.calm ? ms : 0), until: null };
      this.far.until = this.next ? Math.max(now, this.far.arrive + PEEK_STAY_MS) : null;
    } else if (this.far) {
      this.far = null;
      this.backAt = now + (changed && !this.calm ? ms : 0);
    }
    return changed;
  }

  /** Swings round to show pieces that can't be seen, waits, and comes back. Without names, shows the far side. */
  peek(pieces: readonly string[] | null, now: number, back: () => void): boolean {
    this.endPeek(now);
    const from = this.lookGlide?.to ?? this.look;
    const to = pieces ? peekLook([...this.placedPieces(pieces), ...(this.hasGoals ? this.goals.flatMap(({ place }) => this.stickersAt(place)) : [])], this.motion.goal, from) : fromBehind(from);
    const ms = this.calm ? 0 : PEEK_MS;
    this.moveAside({ turn: to.turn - from.turn, height: to.height - from.height }, now, ms, glide);
    this.peeking = { until: now + ms + PEEK_STAY_MS, back };
    return true;
  }

  /** Follows a finger, in degrees since the last call. It goes on from wherever the cube is, also while that springs back. */
  drag(turn: number, height: number, now: number): boolean {
    this.endPeek(now);
    this.asideGlide = null;
    this.dragged = true;
    const most = 80;
    this.aside = {
      turn: this.aside.turn + turn,
      height: Math.min(most, Math.max(-most, this.look.height + this.aside.height + height)) - this.look.height,
    };
    return true;
  }

  /** Lets go. A touch that didn't move anything changes nothing. */
  release(now: number): boolean {
    if (!this.dragged) return false;
    this.moveAside(ZERO, now, this.calm ? 0 : SPRING_MS, settle);
    return true;
  }

  /** Lets whoever waits for a peek carry on, because there'll be no more pictures. */
  stop(): void { this.endPeek(0); }

  /** After a pause: skips to where everything would be by now. */
  settleAll(): void { this.motion.settleAll(); }

  /** Milliseconds until something moves again: 0 for right away, null for not until the next command. */
  get wakeIn(): number | null { return this.wakeAt; }

  picture(now: number): Picture {
    // Nothing is kept in view any more.
    if (this.far && !this.kept) {
      this.far = null;
      this.backAt = this.lookGlide ? this.lookGlide.start + this.lookGlide.ms : now;
    }
    // What's marked has had its moment, and the turn's arrow is due.
    if (this.far && this.far.until !== null && now >= this.far.until) {
      this.had = this.far.marked;
      this.aim(now);
    }
    if (this.aimAt !== null && now >= this.aimAt) this.aim(now);
    let moving = this.motion.advance(now);
    const step = <T>(g: Glide<T> | null, set: (from: T, to: T, p: number) => void): Glide<T> | null => {
      if (!g) return null;
      const p = progress(g, now);
      set(g.from, g.to, g.ease(p));
      if (p < 1) moving = true;
      return p < 1 ? g : null;
    };
    const mixLook = (a: Look, b: Look, p: number) => ({ turn: mix(a.turn, b.turn, p), height: mix(a.height, b.height, p) });
    this.lookGlide = step(this.lookGlide, (a, b, p) => { this.look = mixLook(a, b, p); });
    this.asideGlide = step(this.asideGlide, (a, b, p) => { this.aside = mixLook(a, b, p); });
    this.lightsGlide = step(this.lightsGlide, (a, b, p) => {
      this.lights = {
        stickers: p === 1 ? b.stickers : a.stickers.map((v, i) => mix(v, b.stickers[i], p)),
        focus: mix(a.focus, b.focus, p),
        solid: mix(a.solid, b.solid, p),
        goals: mix(a.goals, b.goals, p),
      };
    });

    let wakeAt = moving ? 0 : null;
    const wake = (ms: number) => { wakeAt = wakeAt === null ? ms : Math.min(wakeAt, ms); };
    if (this.peeking) {
      if (now >= this.peeking.until) { this.endPeek(now); wake(0); } else wake(this.peeking.until - now);
    }
    if (this.far && this.far.until !== null) wake(this.far.until - now);
    if (this.aimAt !== null) wake(this.aimAt - now);
    // Seen from further round, an arrow could be taken for another turn. It waits until the cube is seen as it's held again.
    const isAway = !!this.far || now < this.backAt;
    if (isAway && this.next && !this.far) wake(this.backAt - now);

    const look = { turn: this.look.turn + this.aside.turn, height: this.look.height + this.aside.height };
    let orientation = this.motion.orientation;
    let toCamera = multiply(lookTurn(look), orientation);
    let turning = this.motion.turning(now);
    let arrow: Picture['arrow'] = null;
    let leans = false;
    const seenAt = this.isPicture ? this.pathsFrom + PATH_MS + PICTURE_NEXT_MS * (this.goals.length - 1) + PICTURE_MS : 0;
    const isFirst = now < seenAt;
    if (isFirst && this.next) wake(seenAt - now);
    // The arrow waits for the last turn to finish: until then its layer may not even be whole.
    if (this.next && !this.motion.busy && !isFirst && !isAway) {
      const { turn, wrong } = this.next;
      const since = Math.max(this.next.since, seenAt, this.backAt);
      const band = this.band = arrowBand(turn, toCamera, this.band);
      const axis = axisOf(turn.face);
      const end = band.axis[axis] > 0 ? 1 : 0;
      const { lean, wait } = this.nudge(now - since);
      if (wait !== null) wake(wait);
      if (lean && !turning.angles[0] && !turning.angles[1]) {
        leans = true;
        const angle = (turn.quarters === 3 ? -1 : 1) * lean * (Math.PI / 2) * (end ? -1 : 1);
        turning = { axis, angles: turn.middle ? [-angle, -angle] : turn.wide ? (end ? [-angle, 0] : [0, -angle]) : end ? [0, angle] : [angle, 0] };
        // The middle carries the rest of the cube, so all of it leans, and the two sides stay where they are. With two layers in the hand, one side does.
        if (turn.middle || turn.wide) {
          orientation = multiply(orientation, around(axisVector(axis), angle));
          toCamera = multiply(lookTurn(look), orientation);
        }
      }
      arrow = {
        band,
        colour: wrong ? 'wrong' : turn.quarters === 3 ? 'prime' : 'regular',
        lean: turning.axis === axis && !turn.middle && !turn.wide ? around(axisVector(axis), turning.angles[end]) : STILL,
      };
    }
    const isStill = !this.motion.busy && !turning.angles.some(Boolean);
    const paths = this.pathsAt(now, isStill && (!this.next || isFirst || isAway) && this.hasGoals, toCamera, wake);
    this.wakeAt = wakeAt;
    return {
      toCamera,
      behind: this.rear ? multiply(lookTurn(fromBehind(look)), orientation) : null,
      pieces: this.motion.pieces,
      turning,
      lit: this.lights.stickers,
      focus: this.lights.focus,
      solid: this.lights.solid,
      arrow,
      leans,
      ghosts: this.lights.goals ? this.goals.flatMap((goal) => this.ghosts(goal)) : [],
      paths,
    };
  }

  /** How far the next turn's layer leans, and when it moves again. */
  private nudge(t: number): { lean: number; wait: number | null } {
    if (this.calm || t >= NUDGES * NUDGE_EVERY_MS) return { lean: 0, wait: null };
    if (t < 0) return { lean: 0, wait: -t };
    const into = t % NUDGE_EVERY_MS;
    if (into >= NUDGE_MS) return { lean: 0, wait: t + NUDGE_EVERY_MS - into < NUDGES * NUDGE_EVERY_MS ? NUDGE_EVERY_MS - into : null };
    return { lean: NUDGE * Math.sin((into / NUDGE_MS) * Math.PI) ** 2, wait: 0 };
  }

  /** Stickers, where they'll be once every turn has finished. */
  private placed(wanted: (sticker: Sticker) => boolean) {
    const poses = posesOf(this.motion.state);
    return placedStickers(stickersOf(poses), poses, wanted);
  }
  private placedPieces(pieces: readonly string[], colour?: Face) {
    const wanted = new Set(pieces.map(pieceIndex));
    return this.placed((sticker) => wanted.has(sticker.piece) && (!colour || sticker.colour === colour));
  }

  /** The stickers that are, or are on their way, at a place, side by side as it's named. */
  private stickersAt(place: string): Placed[] {
    const { home } = PIECES[pieceIndex(place)];
    const there = this.placed(() => true).filter(({ at }) => at.every((v, k) => v === home[k]));
    return [...place].map((side) => there.find(({ sticker: { normal } }) => dot(NORMALS[side as Face], normal) > 0.9)!);
  }
  /** The same for a piece, wherever it is. */
  private stickersOf(piece: string): Placed[] {
    const own = this.placedPieces([piece]);
    return [...piece].map((side) => own.find(({ sticker }) => sticker.colour === side)!);
  }

  private ghosts({ piece, place }: Goal): Ghost[] {
    const there = this.stickersAt(place);
    if (there.every(({ sticker }, i) => sticker.piece === pieceIndex(piece) && sticker.colour === piece[i])) return [];
    return there.map(({ sticker }, i) => ({ piece: sticker.piece, axis: sticker.axis, colour: piece[i] as Face, strength: this.lights.goals }));
  }

  /** The ways of the pieces, while no arrow for a turn says how. */
  private pathsAt(now: number, isMeant: boolean, toCamera: Quat, wake: (ms: number) => void): Path[] {
    const { goals: strength } = this.lights;
    if (!isMeant) {
      if (!this.paths.length) return [];
      const share = 1 - (now - (this.pathsGone ??= now)) / PATH_OUT_MS;
      if (share <= 0) this.paths = [];
      wake(0);
      return this.paths.map(({ path }) => ({ ...path, strength: path.strength * share }));
    }
    this.pathsGone = null;
    const since = now - this.pathsFrom;
    if (since < 0) { wake(-since); return []; }
    const apart = this.isPicture ? PICTURE_NEXT_MS : PATH_NEXT_MS;
    if (since < PATH_MS + apart * (this.goals.length - 1)) wake(0);
    const middle = ({ sticker: { normal }, at }: Placed) => at.map((v, k) => v + Math.round(normal[k]) / 2) as unknown as Vec;
    let isRoundHalf = false;
    this.paths = this.goals.flatMap(({ piece, place, comesTo }, i) => {
      const grown = glide(Math.min(1, Math.max(0, since - i * apart) / PATH_MS));
      if (!grown) return [];
      const starts = comesTo ? this.stickersAt(place) : this.stickersOf(piece);
      const ends = this.stickersAt(comesTo ?? place);
      const colour = piece[1] as Face;
      const before = this.paths.find(({ path }) => path.colour === colour);
      const score = (k: number) => [starts, ends].reduce((sum, { [k]: { sticker, at } }) => sum + Math.max(0, facing(sticker, at, toCamera)), before?.sticker === k ? PATH_STAY : 0);
      const sticker = this.isPicture ? 0 : [...piece].reduce((best, _, k) => (score(k) >= score(best) ? k : best), 0);
      const [start, to] = [middle(starts[sticker]), middle(ends[sticker])];
      // Where two trade places, it's one arrow with two heads: each has its end of it, and in the middle one fades into the other.
      const isTrade = this.isPicture && this.goals.some((other) => isSame(middle(this.stickersOf(other.piece)[0]), to) && isSame(middle(this.stickersAt(other.place)[0]), start));
      const from = isTrade ? start.map((v, k) => mix(v, to[k], TRADE_FROM)) as unknown as Vec : start;
      // It's there already.
      if (isSame(from, to)) return [];
      // With half a turn of one layer, two ways would lie on top of each other.
      const isHalf = from.some((v, k) => Math.abs(v) === 1 && v === to[k]) && from.some((v, k) => Math.abs(v) === 1.5 && v === -to[k]);
      if (isHalf && isRoundHalf) return [];
      isRoundHalf ||= isHalf;
      const over = before?.sticker === sticker ? before.path.over : rotate(invert(toCamera), [0, 0, 1]);
      return [{ sticker, path: { from, to, over, colour, ...(this.calm ? { reach: 1, strength: strength * grown } : { reach: grown, strength }) } }];
    });
    return this.paths.map(({ path }) => path);
  }

  private moveAside(to: Look, now: number, ms: number, ease: (p: number) => number): void {
    this.dragged = false;
    this.asideGlide = { from: this.aside, to, start: now, ms, ease };
  }

  private endPeek(now: number): void {
    if (!this.peeking) return;
    const { back } = this.peeking;
    this.peeking = null;
    this.moveAside(ZERO, now, this.calm ? 0 : PEEK_MS, glide);
    back();
  }
}
