/** The numbers of the studio in the form the renderer uses. Change them in studio.json, which Blender reads too. */
import studio from './studio.json';
import { type Triple, cross, plus, scale, unit } from './matrix';

export type Colour = keyof typeof studio.colours;
export const STUDIO = studio;
export const COLOUR_OF: Record<string, Colour> = { U: 'W', R: 'R', F: 'G', D: 'Y', L: 'O', B: 'B' };

/** From a screen colour to linear light. */
export function linear(hex: string): Triple {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return [r, g, b];
}

export interface Panel {
  at: Triple;
  /** Unit vectors along its width and height, and towards the cube. */
  across: Triple;
  up: Triple;
  facing: Triple;
  size: readonly [number, number];
  radiance: number;
  reflected: boolean;
}

export const PANELS: readonly Panel[] = studio.light.panels.map(({ at, size, watts, reflected }) => {
  const away = unit(at as unknown as Triple);
  const across = unit(cross([0, 1, 0], away));
  return {
    at: at as unknown as Triple, across, up: cross(away, across), facing: scale(away, -1),
    size: size as unknown as [number, number], radiance: watts / (Math.PI * size[0] * size[1]), reflected,
  };
});

/** Points spread over the panels that stand in for them when lighting matte surfaces, with the strength of each. */
export const LAMPS: readonly { at: Triple; facing: Triple; strength: number; panel: Panel }[] = PANELS.flatMap((panel) => {
  const [w, h] = panel.size;
  const columns = w < 3 ? 1 : 2;
  const rows = w < 3 ? 4 : 2;
  return Array.from({ length: columns * rows }, (_, i) => {
    const x = ((i % columns) + 0.5) / columns - 0.5;
    const y = (Math.floor(i / columns) + 0.5) / rows - 0.5;
    return {
      at: plus(panel.at, plus(scale(panel.across, x * w), scale(panel.up, y * h))),
      facing: panel.facing,
      // Divided by pi here once, so light times colour is what leaves a matte surface.
      strength: panel.radiance * w * h / (columns * rows) / Math.PI,
      panel,
    };
  });
});

/** Light on a matte surface with nothing in its way. */
export function openLight(at: Triple, facing: Triple): number {
  let sum = studio.light.ambient;
  for (const lamp of LAMPS) {
    const d = plus(lamp.at, scale(at, -1));
    const far = Math.hypot(...d);
    const slant = (facing[0] * d[0] + facing[1] * d[1] + facing[2] * d[2]) / far;
    const lampSlant = -(lamp.facing[0] * d[0] + lamp.facing[1] * d[1] + lamp.facing[2] * d[2]) / far;
    sum += Math.max(0, slant) * Math.max(0, lampSlant) * lamp.strength / (far * far);
  }
  return sum;
}
