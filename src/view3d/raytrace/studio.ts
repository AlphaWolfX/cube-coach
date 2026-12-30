/**
 * The dark studio: camera, lights and plastic, all as plain numbers, so a look
 * can be changed without touching a shader. Same shape as the shared
 * `studio.json` that the Blender pictures are made from.
 *
 * x right, y up, z towards the camera (level). One piece is one unit wide.
 */
export type Triple = readonly [number, number, number];

export interface Panel {
  at: Triple;
  /** Width across, height at right angles to it. The panel faces the centre. */
  size: readonly [number, number];
  /** Watts, as Blender counts them for an area light. */
  watts: number;
  /** Whether glossy surfaces mirror it. Only thin strips should be. */
  reflected: boolean;
}

/** A soft patch only reflections see: strength * max(0, cos) ^ tightness. */
export interface Patch { towards: Triple; strength: number; tightness: number }

export interface Light {
  panels: readonly Panel[];
  patches: readonly Patch[];
  /** Even light from everywhere, on matt surfaces only. */
  ambient: number;
  /** What takes its place in reflections. */
  sheen: number;
}

export interface Studio {
  camera: { distance: number; elevation: number; /** Units across the picture, at the centre. */ field: number };
  /** Degrees the held cube is turned, so three sides show. */
  yaw: number;
  light: Light;
  /** Used while some pieces are black: dimmer reflections, so black stays black. */
  blackLight: Light;
  /** sRGB, by colour letter. */
  colours: Record<'W' | 'Y' | 'G' | 'B' | 'R' | 'O', string>;
  mark: string;
  shell: { ior: number; roughness: number; coat: number };
  inner: { colour: string; roughness: number; coat: number };
  core: { colour: string; roughness: number };
  black: { colour: string; edge: string; roughness: number; specular: number; coat: number; inner: string; core: string };
}

export const STUDIO: Studio = {
  camera: { distance: 17, elevation: 32, field: 5.55 },
  yaw: -40,
  light: {
    panels: [
      { at: [-5, 11, 7], size: [7, 5], watts: 1500, reflected: false },
      { at: [6, 5, 9], size: [6, 6], watts: 420, reflected: false },
      { at: [10, 4, -1], size: [1.4, 9], watts: 420, reflected: true },
      { at: [-10, 4, -2], size: [1.4, 9], watts: 420, reflected: true },
    ],
    ambient: 0.16,
    sheen: 0.03,
    patches: [
      { towards: [-0.35, 0.75, -1], strength: 0.85, tightness: 7 },
      { towards: [-1, -0.35, 0.55], strength: 0.6, tightness: 6 },
      { towards: [1, -0.3, 0.6], strength: 0.5, tightness: 6 },
    ],
  },
  blackLight: {
    panels: [
      { at: [-5, 11, 7], size: [8, 6], watts: 1500, reflected: false },
      { at: [6, 4, 9], size: [7, 7], watts: 480, reflected: false },
      { at: [10, 4, -1], size: [1.4, 9], watts: 330, reflected: true },
      { at: [-10, 4, -2], size: [1.4, 9], watts: 330, reflected: true },
    ],
    ambient: 0.24,
    sheen: 0.01,
    patches: [
      { towards: [-0.35, 0.75, -1], strength: 0.36, tightness: 5 },
      { towards: [-1, -0.35, 0.55], strength: 0.22, tightness: 5 },
      { towards: [1, -0.3, 0.6], strength: 0.16, tightness: 5 },
    ],
  },
  colours: { W: '#eeeeec', Y: '#ffec00', G: '#12bf1c', B: '#0063d8', R: '#d8100c', O: '#ff7600' },
  mark: '#0b3fe6',
  shell: { ior: 1.49, roughness: 0.34, coat: 1 },
  inner: { colour: '#b4b6b9', roughness: 0.55, coat: 0.15 },
  core: { colour: '#3a3c40', roughness: 0.5 },
  black: {
    colour: '#232528', edge: '#2c2f33', roughness: 0.36, specular: 0.45, coat: 0.35, inner: '#17181b', core: '#101113',
  },
};

/** sRGB hex to linear light. */
export function linear(hex: string): Triple {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}
