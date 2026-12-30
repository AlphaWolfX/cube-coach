/**
 * Decides what the cube looks like at any moment: turns, tilt, camera, which pieces are lit, and the
 * arrow for the next turn. Pure: it's told the time and never touches the page.
 *
 * Commands return whether anything changed, so the view can stay asleep when nothing did.
 */
import type { Hold } from '../cube/hold';
import type { Face, Turn } from '../cube/state';
import {
  type Band, type Look, USUAL_LOOK, arrowBand, clearerSide, fromBehind, holdTurn, lookTurn, nearestHold, peekLook, placedStickers, readable,
} from './look';
import { Motion, axisOf, axisVector, glide, settle } from './motion';
import { ARROW_STYLES, type ArrowStyle, type Picture } from './painter';
import { PIECES, pieceIndex, posesOf, stickersOf } from './pieces';
import { type Quat, STILL, around, multiply } from './quat';

/** Which stickers keep their colour. */
export interface Highlight {
  /** By name, such as UB for the white-blue edge or U for the white centre. Left out: all of them. */
  pieces?: readonly string[];
  /** Only stickers of this side's colour, such as D for yellow. */
  colour?: Face;
  /** These keep some of their colour: they belong to it, but it's about the others now. */
  quiet?: readonly string[];
  /** What happens to the rest. Ghosts let you see pieces behind them. */
  others?: 'black' | 'ghost';
}

export interface DirectorOptions {
  hold?: Hold;
  look?: Look;
  arrow?: ArrowStyle;
  /** For people who asked their phone for less movement: turns stay, swings and nudges go. */
  calm?: boolean;
}

const LIGHT_MS = 180;
const LOOK_MS = 320;
const PEEK_MS = 460;
const PEEK_STAY_MS = 1_200;
const SPRING_MS = 350;
const GHOST = 0.13;
const QUIET = 0.35;

/** The next turn's layer leans this far, in quarter turns, this often, and then rests. */
const NUDGE = 12 / 90;
const NUDGE_EVERY_MS = 1_600;
const NUDGE_MS = 760;
const NUDGES = 4;
const NUDGE_WAIT_MS = 350;
/** In these, something runs along the arrow each time the layer leans, and a little longer. */
const FLOWING: readonly ArrowStyle[] = ['chevrons', 'comet'];
const FLOW_MS = 1_150;

interface Glide<T> { from: T; to: T; start: number; ms: number; ease: (p: number) => number }
const progress = ({ start, ms }: { start: number; ms: number }, now: number) => (ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - start) / ms)));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const ZERO: Look = { turn: 0, height: 0 };

interface Lights { stickers: Float32Array; focus: number; solid: number }

/** From 0 for black to 1 for each sticker, three to a piece in the order of its own directions. */
function lightsFor(highlight: Highlight | null): Lights {
  const stickers = new Float32Array(PIECES.length * 3).fill(1);
  const { pieces, colour, quiet, others } = highlight ?? {};
  if (!pieces && !colour) return { stickers, focus: 0, solid: 1 };
  const wanted = pieces && new Set(pieces.map(pieceIndex));
  const lesser = new Set(quiet?.map(pieceIndex));
  PIECES.forEach(({ sides }, i) => {
    const light = !wanted || wanted.has(i) ? 1 : lesser.has(i) ? QUIET : 0;
    sides.forEach((side, axis) => { stickers[i * 3 + axis] = side && (!colour || side === colour) ? light : 0; });
  });
  return { stickers, focus: 1, solid: others === 'ghost' ? GHOST : 1 };
}

export class Director {
  private readonly motion = new Motion();
  private readonly calm: boolean;
  private look: Look;
  private lookGlide: Glide<Look> | null = null;
  /** Added to the camera while dragging or peeking. */
  private aside: Look = ZERO;
  private asideGlide: Glide<Look> | null = null;
  private dragged = false;
  private peeking: { until: number; back: () => void } | null = null;

  private lights = lightsFor(null);
  private lightsGlide: Glide<Lights> | null = null;
  private highlighted = 'null';

  private arrow: ArrowStyle;
  private next: { turn: Turn; wrong: boolean; since: number } | null = null;
  private band: Band | null = null;
  private rear = false;
  private wakeAt: number | null = null;

  constructor({ hold, look = USUAL_LOOK, arrow = ARROW_STYLES[0], calm = false }: DirectorOptions = {}) {
    this.look = look;
    this.arrow = arrow;
    this.calm = calm;
    if (hold) this.motion.holdAt(holdTurn(hold), true);
  }

  get state(): string { return this.motion.state; }

  /** Which sides are up and in front, or will be in a moment. Leaves out any drag or peek. */
  get heldAs(): Hold { return nearestHold(this.motion.goal); }

  show(state: string): boolean { return this.motion.show(state); }

  turn(turn: Turn, now: number, ms?: number): boolean {
    this.motion.turn(turn, now, ms);
    this.next = null;
    return true;
  }

  setTurn(face: Face, amount: number, now: number): boolean {
    this.motion.setTurn(face, amount, now);
    return true;
  }

  hold(orientation: Quat, now: number): boolean { return this.motion.follow(orientation, now); }

  setHold(hold: Hold, atOnce = this.calm): boolean {
    return this.motion.holdAt(holdTurn(hold), atOnce);
  }

  setLook(look: Look, now: number, atOnce = this.calm): boolean {
    const target = this.lookGlide?.to ?? this.look;
    if (target.turn === look.turn && target.height === look.height) return false;
    this.lookGlide = { from: this.look, to: look, start: now, ms: atOnce ? 0 : LOOK_MS, ease: glide };
    return true;
  }

  highlight(highlight: Highlight | null, now: number): boolean {
    const key = JSON.stringify(highlight);
    if (key === this.highlighted) return false;
    this.highlighted = key;
    this.lightsGlide = { from: this.lights, to: lightsFor(highlight), start: now, ms: LIGHT_MS, ease: glide };
    return true;
  }

  showNext(turn: Turn | null, now: number, wrong = false): boolean {
    const same = turn && this.next && turn.face === this.next.turn.face && turn.quarters === this.next.turn.quarters && wrong === this.next.wrong;
    if (same || (!turn && !this.next)) return false;
    this.next = turn && { turn, wrong, since: now + NUDGE_WAIT_MS };
    this.band = null;
    return true;
  }

  /** Another look for the arrow. If there's one, it nudges again to show it. */
  setArrow(style: ArrowStyle, now: number): boolean {
    if (style === this.arrow) return false;
    this.arrow = style;
    if (this.next) this.next.since = now;
    return this.next !== null;
  }

  setRearView(on: boolean): boolean {
    const changed = on !== this.rear;
    this.rear = on;
    return changed;
  }

  /** Looks from the left or the right, whichever shows more of these pieces. Says whether all of them can be seen. */
  bringIntoView(pieces: readonly string[], now: number, colour?: Face): boolean {
    const placed = this.placed(pieces, colour);
    const hold = holdTurn(this.heldAs);
    const look = clearerSide(placed, hold, this.lookGlide?.to ?? this.look);
    this.setLook(look, now);
    const seen = new Set(readable(placed, multiply(lookTurn(look), hold)).map(({ sticker }) => sticker.piece));
    return pieces.every((name) => seen.has(pieceIndex(name)));
  }

  /** Swings round to show pieces that can't be seen, waits, and comes back. Without names, shows the far side. */
  peek(pieces: readonly string[] | null, now: number, back: () => void): boolean {
    this.endPeek(now);
    const from = this.lookGlide?.to ?? this.look;
    const to = pieces ? peekLook(this.placed(pieces), this.motion.goal, from) : fromBehind(from);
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
      };
    });

    let wakeAt = moving ? 0 : null;
    const wake = (ms: number) => { wakeAt = wakeAt === null ? ms : Math.min(wakeAt, ms); };
    if (this.peeking) {
      if (now >= this.peeking.until) { this.endPeek(now); wake(0); } else wake(this.peeking.until - now);
    }

    const look = { turn: this.look.turn + this.aside.turn, height: this.look.height + this.aside.height };
    const orientation = this.motion.orientation;
    const toCamera = multiply(lookTurn(look), orientation);
    let turning = this.motion.turning(now);
    let arrow: Picture['arrow'] = null;
    // The arrow waits for the last turn to finish: until then its layer may not even be whole.
    if (this.next && !this.motion.busy) {
      const { turn, wrong, since } = this.next;
      const band = this.band = arrowBand(turn, toCamera, this.band);
      const axis = axisOf(turn.face);
      const end = band.axis[axis] > 0 ? 1 : 0;
      const { lean, flow, wait } = this.nudge(now - since);
      if (wait !== null) wake(wait);
      if (lean && !turning.angles[0] && !turning.angles[1]) {
        const angle = (turn.quarters === 3 ? -1 : 1) * lean * (Math.PI / 2) * (end ? -1 : 1);
        turning = { axis, angles: end ? [0, angle] : [angle, 0] };
      }
      arrow = {
        band,
        colour: wrong ? 'wrong' : turn.quarters === 3 ? 'prime' : 'regular',
        lean: turning.axis === axis ? around(axisVector(axis), turning.angles[end]) : STILL,
        style: this.arrow,
        flow,
      };
    }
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
    };
  }

  /** How far the next turn's layer leans and the arrow has run, and when either moves again. */
  private nudge(t: number): { lean: number; flow: number | null; wait: number | null } {
    const still = { lean: 0, flow: null };
    if (this.calm || t >= NUDGES * NUDGE_EVERY_MS) return { ...still, wait: null };
    if (t < 0) return { ...still, wait: -t };
    const into = t % NUDGE_EVERY_MS;
    const flows = FLOWING.includes(this.arrow);
    if (into >= (flows ? FLOW_MS : NUDGE_MS)) return { ...still, wait: t + NUDGE_EVERY_MS - into < NUDGES * NUDGE_EVERY_MS ? NUDGE_EVERY_MS - into : null };
    return { lean: into < NUDGE_MS ? NUDGE * Math.sin((into / NUDGE_MS) * Math.PI) ** 2 : 0, flow: flows ? into / FLOW_MS : null, wait: 0 };
  }

  /** The stickers of these pieces, where they'll be once every turn has finished. */
  private placed(pieces: readonly string[], colour?: Face) {
    const wanted = new Set(pieces.map(pieceIndex));
    const poses = posesOf(this.motion.state);
    return placedStickers(stickersOf(poses), poses, (sticker) => wanted.has(sticker.piece) && (!colour || sticker.colour === colour));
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
