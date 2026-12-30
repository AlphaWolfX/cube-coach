import { FACELETS, NORMALS, SOLVED, type Face, type Vec } from '../../cube/state';
import { STUDIO, linear, type Panel, type Studio, type Triple } from './studio';

/** What the picture shows. Plain data in, plain numbers for the graphics chip out. */

/** Rotation as three columns: where x, y and z end up. */
export type Turned = readonly [Triple, Triple, Triple];
export const UNTURNED: Turned = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Triple, b: Triple): Triple =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: Triple, k: number): Triple => [a[0] * k, a[1] * k, a[2] * k];
const add = (a: Triple, b: Triple): Triple => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const unit = (a: Triple): Triple => scale(a, 1 / (Math.hypot(...a) || 1));
export const apply = (m: Turned, v: Triple): Triple => add(add(scale(m[0], v[0]), scale(m[1], v[1])), scale(m[2], v[2]));
export const compose = (a: Turned, b: Turned): Turned => [apply(a, b[0]), apply(a, b[1]), apply(a, b[2])];

export function fromQuaternion({ x, y, z, w }: { x: number; y: number; z: number; w: number }): Turned {
  const k = 2 / (x * x + y * y + z * z + w * w || 1);
  return [
    [1 - k * (y * y + z * z), k * (x * y + z * w), k * (x * z - y * w)],
    [k * (x * y - z * w), 1 - k * (x * x + z * z), k * (y * z + x * w)],
    [k * (x * z + y * w), k * (y * z - x * w), 1 - k * (x * x + y * y)],
  ];
}

export function about(axis: Triple, angle: number): Turned {
  const s = Math.sin(angle / 2);
  return fromQuaternion({ x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(angle / 2) });
}

/** The 27 slots, counting x first, then y, then z. Slot 13 is the core. */
export const slotOf = (p: Vec | Triple): number => Math.round(p[0] + 3 * p[1] + 9 * p[2]) + 13;
export const cellOf = (slot: number): Triple => [(slot % 3) - 1, (Math.floor(slot / 3) % 3) - 1, Math.floor(slot / 9) - 1];
export const kindOf = (slot: number): 0 | 1 | 2 | 3 => cellOf(slot).filter(Boolean).length as 0;

const AXES = Object.values(NORMALS) as Triple[];
const HOME: Record<number, Triple> = { 0: [0, 0, 0], 1: [0, 0, 1], 2: [1, 0, 1], 3: [1, 1, 1] };
const ROTATIONS: Turned[] = AXES.flatMap((x) => AXES.filter((y) => dot(x, y) === 0).map((y): Turned => [x, y, cross(x, y)]));

/** A way to sit in a slot, and the facelet that then shows on the piece's own +x, +y and +z side, or -1. */
export interface Seat { turned: Turned; sides: readonly number[] }

/** Every way a piece can sit in each slot with its outward sides pointing out. */
const SEATS: readonly (readonly Seat[])[] = Array.from({ length: 27 }, (_, slot) =>
  ROTATIONS.filter((r) => Math.hypot(...add(apply(r, HOME[kindOf(slot)]), scale(cellOf(slot), -1))) < 1e-6).map((turned) => ({
    turned,
    sides: turned.map((axis) => FACELETS.findIndex(({ position, normal }) => slotOf(position) === slot && dot(normal, axis) > 0.9)),
  })));

/**
 * How the piece now in a slot really sits there: its white or yellow side, or else its green
 * or blue one, is always on its own +z. So whatever sets a piece apart turns with it.
 */
export function seatOf(state: string, slot: number): Seat {
  const letters = SEATS[slot][0].sides.map((i) => state[i] ?? '');
  const first = letters.find((l) => 'UD'.includes(l) && l) ?? letters.find((l) => 'FB'.includes(l) && l);
  return SEATS[slot].find(({ sides }) => !first || state[sides[2]] === first)!;
}

/** Three steady numbers from -1 to 1 for each piece, whichever slot it's in. */
export function chance(piece: string): Triple {
  let seed = [...piece].sort().reduce((n, c) => n * 31 + c.charCodeAt(0), 7);
  const next = () => {
    seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x3ad8025f | 0;
    return ((seed >>> 8) & 0xffff) / 0x7fff - 1;
  };
  next();
  return [next(), next(), next()];
}

/** A turning layer: which face, and how far, in clockwise quarter turns. */
export interface Turning { face: Face; quarters: number }

/** Up to two turning layers on opposite faces, and what stays behind. */
export function layers(turning: readonly Turning[]): { low: Triple; high: Triple; turned: Turned }[] {
  const low: [number, number, number] = [-1, -1, -1];
  const high: [number, number, number] = [1, 1, 1];
  const moving = turning.map(({ face, quarters }) => {
    const n = NORMALS[face];
    const axis = n.findIndex(Boolean);
    if (n[axis] > 0) high[axis] = 0;
    else low[axis] = 0;
    const lo: [number, number, number] = [-1, -1, -1];
    const hi: [number, number, number] = [1, 1, 1];
    lo[axis] = hi[axis] = n[axis];
    return { low: lo, high: hi, turned: about(n, (-quarters * Math.PI) / 2) };
  });
  return [{ low, high, turned: UNTURNED }, ...moving];
}

/** Light from a rectangle at a point, as a direction whose length is its share of the view. */
export function flux(p: Triple, at: Triple, u: Triple, v: Triple): Triple {
  const q = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) =>
    unit(add(add(at, scale(p, -1)), add(scale(u, a), scale(v, b)))));
  let sum: Triple = [0, 0, 0];
  q.forEach((a, i) => {
    const b = q[(i + 1) % 4];
    const c = Math.min(1, Math.max(-1, dot(a, b)));
    sum = add(sum, scale(unit(cross(a, b)), Math.acos(c) / (2 * Math.PI)));
  });
  return dot(sum, at) < 0 ? scale(sum, -1) : sum;
}

const terms = ([x, y, z]: Triple) => [1, x, y, z, x * x, y * y, z * z, x * y, y * z, z * x];

function solve(a: number[][], b: number[][]): number[][] {
  const n = a.length;
  const m = a.map((row, i) => [...row, ...b[i]]);
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[best][i])) best = j;
    [m[i], m[best]] = [m[best], m[i]];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const k = m[j][i] / m[i][i];
      for (let c = i; c < m[i].length; c++) m[j][c] -= k * m[i][c];
    }
  }
  return m.map((row, i) => row.slice(n).map((v) => v / row[i]));
}

/** The flux of a panel over the cube's surroundings, as a quadratic: ten vectors. */
export function fitFlux(at: Triple, u: Triple, v: Triple): number[][] {
  const steps = [-1, -0.5, 0, 0.5, 1].map((s) => s * 2.2);
  const points = steps.flatMap((x) => steps.flatMap((y) => steps.map((z): Triple => [x, y, z])))
    .filter((p) => Math.hypot(...p) < 2.7);
  const a = Array.from({ length: 10 }, () => new Array<number>(10).fill(0));
  const b = Array.from({ length: 10 }, () => [0, 0, 0]);
  for (const p of points) {
    const t = terms(p);
    const f = flux(p, at, u, v);
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 10; j++) a[i][j] += t[i] * t[j];
      for (let c = 0; c < 3; c++) b[i][c] += t[i] * f[c];
    }
  }
  return solve(a, b);
}

export interface Placed { at: Triple; u: Triple; v: Triple; radiance: number; reflected: boolean; part: number; fit: number[][] }

function place({ at, size: [width, height], watts, reflected }: Panel, parts: number): Placed {
  const back = unit(at);
  const u = unit(cross([0, 1, 0], back));
  const v = cross(back, u);
  const U = scale(u, width / 2);
  const V = scale(v, height / 2);
  const area = width * height;
  return {
    at, u: U, v: V, reflected, fit: fitFlux(at, U, V),
    radiance: watts / (Math.PI * area),
    part: Math.sqrt(area / parts) / 2,
  };
}

/** One float per component, in the order `trace.ts` declares them. */
class Block {
  readonly data: Float32Array;
  private readonly start: Record<string, number> = {};
  constructor(layout: Record<string, number>) {
    let at = 0;
    for (const [name, vectors] of Object.entries(layout)) {
      this.start[name] = at;
      at += vectors * 4;
    }
    this.data = new Float32Array(at);
  }
  set(name: string, index: number, values: readonly number[], w?: number): void {
    const at = this.start[name] + index * 4;
    for (let i = 0; i < values.length; i++) this.data[at + i] = values[i];
    if (w !== undefined) this.data[at + 3] = w;
  }
}

const LAYOUT = {
  clip: 4, eye: 1, layerX: 3, layerY: 3, layerZ: 3, low: 3, high: 3, pieceX: 27, pieceY: 27, pieceZ: 27, side: 81,
  panelAt: 4, panelU: 4, panelV: 4, flux: 40, patch: 3, patchPower: 1, plastic: 4, inside: 27, air: 1, cells: 1, core: 1, rim: 1, mark: 1, count: 1,
};

export const MOST_TILES = 27 * 6;
const MARK_SLOT = slotOf(NORMALS.U);

export class SceneData {
  readonly block = new Block(LAYOUT);
  /** Per light map square: slot, chart, kind, layer. */
  readonly tiles = new Int8Array(MOST_TILES * 4);
  /** Squares that need light, and how many of them, first in the list, the camera can see. */
  lit = 0;
  seen = 0;

  state = SOLVED;
  hold: Turned = UNTURNED;
  turning: readonly Turning[] = [];
  /** Slots whose pieces stay in colour, or null for all. */
  coloured: ReadonlySet<number> | null = null;
  /** Clockwise quarter turns that the white centre, and its mark, has made. */
  markTurns = 0;

  private eye: Triple = [0, 0, 17];
  private readonly faceColour: Record<Face, Triple>;

  constructor(private readonly parts: number, private readonly studio: Studio = STUDIO) {
    const { W, Y, G, B, R, O } = studio.colours;
    this.faceColour = { U: linear(W), D: linear(Y), F: linear(G), B: linear(B), R: linear(R), L: linear(O) };
    this.placeLights();
  }

  /** Works out everything for a picture this many pixels wide and high. */
  update(width: number, height: number): void {
    this.placeCamera(width, height);
    this.placePieces();
    this.chooseTiles();
  }

  private placeCamera(width: number, height: number): void {
    const { elevation, distance, field } = this.studio.camera;
    const e = (elevation * Math.PI) / 180;
    const back: Triple = [0, Math.sin(e), Math.cos(e)];
    const right: Triple = [1, 0, 0];
    const up = cross(back, right);
    const eye = scale(back, distance);
    this.eye = eye;
    // The narrower way across always shows `field`, so nothing is cut off.
    const least = Math.min(width, height);
    const kx = (2 * distance * least) / (field * width);
    const ky = (2 * distance * least) / (field * height);
    const near = distance - 4;
    const far = distance + 4;
    const a = -(far + near) / (far - near);
    const b = (-2 * far * near) / (far - near);
    const row = (v: Triple, d: number) => [...v, d];
    const X = row(scale(right, kx), 0);
    const Y = row(scale(up, ky), 0);
    const Z = row(scale(back, a), -a * distance + b);
    const W = row(scale(back, -1), distance);
    for (let c = 0; c < 4; c++) this.block.set('clip', c, [X[c], Y[c], Z[c], W[c]]);
    this.block.set('eye', 0, eye, field / least);
  }

  private placeLights(): void {
    const { studio, block } = this;
    const { light } = studio;
    light.panels.map((p) => place(p, this.parts)).forEach((p, i) => {
      block.set('panelAt', i, p.at, p.radiance);
      block.set('panelU', i, p.u, p.reflected ? 1 : 0);
      block.set('panelV', i, p.v, p.part);
      p.fit.forEach((v, k) => block.set('flux', i * 10 + k, v));
    });
    light.patches.forEach((p, i) => block.set('patch', i, unit(p.towards), p.tightness));
    block.set('patchPower', 0, light.patches.map((p) => p.strength), light.sheen);
    const { shell, inner, core, black } = studio;
    // GGX: roughness is squared first.
    const spread = (roughness: number) => roughness ** 2;
    const reflectance = (ior: number) => ((ior - 1) / (ior + 1)) ** 2;
    const base = reflectance(shell.ior);
    block.set('plastic', 0, [spread(shell.roughness), base, shell.coat]);
    block.set('plastic', 1, [spread(black.roughness), base * black.specular, black.coat]);
    block.set('plastic', 2, [spread(inner.roughness), base, inner.coat]);
    block.set('plastic', 3, [spread(core.roughness), reflectance(1.45), 0]);
    const { cells, line, shade } = studio.honeycomb;
    block.set('air', 0, [light.ambient, inner.reflectedAs, studio.flaws?.glow ?? 0, studio.flaws?.waves ?? 0]);
    block.set('cells', 0, [cells, line, shade], studio.flaws?.emboss ?? 0);
    block.set('core', 0, linear(core.colour));
    block.set('rim', 0, linear(black.edge));
    block.set('mark', 0, linear(studio.mark));
    this.blackColour = linear(black.colour);
    this.insideColour = linear(inner.colour);
    this.blackInside = linear(black.inner);
  }

  private blackColour: Triple = [0, 0, 0];
  private insideColour: Triple = [0, 0, 0];
  private blackInside: Triple = [0, 0, 0];
  private layerOf = new Int8Array(27);
  private turned: Turned[] = [];
  private centres: Triple[] = [];
  private seats: Turned[] = [];

  private placePieces(): void {
    const { block } = this;
    const all = layers(this.turning);
    this.turned = all.map((l) => compose(this.hold, l.turned));
    all.forEach((l, i) => {
      const t = this.turned[i];
      block.set('layerX', i, t[0]);
      block.set('layerY', i, t[1]);
      block.set('layerZ', i, t[2]);
      block.set('low', i, l.low);
      block.set('high', i, l.high);
    });
    block.set('count', 0, [all.length]);
    for (let slot = 0; slot < 27; slot++) {
      const cell = cellOf(slot);
      const layer = all.findIndex((l) => cell.every((v, i) => v >= l.low[i] && v <= l.high[i]));
      this.layerOf[slot] = layer;
      this.centres[slot] = apply(this.turned[layer], cell);
      const { turned, sides } = seatOf(this.state, slot);
      const letters = sides.map((i) => this.state[i] as Face | undefined);
      const name = letters.join('');
      const [bend, lean, polish] = chance(name);
      const { tilt = 0, polish: rough = 0 } = this.studio.flaws ?? {};
      let seat = turned;
      if (slot === MARK_SLOT) {
        const up = apply(about(NORMALS.U, (-this.markTurns * Math.PI) / 2), NORMALS.B).map(Math.round) as unknown as Triple;
        seat = [cross(up, NORMALS.U), up, NORMALS.U];
      }
      // A centre's own turns aren't known, so it sits straight: leaning would show them.
      if (kindOf(slot) > 1 && tilt) seat = compose(seat, compose(about([1, 0, 0], bend * tilt), about([0, 1, 0], lean * tilt)));
      this.seats[slot] = seat;
      const black = this.coloured !== null && !this.coloured.has(slot);
      block.set('pieceX', slot, seat[0], kindOf(slot));
      block.set('pieceY', slot, seat[1], layer);
      block.set('pieceZ', slot, seat[2], slot === MARK_SLOT && !black ? 1 : 0);
      // The frosted inside lets a little of the piece's own colours through.
      const { tint } = this.studio.inner;
      const own = letters.filter((l): l is Face => !!l).map((l) => this.faceColour[l]);
      const inside = this.insideColour.map((v, c) => v + (own.reduce((sum, o) => sum + o[c], 0) / (own.length || 1) - v) * tint);
      block.set('inside', slot, black ? this.blackInside : inside, 1 + polish * rough);
      letters.forEach((letter, i) => {
        block.set('side', slot * 3 + i, black ? this.blackColour : letter ? this.faceColour[letter] : this.insideColour, black ? 1 : 0);
      });
    }
  }

  /** Which squares of the light maps are worth working out. */
  private chooseTiles(): void {
    const lit: { slot: number; chart: number; seen: boolean }[] = [];
    for (let slot = 0; slot < 27; slot++) {
      const kind = kindOf(slot);
      const turned = this.turned[this.layerOf[slot]];
      const cell = cellOf(slot);
      const towards = unit(add(this.eye, scale(this.centres[slot], -1)));
      // Pieces on the far side only matter if one of their outward sides can be glimpsed.
      const near = slot === 13 || cell.some((v, i) => v && dot(scale(turned[i], v), towards) > -0.72);
      if (!near) continue;
      for (let chart = 0; chart < 6; chart++) {
        if (kind === 1 && chart === 5) continue;
        const own = scale(this.seats[slot][chart >> 1], chart & 1 ? -1 : 1);
        const seen = dot(apply(turned, own), towards) > -0.72;
        lit.push({ slot, chart, seen });
      }
    }
    lit.sort((a, b) => Number(b.seen) - Number(a.seen));
    this.lit = lit.length;
    this.seen = lit.filter((t) => t.seen).length;
    lit.forEach(({ slot, chart }, i) => this.tiles.set([slot, chart, kindOf(slot), this.layerOf[slot]], i * 4));
  }
}
