import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cubeFace } from '../src/cube/hold';
import { FACELETS, FACES, NORMALS, SOLVED, type Face, applyTurn, applyTurns, parseTurns } from '../src/cube/state';
import { CORE, INNER, KINDS, SOURCES, STEPS, TABLES, TURNING, arrange } from '../src/view3d/photo/arrange';
import { indexAt, shineOf } from '../src/view3d/photo/gloss';
import { type Matrix, type Triple, IDENTITY, apply, dot, faceletAt, fromQuat, inverse, plus, rounded, scale, spin, times, unit } from '../src/view3d/photo/matrix';
import { Motion } from '../src/view3d/photo/motion';
import { holdQuat, litStickers } from '../src/view3d/photo/pieces';
import { ALL_LIT, blocksOf, cameraMatrix, presentColours, writePieces } from '../src/view3d/photo/scene';
import { PIECE_TEXELS } from '../src/view3d/photo/shaders';
import { COLOUR_OF, STUDIO, linear, openLight } from '../src/view3d/photo/studio';

let seed = 7;
const next = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const scramble = () => Array.from({ length: 20 }, () => FACES[next(6)] + ['', '2', "'"][next(3)]).join(' ');
const STATES = [SOLVED, ...Array.from({ length: 12 }, () => applyTurns(SOLVED, scramble()))];

/** The nearest of the six sticker colours. */
const LETTERS = Object.keys(COLOUR_OF);
const letterOf = (c: readonly number[]) => LETTERS.find((l) => linear(STUDIO.colours[COLOUR_OF[l]]).every((v, i) => Math.abs(v - c[i]) < 1e-5))!;

/** Reads back what the shader is told to draw, as the 54 letters you'd see. The layer must be in place. */
function drawn(rows: Float32Array): string {
  const seen = Array<string>(54).fill('?');
  for (let i = 0; i < 26; i++) {
    const at = (texel: number, k: number) => rows[(i * PIECE_TEXELS + texel) * 4 + k];
    for (let axis = 0; axis < 3; axis++) {
      if (!at(3 + axis, 3)) continue;
      const slot: Triple = [at(0, 3), at(1, 3), at(2, 3)];
      const facing: Triple = [at(axis, 0), at(axis, 1), at(axis, 2)];
      const spot = faceletAt(slot, facing);
      expect(spot).toBeGreaterThanOrEqual(0);
      expect(seen[spot]).toBe('?');
      seen[spot] = letterOf([at(3 + axis, 0), at(3 + axis, 1), at(3 + axis, 2)]);
    }
  }
  return seen.join('');
}
const write = (state: string, face: Face | null, turned: number, markTurns = 0, lit: ArrayLike<number> = ALL_LIT) => {
  const rows = new Float32Array(32 * PIECE_TEXELS * 4);
  writePieces(rows, { state, arrangement: arrange(face, turned), held: IDENTITY, lit, markTurns }, (table) => table);
  return rows;
};

describe('what the photo cube draws', () => {
  it('has every sticker where the cube says it is', () => {
    for (const state of STATES) expect(drawn(write(state, null, 0))).toBe(state);
  });

  it('ends every turn where the cube says it does', () => {
    for (const state of STATES) for (const face of FACES) {
      expect(drawn(write(state, face, 1 - 1e-7))).toBe(applyTurn(state, { face, quarters: 1 }));
      expect(drawn(write(state, face, 1e-7))).toBe(state);
    }
  });

  it('turns only the nine pieces of the layer', () => {
    for (const face of FACES) {
      const moving = arrange(face, 0.4).pieces.filter((p) => p.moving);
      expect(moving).toHaveLength(9);
      for (const { slot } of moving) expect(dot(slot, NORMALS[face])).toBe(1);
    }
  });

  it('seats each piece a hair off, in the same way before and after a turn', () => {
    const rows = (state: string, face: Face | null, turned: number, loose: boolean) => {
      const out = new Float32Array(32 * PIECE_TEXELS * 4);
      writePieces(out, { state, arrangement: arrange(face, turned), held: IDENTITY, lit: ALL_LIT, markTurns: 0, loose }, () => 0);
      // Where three points of every sticker are, so that how a piece is modelled doesn't matter.
      const places: string[] = [];
      const points: Triple[] = [];
      for (let i = 0; i < 26; i++) for (let axis = 0; axis < 3; axis++) {
        const row = i * PIECE_TEXELS * 4;
        if (!out[row + (3 + axis) * 4 + 3]) continue;
        const spot: Triple = [0, 1, 2].map((r) => out[row + r * 4 + 3] + out[row + axis * 4 + r] / 2) as unknown as Triple;
        places.push(spot.map((v) => Math.round(v * 2)).join());
        points.push(spot);
      }
      return new Map(places.map((place, i) => [place, points[i]]));
    };
    for (const state of STATES.slice(0, 4)) for (const face of FACES) {
      const straight = rows(state, null, 0, false);
      rows(state, null, 0, true).forEach((point, place) => {
        const off = Math.hypot(...plus(point, scale(straight.get(place)!, -1)));
        expect(off).toBeGreaterThan(1e-5);
        expect(off).toBeLessThan(0.009);
      });
      const [before, after] = [rows(state, face, 1 - 1e-7, true), rows(applyTurn(state, { face, quarters: 1 }), null, 0, true)];
      expect(before.size).toBe(54);
      before.forEach((point, place) => expect(Math.hypot(...plus(point, scale(after.get(place)!, -1)))).toBeLessThan(1e-5));
    }
  });

  it('turns the mark with the white centre, and by a quarter for each turn', () => {
    const mark = (rows: Float32Array) => {
      const row = Array.from({ length: 26 }, (_, i) => i * PIECE_TEXELS * 4).find((r) => rows.slice(r + 28, r + 32).some((v) => v !== 0))!;
      const [cx, cy, ux, uy] = rows.slice(row + 28, row + 32);
      const turned: Matrix = [0, 1, 2].map((k) => [rows[row + k * 4], rows[row + k * 4 + 1], rows[row + k * 4 + 2]]) as unknown as Matrix;
      return [apply(turned, [ux, uy, 0]), apply(turned, [cx, cy, 0])];
    };
    const close = (a: Triple[], b: Triple[]) => a.flat().forEach((v, i) => expect(v).toBeCloseTo(b.flat()[i], 5));
    const [up, across] = mark(write(SOLVED, null, 0));
    close([up, across], [[0, 0, -1], [1, 0, 0]]);
    for (let quarters = 0; quarters < 4; quarters++) {
      const after = mark(write(SOLVED, null, 0, (quarters + 1) % 4));
      close(mark(write(SOLVED, 'U', 1 - 1e-7, quarters)), after);
      close(mark(write(SOLVED, null, 0, quarters)).map((v) => apply(spin('U', 1), v)), after);
    }
  });

  it('keeps colour only on the pieces asked for', () => {
    for (const state of STATES) {
      const lit = litStickers(state, ['BU', 'DFR', 'F']);
      expect([...lit].filter(Boolean)).toHaveLength(6);
      const letters = [...state].filter((_, i) => lit[i]).sort().join('');
      expect(letters).toBe([...'BUDFRF'].sort().join(''));
      expect([...drawn(write(state, null, 0, 0, lit)).replaceAll('?', '')].sort().join('')).toBe(letters);
    }
    expect([...litStickers(SOLVED, null)].every((v) => v === 1)).toBe(true);
    // Black pieces pass on hardly any light, coloured ones the same as before.
    const lit = litStickers(SOLVED, ['F']);
    const [all, some] = [presentColours(SOLVED, ALL_LIT), presentColours(SOLVED, lit)];
    expect(some[22]).toEqual(all[22]);
    expect(Math.max(...some[0])).toBeLessThan(0.03);
  });

  it('holds the cube the way it was asked to', () => {
    for (const up of FACES) for (const front of FACES) {
      if (dot(NORMALS[up], NORMALS[front]) !== 0) continue;
      const held = fromQuat(holdQuat({ up, front }));
      for (const face of FACES) {
        apply(held, NORMALS[cubeFace({ up, front }, face)]).forEach((v, i) => expect(v).toBeCloseTo(NORMALS[face][i], 6));
      }
    }
  });

  it('looks from the camera Blender uses', () => {
    const { toScreen, eye } = cameraMatrix();
    expect(eye.map((v) => +v.toFixed(3))).toEqual([0, 9.009, 14.417]);
    const seen = ([x, y, z]: Triple) => {
      const [a, b, , w] = [0, 1, 2, 3].map((r) => toScreen[r] * x + toScreen[r + 4] * y + toScreen[r + 8] * z + toScreen[r + 12]);
      return [a / w, b / w];
    };
    seen([0, 0, 0]).forEach((v) => expect(v).toBeCloseTo(0, 6));
    expect(seen([STUDIO.camera.field / 2, 0, 0])[0]).toBeCloseTo(1, 6);
  });
});

describe('the stored light', () => {
  it('has the same neighbours as the cube, at rest and at both ends of a turn', () => {
    for (const state of STATES.slice(0, 5)) for (const face of [null, ...FACES]) {
      const after = face ? applyTurn(state, { face, quarters: 1 }) : state;
      for (const [turned, end, now] of [[0, 0, state], [1 - 1e-7, 1, after]] as const) {
        const { pieces, spin: lies } = arrange(face, turned);
        for (const { kind, rotation, moving, light } of pieces) {
          const { table, sources } = light[end];
          expect(TABLES[table]).toBe(kind);
          expect(table).toBeLessThan(4);
          const lay = rounded(moving ? times(lies, rotation) : rotation);
          FACELETS.forEach(({ position, normal }, i) => {
            expect(state[sources[i]]).toBe(now[faceletAt(apply(lay, position), apply(lay, normal))]);
          });
          expect([sources[INNER], sources[CORE]]).toEqual([INNER, CORE]);
        }
      }
    }
  });

  it('has the right neighbours part-way through a turn', () => {
    // Stored with U turning. Laid onto another layer, every sticker of the turning layer must be one of that layer's.
    for (const face of FACES) for (let step = 1; step < STEPS; step++) {
      const { pieces } = arrange(face, (step + 0.5) / STEPS);
      for (const { slot, light: [{ table, sources }] } of pieces) {
        if (table < 4) { expect(dot(slot, NORMALS[face])).toBe(-1); continue; }
        expect(Math.floor((table - 4) / 9)).toBe(step - 1);
        expect(new Set(sources).size).toBe(SOURCES);
        FACELETS.forEach(({ position, normal }, i) => {
          const there = FACELETS[sources[i]];
          expect(dot(there.position, NORMALS[face]) - position[1]).toBeCloseTo(0);
          expect(dot(there.normal, NORMALS[face]) - normal[1]).toBeCloseTo(0);
          // The stored piece stands for this one, and the cube around it is turned, not mirrored.
          expect(dot(there.position, slot) - dot(position, TURNING[(table - 4) % 9].slot)).toBeCloseTo(0);
        });
        const [x, y, z] = [31, 4, 22].map((i) => FACELETS[sources[i]].normal);   // the middles of -y, y and z
        expect(x.map((v) => 0 - v + 0)).toEqual(y.map((v) => v + 0));
        expect(faceletAt(z, z)).toBe(sources[22]);
      }
    }
  });

  it('splits a turning cube into a still part and a layer', () => {
    for (const face of FACES) {
      const corners = [...blocksOf(face)];
      const [still, layer] = [0, 6].map((at) => [corners.slice(at, at + 3), corners.slice(at + 3, at + 6)]);
      const inside = ([low, high]: number[][], p: Triple) => p.every((v, i) => v > low[i] && v < high[i]);
      for (const { slot, moving, kind } of arrange(face, 0.5).pieces) {
        if (kind === 'core') continue;
        expect([inside(still, slot), inside(layer, slot)]).toEqual([!moving, moving]);
      }
    }
  });

  it('moves on without a jump', () => {
    for (const face of FACES) for (let step = 1; step < STEPS; step++) {
      const before = arrange(face, step / STEPS - 1e-9);
      const after = arrange(face, step / STEPS + 1e-9);
      expect(before.between).toBeGreaterThan(0.999);
      expect(after.between).toBeLessThan(0.001);
      before.pieces.forEach((p, i) => expect(p.light[1]).toEqual(after.pieces[i].light[0]));
    }
  });

  it('comes in a file that fits the code and stays small', () => {
    const files = ['pieces.bin', 'light.bin'].map((name) => readFileSync(new URL(`../public/photo/${name}`, import.meta.url)));
    expect(files[0].length + files[1].length).toBeLessThan(4e6);
    const [pieces, light] = files.map((file) => {
      const data = gunzipSync(file);
      const length = data.readUInt32LE(0);
      return { about: JSON.parse(data.toString('utf8', 4, 4 + length)), size: data.length - 4 - length };
    });
    expect(light.about.steps).toBe(STEPS);
    expect(light.about.points).toEqual(TABLES.map((kind) => pieces.about.kinds[kind].points));
    expect(light.size).toBe(light.about.points.reduce((a: number, b: number) => a + b, 0) * 128);
    expect(Object.keys(pieces.about.kinds)).toEqual(KINDS);
  });
});

describe('turning the photo cube', () => {
  const run = (motion: Motion, until: number, look?: (now: number) => void) => {
    for (let now = 0; now <= until; now += 8) { motion.advance(now); look?.(now); }
  };

  it('ends in the right state however fast turns come in', () => {
    const turns = parseTurns("R U2 R' U' F2 D' L B2 U'");
    const motion = new Motion();
    turns.forEach((turn) => motion.turn(turn));
    run(motion, 1500, (now) => {
      const { turned } = motion.pose(now);
      expect(turned).toBeGreaterThanOrEqual(0);
      expect(turned).toBeLessThan(1);
    });
    expect(motion.advance(1600)).toBe(false);
    expect(motion.pose(1600)).toMatchObject({ state: applyTurns(SOLVED, "R U2 R' U' F2 D' L B2 U'"), face: null, markTurns: (2 + 3 + 3) % 4 });
  });

  it('never jumps: each frame moves a layer a little', () => {
    for (const quarters of [1, 2, 3] as const) for (const face of FACES) {
      const motion = new Motion();
      motion.turn({ face, quarters });
      let before: Triple | null = null;
      // Follows a corner of the layer through the turn, as drawn.
      run(motion, 300, (now) => {
        const pose = motion.pose(now);
        const whole = [0, 1, 2, 3].find((q) => (q ? applyTurn(SOLVED, { face, quarters: q as 1 }) : SOLVED) === pose.state)!;
        const from: Triple = [1, 1, 1].map((v, i) => (NORMALS[face][i] || v)) as unknown as Triple;
        const at = apply(spin(face, whole + pose.turned + 1e-9), from);
        if (before) expect(Math.hypot(...plus(at, scale(before, -1)))).toBeLessThan(0.8);
        before = at;
      });
    }
  });

  it('follows the hand smoothly, also after a rest', () => {
    const motion = new Motion();
    const target = holdQuat({ up: 'D', front: 'F' });
    for (let now = 0; now < 5000; now += 1000) motion.advance(now);
    motion.hold(target);
    let left = 1;
    for (let now = 5000; now < 6000; now += 8) {
      motion.advance(now);
      const { x, y, z, w } = motion.pose(now).held;
      const angle = 1 - Math.abs(x * target.x + y * target.y + z * target.z + w * target.w);
      expect(left - angle).toBeLessThan(0.2);
      expect(angle).toBeLessThanOrEqual(left);
      left = angle;
    }
    expect(motion.advance(6000)).toBe(false);
    expect(motion.pose(6000).held).toEqual(target);
  });

  it('holds a layer part-way either way round, and lets go', () => {
    const motion = new Motion();
    motion.setTurn('R', -0.25);
    expect(motion.pose(0)).toMatchObject({ state: applyTurns(SOLVED, "R'"), face: 'R', turned: 0.75 });
    motion.setTurn('U', 2.5);
    expect(motion.pose(0)).toMatchObject({ state: applyTurns(SOLVED, 'U2'), face: 'U', turned: 0.5, markTurns: 2 });
    motion.setTurn('U', 0);
    expect(motion.pose(0)).toMatchObject({ state: SOLVED, face: null, markTurns: 0 });
  });
});

describe('the studio light', () => {
  const { patches, sheen } = STUDIO.light;
  /** The colour on screen of an open, flat sticker, by the same sums as the shaders. */
  const screen = (letter: string, at: Triple, facing: Triple): number[] => {
    const look = unit(plus(at, scale(cameraMatrix().eye, -1)));
    const slant = -dot(look, facing);
    const mirrored = plus(look, scale(facing, 2 * slant));
    const surroundings = patches.reduce((sum, p) => sum + p.strength * Math.max(0, dot(mirrored, unit(p.towards as unknown as Triple))) ** p.tightness, sheen);
    const coat = shineOf(slant, 0.04, STUDIO.shell.coatIor);
    const gloss = shineOf(slant, STUDIO.shell.roughness, STUDIO.shell.ior);
    const c = linear(STUDIO.colours[COLOUR_OF[letter]]).map((v) =>
      coat * surroundings + (1 - coat) * (gloss * surroundings + (1 - gloss) * v * openLight(at, facing)));
    const low = Math.min(...c);
    const base = low < 0.08 ? low - 6.25 * low * low : 0.04;
    return c.map((v) => v - base).map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  };
  const saturation = (c: number[]) => 1 - Math.min(...c) / Math.max(...c);

  it('washes out no colour: the top face keeps its saturation', () => {
    const turn = inverse(fromQuat({ x: 0, y: Math.sin(Math.PI / 9), z: 0, w: Math.cos(Math.PI / 9) }));
    const [top, left, right] = [[0, 1, 0], [0, 0, 1], [1, 0, 0]].map((n) => {
      const facing = apply(turn, n as unknown as Triple);
      return { facing, at: scale(facing, 1.5) };
    });
    for (const letter of ['R', 'F', 'D', 'L', 'B']) {
      const [t, l, r] = [top, left, right].map(({ at, facing }) => saturation(screen(letter, at, facing)));
      expect(Math.abs(t - l), letter).toBeLessThan(0.12);
      expect(Math.abs(t - r), letter).toBeLessThan(0.12);
    }
  });

  it('reflects as much as plastic should', () => {
    expect(shineOf(1, 0.05, 1.5)).toBeCloseTo(0.04, 2);
    expect(shineOf(0.05, 0.05, 1.5)).toBeGreaterThan(0.5);
    expect(shineOf(1, STUDIO.black.roughness, indexAt(1.49, 0.45))).toBeLessThan(shineOf(1, STUDIO.black.roughness, 1.49));
  });
});
