/**
 * Soft light, worked out ahead of time: how much light reaches each point of each piece, through gaps and past a
 * turning layer, and the colour its neighbours pass on. It knows nothing about reflections.
 *
 * To use it from another renderer: put `SOFT_LIGHT` in a vertex shader, call `softLight`, and bind what
 * `StoredLight` holds. It gives light for matte surfaces (multiply by the surface's own colour), how open the
 * mirror direction is, and what blocks it. tools/photo/FORMAT.md describes the data.
 */
import { type Arrangement, CORE, INNER, SOURCES } from './arrange';
import { type Light, RECORD } from './files';
import { type Matrix, type Triple, apply, times } from './matrix';
import { LAMPS, PANELS, STUDIO, openLight } from './studio';
import { FACELETS } from '../../cube/state';

const PER_ROW = 256;
/** Share of the light on a glossy sticker that gets past its gloss, both ways, and on to its neighbours. */
const PASSED_ON = 0.83;
const LAMP_COUNT = LAMPS.length;
/** Which of the panels that show in reflections a lamp is part of, or -1. */
const MIRRORED = LAMPS.map(({ panel }) => PANELS.filter((p) => p.reflected).indexOf(panel));
if (MIRRORED.filter((k) => k >= 0).length !== 8 || Math.max(...MIRRORED) !== 1) throw new Error('The shaders expect two mirrored panels');
const number = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const vector = (v: readonly number[]) => `vec${v.length}(${v.map(number).join(', ')})`;

export const SOFT_LIGHT = /* glsl */ `
precision highp usampler2D;
uniform usampler2D storedLight;
/** One row for each piece and stored position, then one in the cube's own order: what each source looks like now, in linear light. */
uniform sampler2D sourceGlow;

const vec4 LAMP_AT[${LAMP_COUNT}] = vec4[](${LAMPS.map((l) => vector([...l.at, l.strength])).join(', ')});
const vec3 LAMP_FACING[${LAMP_COUNT}] = vec3[](${LAMPS.map((l) => vector(l.facing)).join(', ')});
const int MIRRORED[${LAMP_COUNT}] = int[](${MIRRORED.join(', ')});
const float AMBIENT = ${number(STUDIO.light.ambient)};

struct SoftLight {
  vec3 light;      // on a matte surface, colour from neighbours included
  float open;      // how much of the mirror direction is clear
  float around;    // the same for the directions around it, for a blurred reflection
  vec2 panels;     // how clear the way to each of the two panels is that show in reflections
  vec3 blocked;    // what stands in the mirror direction otherwise, as light coming from it
};

struct Record { uvec4 sky[4]; uvec4 thing[4]; };

Record readRecord(int number) {
  ivec2 at = ivec2(number % ${PER_ROW} * 8, number / ${PER_ROW});
  Record r;
  for (int i = 0; i < 4; i++) {
    r.sky[i] = texelFetch(storedLight, at + ivec2(i, 0), 0);
    r.thing[i] = texelFetch(storedLight, at + ivec2(i + 4, 0), 0);
  }
  return r;
}

float skyIn(Record r, int row, int column) {
  return float((r.sky[row >> 2][row & 3] >> uint(column * 2)) & 3u);
}

uint thingIn(Record r, int cell) {
  return (r.thing[cell >> 4][(cell >> 2) & 3] >> uint((cell & 3) * 8)) & 255u;
}

/** From a direction (x and y along the surface) to a place on the square map, 0 to 1. The opposite of to_disk in bake.py. */
vec2 toSquare(vec2 d) {
  float r = length(d);
  vec2 a = abs(d);
  if (r < 1e-5) return vec2(0.5);
  vec2 s = a.x > a.y ? vec2(r, r * 1.27323954 * atan(a.y / a.x)) : vec2(r * 1.27323954 * atan(a.x / a.y), r);
  return s * vec2(d.x < 0.0 ? -0.5 : 0.5, d.y < 0.0 ? -0.5 : 0.5) + 0.5;
}

/** How clear one direction is, smoothed between the four nearest cells. */
float skyTowards(Record r, vec2 square) {
  vec2 at = clamp(square * 16.0 - 0.5, 0.0, 15.0);
  ivec2 cell = min(ivec2(at), 14);
  vec2 f = at - vec2(cell);
  uint near = r.sky[cell.x >> 2][cell.x & 3] >> uint(cell.y * 2);
  int next = cell.x + 1;
  uint far = r.sky[next >> 2][next & 3] >> uint(cell.y * 2);
  return mix(mix(float(near & 3u), float(near >> 2 & 3u), f.y), mix(float(far & 3u), float(far >> 2 & 3u), f.y), f.x) / 3.0;
}

/** What blocks one direction, as the light it gives off. */
vec3 thingTowards(Record r, vec2 square, int glowRow, float inside) {
  vec2 at = clamp(square * 8.0 - 0.5, 0.0, 7.0);
  ivec2 cell = min(ivec2(at), 6);
  vec2 f = at - vec2(cell);
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 c = cell + ivec2(k & 1, k >> 1);
    uint thing = thingIn(r, c.x * 8 + c.y);
    if (thing == 63u) continue;
    float weight = ((k & 1) == 1 ? f.x : 1.0 - f.x) * ((k >> 1) == 1 ? f.y : 1.0 - f.y) + 1e-3;
    float lit = float(thing >> 6u) / 3.0;
    vec4 glow = texelFetch(sourceGlow, ivec2(int(thing & 63u), glowRow), 0);
    // Inner plastic would show as a pale patch in the gloss beside it, so reflections see it as near black.
    vec3 seen = glow.a > 0.0 ? vec3(${number(STUDIO.inner.reflectedAs)}) * inside : glow.rgb;
    sum += vec4(seen * lit * lit, 1.0) * weight;
  }
  return sum.a > 0.0 ? sum.rgb / sum.a : vec3(0.0);
}

/** Everything one stored position says about this point. */
SoftLight fromRecord(int number, int glowRow, vec4 lamps[${LAMP_COUNT}], vec2 mirror, float inside) {
  Record r = readRecord(number);
  SoftLight s;
  float sky = 0.0;
  vec3 passedOn = vec3(0.0);
  for (int i = 0; i < 8; i++) for (int j = 0; j < 8; j++) {
    uint thing = thingIn(r, i * 8 + j);
    if (thing == 63u) { sky += 12.0; continue; }
    float clear = skyIn(r, i * 2, j * 2) + skyIn(r, i * 2, j * 2 + 1) + skyIn(r, i * 2 + 1, j * 2) + skyIn(r, i * 2 + 1, j * 2 + 1);
    sky += clear;
    float lit = float(thing >> 6u) / 3.0;
    vec4 glow = texelFetch(sourceGlow, ivec2(int(thing & 63u), glowRow), 0);
    passedOn += (1.0 - clear / 12.0) * lit * lit * (glow.a > 0.0 ? glow.rgb * inside : glow.rgb);
  }
  float direct = AMBIENT * sky / 768.0;
  s.panels = vec2(0.0);
  for (int i = 0; i < ${LAMP_COUNT}; i++) if (lamps[i].z > 0.0) {
    float clear = skyTowards(r, lamps[i].xy);
    direct += lamps[i].z * clear;
    if (MIRRORED[i] >= 0) s.panels[MIRRORED[i]] += clear * 0.25;
  }
  s.light = passedOn / 64.0 + direct;
  s.open = skyTowards(r, mirror);
  s.around = 0.2 * (s.open + skyTowards(r, mirror + vec2(0.1, 0.0)) + skyTowards(r, mirror - vec2(0.1, 0.0))
    + skyTowards(r, mirror + vec2(0.0, 0.1)) + skyTowards(r, mirror - vec2(0.0, 0.1)));
  s.blocked = thingTowards(r, mirror, glowRow, inside);
  return s;
}

/**
 * place, normal: this point in the studio. turned: from the piece's own axes to the studio's. own: its normal in its own
 * axes. mirrored: the way the eye's line bounces off. records: where this point's two records are. rows: their rows in
 * sourceGlow. between: 0 for the first record, 1 for the second.
 */
SoftLight softLight(vec3 place, vec3 normal, mat3 turned, vec3 own, vec3 mirrored, ivec2 records, ivec2 rows, float between) {
  // The same frame around the normal as in trace.cpp.
  float g = own.z >= 0.0 ? 1.0 : -1.0;
  float a = -1.0 / (g + own.z);
  float b = own.x * own.y * a;
  mat3 across = turned * mat3(vec3(1.0 + g * own.x * own.x * a, g * b, -g * own.x), vec3(b, g + own.y * own.y * a, -own.y), own);
  vec4 lamps[${LAMP_COUNT}];
  float inside = AMBIENT;
  vec3 out_ = normalize(place);
  for (int i = 0; i < ${LAMP_COUNT}; i++) {
    vec3 d = LAMP_AT[i].xyz - place;
    float far = 1.0 / dot(d, d);
    d *= sqrt(far);
    float strength = max(0.0, -dot(d, LAMP_FACING[i])) * LAMP_AT[i].w * far;
    lamps[i] = vec4(toSquare(vec2(dot(d, across[0]), dot(d, across[1]))), max(0.0, dot(d, normal)) * strength, 0.0);
    inside += max(0.0, dot(d, out_)) * strength;
  }
  vec2 mirror = toSquare(vec2(dot(mirrored, across[0]), dot(mirrored, across[1])));
  SoftLight s = fromRecord(records.x, rows.x, lamps, mirror, inside);
  if (between > 0.0) {
    SoftLight t = fromRecord(records.y, rows.y, lamps, mirror, inside);
    s.light = mix(s.light, t.light, between);
    s.blocked = mix(s.blocked, t.blocked, between);
    s.open = mix(s.open, t.open, between);
    s.around = mix(s.around, t.around, between);
    s.panels = mix(s.panels, t.panels, between);
  }
  return s;
}
`;

/** The stored light on the graphics card, and the present colours of everything that can pass light on. */
export class StoredLight {
  readonly records: WebGLTexture;
  readonly glow: WebGLTexture;
  private readonly rows: Float32Array;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly light: Light, pieces: number) {
    const count = light.records.length / RECORD;
    const height = Math.ceil(count / PER_ROW);
    const texels = new Uint32Array(PER_ROW * 8 * 4 * height);
    new Uint8Array(texels.buffer).set(light.records);
    this.records = texture(gl);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, PER_ROW * 8, height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PER_ROW * 8, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, texels);
    this.rows = new Float32Array((pieces * 2 + 1) * SOURCES * 4);
    this.glow = texture(gl);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SOURCES, pieces * 2 + 1);
  }

  /** Where a table's first record is. */
  start(table: number): number { return this.light.starts[table]; }

  /** `colours` are the 54 stickers as they look now, then the inner plastic and the core. `toStudio` is how the cube is held. */
  update({ pieces, spin }: Arrangement, toStudio: Matrix, colours: readonly Triple[]): void {
    const { gl, rows } = this;
    const turning = times(toStudio, spin);
    const moving = new Set(pieces.filter((p) => p.moving).flatMap((p) => p.stickers));
    const glow = FACELETS.map(({ position, normal }, i) => {
      const lies = moving.has(i) ? turning : toStudio;
      const at = apply(lies, [position[0] + normal[0] / 2, position[1] + normal[1] / 2, position[2] + normal[2] / 2]);
      const light = openLight(at, apply(lies, normal));
      return colours[i].map((c) => c * light * PASSED_ON);
    });
    pieces.forEach(({ light }, i) => light.forEach(({ sources }, k) => {
      const row = (i * 2 + k) * SOURCES * 4;
      for (let s = 0; s < SOURCES; s++) {
        const inside = s === INNER || s === CORE;
        rows.set(inside ? colours[s] : glow[sources[s]], row + s * 4);
        // Inner surfaces have no side of their own: the shader lights them by where they are.
        rows[row + s * 4 + 3] = inside ? 1 : 0;
      }
    }));
    // The last row is for looking stickers up by their own number, and the inner plastic.
    const last = pieces.length * 2 * SOURCES;
    glow.forEach((c, s) => rows.set(c, (last + s) * 4));
    rows.set(colours[INNER], (last + INNER) * 4);
    gl.bindTexture(gl.TEXTURE_2D, this.glow);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SOURCES, pieces.length * 2 + 1, gl.RGBA, gl.FLOAT, rows);
  }

  dispose(): void {
    this.gl.deleteTexture(this.records);
    this.gl.deleteTexture(this.glow);
  }
}

function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const made = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return made;
}
