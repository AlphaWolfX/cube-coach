/** The colours of the plastic and the lights around it. */
import type { Face, Vec } from '../cube/state';
import { USUAL_LOOK, lookTurn } from './look';
import { cross, rotate } from './quat';

/** Measured from photos of the real cube. */
export const PLASTIC: Record<Face, string> = {
  U: '#eeeeec', R: '#d8100c', F: '#12bf1c', D: '#ffec00', L: '#ff7600', B: '#0063d8',
};
export const LOGO = '#0e44e5';

type Triple = [number, number, number];
/** An sRGB colour as amounts of light. */
export function light(hex: string): Triple {
  const channel = (at: number) => {
    const v = parseInt(hex.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

const glsl = (v: number) => (Number.isInteger(v) ? `${v}.0` : v.toFixed(5));
export const vec = (v: readonly number[]): string => `vec${v.length}(${v.map(glsl).join(', ')})`;

/** A place in the studio, as right, up and towards the camera from the cube, seen from the usual height. */
const place = (right: number, up: number, near: number): Vec =>
  rotate(lookTurn({ turn: 0, height: USUAL_LOOK.height }), [right, up, near]);
const unit = (v: Vec): Vec => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

interface Lamp { at: Vec; strength: number; soft: number }
/** Soft boxes that light the cube: a large one above and to the left, a fill on the right, one behind each side. */
const LAMPS: Lamp[] = [
  { at: place(-5, 9.5, 9), strength: 146, soft: 0.28 },
  { at: place(6, 5, 9), strength: 52, soft: 0.28 },
  { at: place(10, 4, -1), strength: 44, soft: 0.3 },
  { at: place(-10, 4, -2), strength: 43, soft: 0.3 },
];
const AMBIENT = 0.2;

/** What the gloss reflects: a panel is a rectangle facing the cube, with soft edges. */
interface Panel {
  at: Vec; width: number; height: number; glow: number; edge: number;
  /**
   * How much of it flat sides show. Rounded rims catch every lamp as a thin bright line, which is what makes
   * plastic look glossy, but a whole side must never turn white.
   */
  flat: number;
}
const PANELS: Panel[] = [
  { at: place(-3, 7, -10), width: 11, height: 6, glow: 1.6, edge: 0.25, flat: 0.32 },
  { at: place(-5, 11, 7), width: 7, height: 5, glow: 15, edge: 0.5, flat: 0.06 },
  { at: place(6, 5, 9), width: 4, height: 4, glow: 5, edge: 0.5, flat: 0.1 },
  { at: place(10, 4, -1), width: 1.4, height: 9, glow: 10, edge: 0.35, flat: 0.35 },
  { at: place(-10, 4, -2), width: 1.4, height: 9, glow: 10, edge: 0.35, flat: 0.35 },
];
/** Broad, dim glows. They give flat sides a gentle gradient without a visible lamp. */
const GLOWS: { towards: Vec; glow: number; tight: number }[] = [
  { towards: place(-0.35, 0.75, -1), glow: 0.12, tight: 4 },
  { towards: place(-1, -0.35, 0.55), glow: 0.3, tight: 5 },
  { towards: place(1, -0.3, 0.6), glow: 0.25, tight: 5 },
];

const panelCode = ({ at, width, height, glow, edge, flat }: Panel): string => {
  const out = unit([-at[0], -at[1], -at[2]]);
  const right = unit(cross([0, 1, 0], out));
  const up = cross(out, right);
  return `light += ${glsl(glow)} * mix(${glsl(flat)}, 1.0, curved) * panel(at, ray, ${vec(at)}, ${vec(right)}, ${vec(up)}, vec2(${glsl(width / 2)}, ${glsl(height / 2)}), ${glsl(edge)}, blur);`;
};

/** The studio as shader code. Everything is worked out per pixel, so there's no picture of it to load or store. */
export const STUDIO = /* glsl */ `
/* A matte surface's share of a lamp. A big lamp fades out past the horizon instead of stopping there. */
float soften(float c, float s) {
  return c > s ? c : c < -s ? 0.0 : (c + s) * (c + s) / (4.0 * s);
}
struct Lamp { vec3 at; float strength; float soft; };
const int LAMPS = ${LAMPS.length};
Lamp lamp(int i) {
${LAMPS.map(({ at, strength, soft }, i) => `  if (i == ${i}) return Lamp(${vec(at)}, ${glsl(strength)}, ${glsl(soft)});`).join('\n')}
  return Lamp(vec3(0.0), 0.0, 1.0);
}
const float AMBIENT = ${glsl(AMBIENT)};

/* How much of a panel a ray from the surface sees. Rougher surfaces blur it. */
float panel(vec3 at, vec3 ray, vec3 centre, vec3 right, vec3 up, vec2 size, float edge, float blur) {
  vec3 out_ = cross(right, up);
  float facing = dot(ray, out_);
  float t = dot(centre - at, out_) / facing;
  if (facing > -0.02 || t < 0.0) return 0.0;
  vec3 hit = at + ray * t - centre;
  vec2 d = abs(vec2(dot(hit, right), dot(hit, up))) - size;
  float b = edge + blur * t;
  vec2 seen = 1.0 - smoothstep(-b, b, d);
  vec2 thin = min(vec2(1.0), size / b);
  return seen.x * seen.y * thin.x * thin.y;
}
/* The light arriving along a ray. blur is 0 for a mirror, curved is 0 on a flat side. */
float studio(vec3 at, vec3 ray, float blur, float curved) {
  float light = 0.02;
${GLOWS.map(({ towards, glow, tight }) => `  light += ${glsl(glow)} * pow(max(dot(ray, ${vec(unit(towards))}), 0.0), ${glsl(tight)} / (1.0 + 4.0 * blur));`).join('\n')}
  ${PANELS.map(panelCode).join('\n  ')}
  return light;
}
`;
