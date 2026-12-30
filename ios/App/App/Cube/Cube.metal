// The cube, drawn in one frame with no noise and nothing left to settle.
//
// Light comes from a fixed studio: four large panels, an even glow, and a few soft patches that only
// reflections see. Each frame:
//   1. shadowVertex   depth maps from many points spread over the panels and the sky around the cube
//   2. gather*        light on every piece, stored coarsely, then bounced between the pieces
//   3. frontFragment  which piece each pixel shows
//      cubeFragment   every pixel, once, adds up all those points of light, the bounced light and one traced reflection
//      edgeFragment   the same colours again with four samples a pixel, for smooth edges
//   4. finishFragment tone mapping
// Lengths are in pieces: one piece is 1 wide. Studio axes: x right, y up, z towards the camera.
#include <metal_stdlib>
using namespace metal;

// MARK: Layout shared with CubeRenderer.swift. Everything is made of 16-byte rows.

struct Light {
  float4x4 map;     // studio to this light's own square of the depth picture
  float4 at;        // panel point, or direction to the sky; w: strength
  float4 facing;    // which way the panel faces; w: strength in reflections
  float4 strip;     // x: which strip (or -1), y: place along it, z: spacing
};

struct Piece {
  float4x4 place;   // the piece's own axes to the studio
  float4 x, y, z;   // linear colours of its outward sides
  float4 look;      // x: kind (0 corner, 1 edge, 2 centre, 3 core), y: how black, z: has the mark, w: 0
};

struct Studio {
  float4x4 view;    // studio to screen
  float4x4 back;    // and the other way
  float4 eye;
  float4 slab[9];   // three rotations, three columns each: layers -1, 0 and 1 along the axis
  float4 axis;      // turning axis in the cube's own axes; w: 1 while something is turned
  float4 count;     // panel points, sky points, sky light, skip depth maps where nothing is in the way
  float4 patch[3];  // soft patches that reflections see: direction, strength
  float4 tight;     // their tightness; w: the even level
  float4 strip[8];  // two strips: centre and radiance, half width, half length, which way it faces
  float4 shell;     // alpha, ior, coat, ior of the coat
  float4 inner;     // colour, alpha
  float4 black;     // colour, alpha
  float4 blackEdge; // colour, coat
  float4 blackInner;// colour, ior
  float4 more;      // coat of the inner plastic, how it looks in reflections, how strongly black pieces reflect, and the lights in their flat sides
  float4 frost;     // hidden walls: how much of the piece's own colours they take on, the honeycomb's lines, their relief, light coming through
  float4 mark;      // colour
  float4 finish;    // exposure, 1 for Display P3, 0, softness
};

struct MeshVertex { short at[4]; };

constant float H = 0.4945;
constant int CORE = 13;
constant float GRAZE = 0.03;
constant float2 DIMPLE = float2(0.31, 0.065);  // how far from the middle, and how wide

// MARK: The exact shape of the pieces, folded so that every piece points outward along +

static float rounded(float3 u, float r) {
  return length(max(u, 0.0f)) + min(max3(u.x, u.y, u.z), 0.0f) - r;
}

static float squircle(float a, float b, float r, float p) {
  float u = max(a + r, 0.0f), v = max(b + r, 0.0f);
  float inside = min(max(a, b) + r, 0.0f) - r;
  return u > 0 && v > 0 ? pow(pow(u, p) + pow(v, p), 1 / p) + inside : max(u, v) + inside;
}

static float shape(int kind, float3 q) {
  const float r = 0.05, k = 0.014;
  float3 s = q * q;
  if (kind == 0) {
    float3 outer = q - H + k * float3(s.y + s.z, s.x + s.z, s.x + s.y);
    return rounded(max(outer, -q - H) + r, r);
  }
  if (kind == 1) {
    float y = abs(q.y) - H;
    float tongue = max(squircle(-q.x - H, y, 0.39, 2.4), squircle(-q.z - H, y, 0.39, 2.4));
    return rounded(float3(q.z - H + k * (s.x + s.y), q.x - H + k * (s.y + s.z), tongue) + r, r);
  }
  if (kind == 2) {
    float side = squircle(abs(q.x) - 0.4895, abs(q.y) - 0.4895, 0.40, 2.25);
    float top = q.z - 0.503 + 0.045 * (s.x + s.y);
    float d = length(max(float2(top, side) + 0.06f, 0.0f)) + min(max(top, side) + 0.06f, 0.0f) - 0.06f;
    return max(d, -q.z - 0.42f);
  }
  return length(q) - 1.15;
}

/// The same with the four dimples of a centre piece, which only matter up close.
static float detailed(int kind, float3 q) {
  float d = shape(kind, q);
  if (kind != 2) return d;
  float hollow = DIMPLE.y - length(float3(abs(q.x) - DIMPLE.x, abs(q.y) - DIMPLE.x, q.z - 0.5f));
  float2 u = float2(d, hollow) + 0.012f;
  return length(max(u, 0.0f)) + min(max(u.x, u.y), 0.0f) - 0.012f;
}

/// Which way the surface faces at `q`. Exact at every pixel, so the triangles underneath never show.
static float3 slope(int kind, float3 q) {
  const float e = 1.5e-3;
  float a = detailed(kind, q + float3(e, -e, -e)), b = detailed(kind, q + float3(-e, -e, e));
  float c = detailed(kind, q + float3(-e, e, -e)), d = detailed(kind, q + float3(e, e, e));
  return normalize(float3(a - b - c + d, c + d - a - b, b + d - a - c));
}

/// Whether `q` is on one of the slightly domed outer sides, well away from its edges and dimples, and if so which one.
static bool onDome(int kind, float3 q, thread float3 &side) {
  // The width of the rounded edges and a little more, so that the pixels next to this one are on the same dome.
  const float edge = 0.055;
  if (kind == 3) return false;
  float3 s = q * q, u = q - H + 0.014f * float3(s.y + s.z, s.x + s.z, s.x + s.y) + edge;
  if (kind == 2) {
    side = float3(0, 0, 1);
    return u.z > 0 && squircle(abs(q.x) - 0.4895f, abs(q.y) - 0.4895f, 0.40, 2.25) < -edge - 0.01f && length(abs(q.xy) - DIMPLE.x) > DIMPLE.y + 0.02f;
  }
  if (kind == 1) {
    float y = abs(q.y) - H;
    u.y = max(squircle(-q.x - H, y, 0.39, 2.4), squircle(-q.z - H, y, 0.39, 2.4)) + edge;
    if (u.y > 0) return false;
  }
  side = float3(u.x > 0 ? 1 : 0, u.y > 0 ? 1 : 0, u.z > 0 ? 1 : 0);
  return side.x + side.y + side.z == 1 && min3(q.x, q.y, q.z) > edge - H;
}

/// The same as `slope`, but much quicker.
static float3 domed(int kind, float3 q, float3 side) {
  return normalize(side + (kind == 2 ? 0.09f : 0.028f) * q * (1 - side));
}

static int kindOf(int3 cell) { return 3 - int(cell.x != 0) - int(cell.y != 0) - int(cell.z != 0); }
static int indexOf(int3 cell) { return (cell.x + 1) * 9 + (cell.y + 1) * 3 + cell.z + 1; }

/// Points any slot's piece along +x +y +z (corner), +x +z (edge) or +z (centre). All three are mirror images of themselves.
static float3 fold(int3 cell, int kind, float3 q) {
  float3 c = float3(cell);
  if (kind == 0) return q * c;
  if (kind == 1) return cell.y == 0 ? float3(q.x * c.x, q.y, q.z * c.z)
    : cell.x == 0 ? float3(q.y * c.y, q.x, q.z * c.z) : float3(q.x * c.x, q.z, q.y * c.y);
  return cell.z != 0 ? float3(q.x, q.y, q.z * c.z) : cell.x != 0 ? float3(q.y, q.z, q.x * c.x) : float3(q.x, q.z, q.y * c.y);
}

// MARK: Following a ray through the cube

struct Hit {
  int piece;     // -1: it got away
  float3 at;     // studio
  float open;    // smallest clearance over distance: how close it came to touching something
};

static float3x3 slabAxes(constant Studio &s, int k) {
  return float3x3(s.slab[k * 3 + 3].xyz, s.slab[k * 3 + 4].xyz, s.slab[k * 3 + 5].xyz);
}

static Hit follow(constant Studio &s, float3 from, float3 towards, int own, int steps) {
  Hit hit;
  hit.piece = -1;
  hit.at = from;
  hit.open = 1;
  float3 axis = s.axis.xyz;
  bool turned = s.axis.w > 0;
  // All three layers share the axis, so the height along it is the same in each of them.
  float3x3 middle = slabAxes(s, 0);
  float rise = dot(from * middle, axis), climb = dot(towards * middle, axis);
  float t = 0.002;
  int k = -9;
  float3 o = from, d = towards;
  for (int i = 0; i < steps; i++) {
    int now = clamp(int(rint(rise + climb * t)), -1, 1);
    if (now != k) {
      k = now;
      float3x3 m = slabAxes(s, k);
      o = from * m;
      d = towards * m;
    }
    float3 p = o + d * t;
    float3 near = clamp(rint(p), -1.0f, 1.0f);
    near = near * (1 - abs(axis)) + axis * float(k);
    float3 q = p - near;
    // Where the ray leaves this cell, if there's another one that way.
    float ahead = 1e9;
    bool beside = false;
    for (int a = 0; a < 3; a++) {
      if (abs(d[a]) < 1e-6f) continue;
      float side = d[a] > 0 ? 1 : -1;
      if (near[a] * side < 0.5f) ahead = min(ahead, (side * 0.5f - q[a]) / d[a]);
      else if (q[a] * side > 0.53f) {
        if (!turned || axis[a] > 0) return hit;
        beside = true;
      }
    }
    // Out through the side of its layer: there's nothing more until the next one.
    if (beside) {
      if (abs(climb) < 1e-6f || float(k) * climb > 0) return hit;
      t = max(t, (float(k) + (climb > 0 ? 0.5f : -0.5f) - rise) / climb) + 0.0015f;
      continue;
    }
    if (dot(p, d) > 0 && dot(p, p) > 6.9f) return hit;
    int3 cell = int3(near);
    int piece = indexOf(cell);
    float gap = own == CORE ? 1e9f : length(p) - 1.15f;
    if (piece == own || piece == CORE) {
      if (ahead > 1e8f && dot(p, d) > 0) return hit;
      piece = CORE;
    } else {
      int kind = kindOf(cell);
      float away = shape(kind, fold(cell, kind, q));
      if (away < gap) gap = away; else piece = CORE;
    }
    if (gap < 0.0015f) {
      hit.piece = piece;
      hit.at = from + towards * t;
      hit.open = 0;
      return hit;
    }
    hit.open = min(hit.open, gap / t);
    t += min(max(gap, 0.004f), max(ahead, 0.0f) + 0.0015f);
  }
  return hit;
}

/// Studio point to a piece's own axes.
static float3 inside(constant Piece &piece, float3 p) {
  p -= piece.place[3].xyz;
  return float3(dot(p, piece.place[0].xyz), dot(p, piece.place[1].xyz), dot(p, piece.place[2].xyz));
}

// MARK: Plastic

/// 1 on the lines of a honeycomb whose cells are 1 wide, 0 inside them.
static float ridge(float2 p, float width) {
  const float r3 = 1.7320508;
  float2 a = abs(p - float2(1, r3) * rint(p / float2(1, r3)));
  float2 b = abs(float2(0.5, r3 / 2) - a);
  float d = min(max(a.x * 0.5f + a.y * r3 / 2, a.x), max(b.x * 0.5f + b.y * r3 / 2, b.x));
  return 1 - smoothstep(0.0f, width, 0.5f - d);
}

/// The honeycomb on a flat wall, with the wall's two directions in the piece's own axes. 7 cells to a piece.
static float2 onWall(float3 q, float3 qn, thread int &side) {
  float3 a = abs(qn);
  side = a.x > 0.9f ? 0 : a.y > 0.9f ? 1 : 2;
  return (side == 0 ? q.yz : side == 1 ? q.zx : q.xy) * 7;
}

/// Lines get wider and fainter where they'd be finer than a pixel (`w`).
static float lines(float3 q, float3 qn, float w) {
  int side;
  float2 p = onWall(q, qn, side);
  float width = max(0.05f, 7 * w);
  return width > 0.4f ? 0.1f : ridge(p, width) * 0.05f / width;
}

/// How much a wall with the honeycomb moulded into it slopes away from flat, in the piece's own axes.
static float3 relief(float3 q, float3 qn, float w) {
  int side;
  float2 p = onWall(q, qn, side);
  float e = max(0.03f, 5 * w);
  float2 g = saturate(1.6f - 14 * w) * float2(ridge(p + float2(e, 0), 0.08) - ridge(p - float2(e, 0), 0.08), ridge(p + float2(0, e), 0.08) - ridge(p - float2(0, e), 0.08));
  return side == 0 ? float3(0, g) : side == 1 ? float3(g.y, 0, g.x) : float3(g, 0);
}

struct Plastic { float3 colour; float alpha, ior, coat, skin; };

static float fresnel(float c, float n) {
  float g = sqrt(max(n * n - 1 + c * c, 0.0f));
  float a = (g - c) / (g + c), b = (c * (g + c) - 1) / (c * (g - c) + 1);
  return 0.5f * a * a * (1 + b * b);
}

/// How much a rough coat of plastic reflects in total.
static float sheen(float c, float n, float alpha) { return fresnel(sqrt(c * c + 0.35f * alpha * (1 - c)), n); }

static float over(float v, float width) { return saturate(v / max(width, 1e-5f) + 0.5f); }

/// What the plastic is like at a point `q` of a piece. `w` is the size of a pixel there, to keep edges between colours smooth.
static Plastic plastic(constant Studio &s, constant Piece &piece, float3 q, float3 n, float w, float mark) {
  int kind = int(piece.look.x);
  Plastic m;
  m.colour = piece.x.xyz;
  float skin, glow = 0, cell = 0;
  float3 own = piece.x.xyz;
  if (kind == 0) {
    float3 c = mix(piece.y.xyz, piece.x.xyz, over(q.x - q.y, w));
    float top = max(q.x, q.y);
    m.colour = mix(c, piece.z.xyz, over(q.z - top, w));
    top = max(top, q.z);
    float low = min3(q.x, q.y, q.z), middle = q.x + q.y + q.z - top - low;
    // The coloured shell reaches deeper down the tips that show in the star openings, as far as the opening beside it is
    // wide, and the white plastic below keeps some of its colour. So a cube at rest shows no white in there.
    float deep = min(0.28f, 0.05f + 0.39f * pow(saturate((0.39f - H - middle) / 0.39f), 2.4f));
    skin = over(top - H + deep, w);
    glow = 0.85f * (1 - smoothstep(-0.34f, -0.14f, middle)) * smoothstep(H - 0.75f, H - 0.35f, top);
    own = (piece.x.xyz + piece.y.xyz + piece.z.xyz) / 3;
    if (skin < 1) cell = lines(q, n, w);
  } else if (kind == 1) {
    m.colour = mix(piece.x.xyz, piece.z.xyz, over(q.z - q.x, w));
    skin = over(max(q.x, q.z) - mix(H - 0.42f, H - 0.05f, over(abs(q.y) - 0.482f, w)), w);
    own = (piece.x.xyz + piece.z.xyz) / 2;
  } else if (kind == 2) {
    m.colour = mix(piece.z.xyz, s.mark.xyz, mark * piece.look.z * float(q.z > 0.45f));
    skin = over(q.z - (H - 0.30f), w);
    own = piece.z.xyz;
  } else {
    m.alpha = 0.25; m.ior = 1.45; m.coat = 0; m.skin = 1;
    return m;
  }
  float black = piece.look.y;
  float curve = saturate((0.985f - max3(abs(n.x), abs(n.y), abs(n.z))) / 0.185f);
  float3 dark = mix(s.black.xyz, s.blackEdge.xyz, curve);
  m.colour = mix(m.colour, dark, black);
  float3 frosted = mix(mix(mix(s.inner.xyz, own, s.frost.x), s.blackInner.xyz, black), m.colour, glow);
  m.colour = mix(frosted * mix(1.0f, s.frost.y, cell), m.colour, skin);
  m.skin = skin;
  m.alpha = mix(mix(s.inner.w, s.shell.x, skin), s.black.w, black);
  m.coat = mix(mix(s.more.x, s.shell.z, skin), s.blackEdge.w, black);
  m.ior = mix(s.shell.y, s.blackInner.w, black);
  return m;
}

// MARK: Light

struct Lit { float light, gloss, sky; bool clear; float2 strips; };

constexpr sampler shadowSampler(filter::linear, address::clamp_to_edge, compare_func::less_equal);
constexpr sampler smooth(filter::linear, address::clamp_to_edge);
constexpr sampler sharp(filter::linear, mip_filter::linear, address::clamp_to_edge, max_anisotropy(8));

/// Whether a point of light can be seen from `p`. The simple shapes in the depth maps have flat sides, so where light only
/// grazes a curve (`nl` near 0) the test starts a little closer to the light, or their corners would show as stripes.
static float seen(depth2d<float> maps, constant Light &l, float3 p, float3 towards, float nl) {
  p += towards * (GRAZE * saturate(1 - 2.5f * nl));
  float4 c = l.map * float4(p, 1);
  return maps.sample_compare(shadowSampler, c.xy / c.w * float2(0.5f, -0.5f) + 0.5f, c.z / c.w, level(0));
}

/// Adds up every point of light. With `clear`, nothing is in the way and the depth maps aren't needed. `v` and `alpha` are for the soft gloss of the strips; alpha 0 leaves it out.
/// Whether light from `l` gets into a dimple (centre `dent.xyz`) at `p`. It has to come in through the opening.
/// `dent.w` fades this out over the dimple's rounded rim.
static float intoDimple(float3 p, float3 l, float4 dent, float3 out) {
  float3 e = p - dent.xyz;
  return 1 - dent.w * (1 - smoothstep(-0.024f, 0.004f, dot(e - 2 * dot(e, l) * l, out)));
}

static Lit gatherLight(constant Studio &s, constant Light *lights, depth2d<float> maps,
                       float3 p, float3 n, float3 v, float alpha, float ior, float2 along, float4 dent, float3 out, bool clear) {
  Lit r;
  r.clear = true;
  r.strips = float2(0);
  int panels = int(s.count.x), sky = int(s.count.y);
  float nv = max(dot(n, v), 1e-3f);
  float a2 = alpha * alpha;
  float lv = sqrt(a2 + (1 - a2) * nv * nv);
  float sum = 0, gloss = 0;
  for (int i = 0; i < panels; i++) {
    float3 l = lights[i].at.xyz - p;
    float d2 = dot(l, l);
    l *= rsqrt(d2);
    float nl = dot(n, l);
    int strip = int(lights[i].strip.x);
    if (nl <= 0 && strip < 0) continue;
    float open = clear ? 1 : seen(maps, lights[i], p, l, nl);
    if (dent.w > 0) open *= intoDimple(p, l, dent, out);
    if (strip >= 0) {
      float gap = lights[i].strip.z, last = 1 - gap / 2;
      r.strips[strip] += open * max(0.0f, 1 - abs(clamp(along[strip], -last, last) - lights[i].strip.y) / gap);
    }
    if (nl <= 0) continue;
    r.clear = r.clear && open == 1;
    float size = max(-dot(l, lights[i].facing.xyz), 0.0f) / d2 * open;
    sum += lights[i].at.w * size * nl;
    if (alpha > 0 && lights[i].facing.w > 0) {
      float3 h = normalize(l + v);
      float nh = dot(n, h), t = nh * nh * (a2 - 1) + 1;
      float g = 0.5f / (nl * lv + nv * sqrt(a2 + (1 - a2) * nl * nl));
      gloss += lights[i].facing.w * size * nl * a2 / (M_PI_F * t * t) * g * fresnel(max(dot(h, v), 0.0f), ior);
    }
  }
  float open = 0, all = 0;
  for (int i = panels; i < panels + sky; i++) {
    float3 l = lights[i].at.xyz;
    float nl = dot(n, l);
    if (nl <= 0) continue;
    float o = clear ? 1 : seen(maps, lights[i], p, l, nl);
    r.clear = r.clear && o == 1;
    if (dent.w > 0) o *= intoDimple(p, l, dent, out);
    open += nl * o;
    all += nl;
  }
  r.sky = open / max(all, 1e-4f);
  r.light = sum + M_PI_F * s.count.z * r.sky;
  r.gloss = gloss;
  return r;
}

/// The soft patches a reflection sees where there's no piece in the way. `spread` widens them for rougher plastic.
static float patches(constant Studio &s, float3 d, float spread) {
  float sum = s.tight.w;
  for (int i = 0; i < 3; i++) {
    float k = s.tight[i], wide = k / (1 + k * spread);
    sum += s.patch[i].w * wide / k * pow(max(dot(d, s.patch[i].xyz), 1e-4f), wide);
  }
  return sum;
}

/// How much of a pixel's reflection a strip fills, and where along it (-1 to 1) the pixel looks. `rx` and `ry` are how much
/// the reflection turns from this pixel to the next, so a strip can't sparkle on tight curves.
static float inStrip(constant Studio &s, int i, float3 p, float3 r, float3 rx, float3 ry, float blur, thread float &along) {
  float3 c = s.strip[i * 4].xyz - p, u = s.strip[i * 4 + 1].xyz, v = s.strip[i * 4 + 2].xyz, f = s.strip[i * 4 + 3].xyz;
  float towards = -dot(r, f), hu = length(u), hv = length(v);
  along = 0;
  if (towards < 0.02f) return 0;
  // Where the reflection meets the strip's plane, and how far that point moves from pixel to pixel.
  float far = -dot(c, f) / towards;
  float3 at = r * far - c, x = far * (rx + r * (dot(rx, f) / towards)), y = far * (ry + r * (dot(ry, f) / towards));
  float3 du = u / hu, dv = v / hv;
  float au = dot(at, du), av = dot(at, dv);
  blur *= far;
  float wu = length(float3(dot(x, du), dot(y, du), blur * length(float2(1, dot(r, du) / towards))));
  float wv = length(float3(dot(x, dv), dot(y, dv), blur * length(float2(1, dot(r, dv) / towards))));
  along = clamp(av / hv, -1.0f, 1.0f);
  float fu = saturate((hu - au) / wu + 0.5f) + saturate((hu + au) / wu + 0.5f) - 1;
  float fv = saturate((hv - av) / wv + 0.5f) + saturate((hv + av) / wv + 0.5f) - 1;
  return max(fu, 0.0f) * max(fv, 0.0f);
}

// MARK: 1. Depth maps

struct ShadowOut { float4 at [[position]]; };

static float3 unpack(constant MeshVertex &v) { return float3(v.at[0], v.at[1], v.at[2]) * (0.6f / 32767.0f); }

vertex ShadowOut shadowVertex(uint id [[vertex_id]], uint instance [[instance_id]],
                              constant MeshVertex *mesh [[buffer(0)]], constant Piece *pieces [[buffer(1)]],
                              constant Light *lights [[buffer(2)]], constant uint *list [[buffer(3)]], constant uint &count [[buffer(4)]]) {
  ShadowOut o;
  constant Piece &piece = pieces[list[instance % count]];
  float3 q = unpack(mesh[id]) * (piece.look.x > 2.5f ? 2.0f : 1.0f);
  o.at = lights[instance / count].map * (piece.place * float4(q, 1));
  return o;
}

// MARK: 2. Light on the pieces, stored coarsely

// Each piece is wrapped in a small cube, and its six sides lie next to each other in one row of the picture.
// Every side has a border one texel wide that goes on round the corner, so nothing shows where two sides meet.

/// The middle of a texel, on the cube around the piece.
static float3 cubePoint(uint face, float2 uv) {
  float3 p = float3(uv, face % 2 == 0 ? 1.0f : -1.0f);
  return face < 2 ? p.zxy : face < 4 ? p.yzx : p;
}

/// Once, when the app starts: where each texel sits on its piece and which way it faces.
kernel void gatherPlaces(uint2 at [[thread_position_in_grid]], device float4 *places [[buffer(0)]], constant uint2 &size [[buffer(1)]]) {
  uint n = size.x;
  int kind = int(at.y / n);
  float2 uv = (float2(float(at.x % n), float(at.y % n)) - 0.5f) / float(n - 2) * 2 - 1;
  float3 d = normalize(cubePoint(at.x / n, uv));
  float near = 0, far = 1.2;
  for (int i = 0; i < 18; i++) {
    float t = (near + far) / 2;
    if (shape(kind, d * t) < 0) near = t; else far = t;
  }
  uint i = at.y * 6 * n + at.x;
  places[i * 2] = float4(d * near, 0);
  places[i * 2 + 1] = float4(slope(kind, d * near), 0);
}

struct Texel { uint piece; float3 p, n, q, qn; };

static Texel texel(uint2 at, uint n, constant Piece *pieces, device const float4 *places) {
  Texel t;
  t.piece = at.y / n;
  constant Piece &piece = pieces[t.piece];
  uint i = (uint(piece.look.x) * n + at.y % n) * 6 * n + at.x;
  t.q = places[i * 2].xyz;
  t.qn = places[i * 2 + 1].xyz;
  t.p = (piece.place * float4(t.q, 1)).xyz;
  t.n = (piece.place * float4(t.qn, 0)).xyz;
  return t;
}

/// The light stored for a point of a piece, given in the piece's own axes.
static float3 stored(texture2d<float> light, uint piece, float3 q, thread float &extra) {
  float3 a = abs(q);
  uint face = a.x >= a.y && a.x >= a.z ? (q.x > 0 ? 0 : 1) : a.y >= a.z ? (q.y > 0 ? 2 : 3) : (q.z > 0 ? 4 : 5);
  float2 uv = (face < 2 ? q.yz : face < 4 ? q.zx : q.xy) / max3(a.x, a.y, a.z);
  float2 size = float2(float(light.get_width()), float(light.get_height()));
  float n = size.x / 6;
  float2 at = (uv * 0.5f + 0.5f) * (n - 2) + 1 + float2(float(face), float(piece)) * n;
  float4 c = light.sample(smooth, at / size, level(0));
  extra = c.w;
  return c.xyz;
}

static float3 stored(texture2d<float> light, uint piece, float3 q) {
  float extra;
  return stored(light, piece, q, extra);
}

/// How much light a piece sends on: its colour, and a little from its gloss.
static float3 passes(Plastic m) { return m.colour * 0.92f + 0.04f; }

/// Light straight from the studio.
kernel void gatherDirect(uint2 at [[thread_position_in_grid]], constant Studio &s [[buffer(0)]], constant Piece *pieces [[buffer(1)]],
                         constant Light *lights [[buffer(2)]], device const float4 *places [[buffer(3)]], constant uint2 &size [[buffer(4)]],
                         depth2d<float> maps [[texture(0)]], texture2d<float, access::write> direct [[texture(1)]],
                         texture2d<float, access::write> sent [[texture(2)]]) {
  Texel t = texel(at, size.x, pieces, places);
  Lit lit = gatherLight(s, lights, maps, t.p, t.n, t.n, 0, 1.5, float2(0), float4(0), float3(0), false);
  Plastic m = plastic(s, pieces[t.piece], t.q, t.qn, 1.0f / size.x, 0);
  direct.write(float4(float3(lit.light), lit.clear ? 1 : 0), at);
  sent.write(float4(lit.light * passes(m), 1), at);
}

/// A fixed, even set of directions around `n`.
static float3 spread(uint i, uint count, float3 n) {
  float r = sqrt((i + 0.5f) / count), a = 2.399963f * i;
  float3 u = normalize(abs(n.y) < 0.9f ? cross(n, float3(0, 1, 0)) : cross(n, float3(1, 0, 0))), v = cross(n, u);
  return normalize(u * (r * cos(a)) + v * (r * sin(a)) + n * sqrt(1 - r * r));
}

struct Seen { short towards[3]; short piece; };

/// When a layer turns: which piece each texel sees in each direction.
kernel void gatherSights(uint2 at [[thread_position_in_grid]], constant Studio &s [[buffer(0)]], constant Piece *pieces [[buffer(1)]],
                         device Seen *sights [[buffer(2)]], device const float4 *places [[buffer(3)]], constant uint2 &size [[buffer(4)]]) {
  Texel t = texel(at, size.x, pieces, places);
  uint base = (at.y * 6 * size.x + at.x) * size.y;
  for (uint i = 0; i < size.y; i++) {
    float3 d = (pieces[t.piece].place * float4(spread(i, size.y, t.qn), 0)).xyz;
    Hit hit = follow(s, t.p + t.n * 0.003f, d, int(t.piece), 16);
    float3 q = float3(0);
    if (hit.piece >= 0) {
      q = inside(pieces[hit.piece], hit.at);
      q *= 32000 / max3(abs(q.x), abs(q.y), abs(q.z));
    }
    Seen seen;
    seen.piece = short(hit.piece);
    seen.towards[0] = short(q.x); seen.towards[1] = short(q.y); seen.towards[2] = short(q.z);
    sights[base + i] = seen;
  }
}

/// One bounce: light that other pieces send this way. Runs a few times.
kernel void gatherBounce(uint2 at [[thread_position_in_grid]], constant Studio &s [[buffer(0)]], constant Piece *pieces [[buffer(1)]],
                         device const Seen *sights [[buffer(2)]], device const float4 *places [[buffer(3)]], constant uint2 &size [[buffer(4)]],
                         texture2d<float> before [[texture(0)]], texture2d<float> direct [[texture(1)]],
                         texture2d<float, access::write> bounced [[texture(2)]], texture2d<float, access::write> sent [[texture(3)]]) {
  Texel t = texel(at, size.x, pieces, places);
  uint base = (at.y * 6 * size.x + at.x) * size.y;
  float3 sum = float3(0);
  for (uint i = 0; i < size.y; i++) {
    Seen seen = sights[base + i];
    if (seen.piece < 0) continue;
    sum += stored(before, uint(seen.piece), float3(seen.towards[0], seen.towards[1], seen.towards[2]) / 32000.0f);
  }
  sum /= float(size.y);
  Plastic m = plastic(s, pieces[t.piece], t.q, t.qn, 1.0f / size.x, 0);
  float3 all = direct.read(at).xyz + sum;
  bounced.write(float4(sum, 1), at);
  sent.write(float4(all * passes(m), 1), at);
}

// MARK: 3. The picture

struct CubeOut {
  float4 at [[position]];
  uint piece [[flat]];
};

vertex CubeOut cubeVertex(uint id [[vertex_id]], uint instance [[instance_id]], constant MeshVertex *mesh [[buffer(0)]],
                          constant Piece *pieces [[buffer(1)]], constant uint *list [[buffer(3)]], constant Studio &s [[buffer(5)]]) {
  CubeOut o;
  o.piece = list[instance];
  constant Piece &piece = pieces[o.piece];
  float3 q = unpack(mesh[id]) * (piece.look.x > 2.5f ? 2.0f : 1.0f);
  o.at = s.view * (piece.place * float4(q, 1));
  return o;
}

/// The piece in front, counted from 1.
fragment uint frontFragment(CubeOut in [[stage_in]]) { return in.piece + 1; }

/// Light that comes through the frosted plastic of a hidden wall. It has passed the coloured shell on its way in,
/// so a wall takes on a little of each sticker beside it.
static float3 through(constant Piece &piece, texture2d<float> direct, uint index, float3 q) {
  float3 sum = float3(0);
  for (int a = 0; a < 3; a++) {
    float3 colour = a == 0 ? piece.x.xyz : a == 1 ? piece.y.xyz : piece.z.xyz;
    if (max3(colour.x, colour.y, colour.z) == 0) continue;
    float3 outside = q * 0.8f;
    outside[a] = H;
    sum += mix(colour, float3(1), 0.25f) * stored(direct, index, outside) * exp((q[a] - H) * 4);
  }
  return sum / M_PI_F;
}

/// The light that leaves `p` towards the camera. `nx` and `ny` are how much the normal turns across this pixel and `bend` how
/// far its average is from `n`, for where a flat side starts to curve. `w` is the size of the pixel on the piece.
/// `shared` is the light that's already known for this pixel, or null.
static float3 shade(constant Studio &s, constant Piece *pieces, constant Light *lights, depth2d<float> maps,
                    texture2d<float> direct, texture2d<float> bounced,
                    uint index, float3 p, float3 n, float3 q, float3 qn, float3 nx, float3 ny, float3 bend, float w, float mark, thread const Lit *shared) {
  constant Piece &piece = pieces[index];
  float black = piece.look.y;
  float3 v = normalize(s.eye.xyz - p);
  Plastic m = plastic(s, piece, q, qn, w, mark);
  float nv = clamp(dot(n, v), 0.02f, 1.0f);

  float3 r = 2 * dot(n, v) * n - v;
  float3 rx = 2 * (dot(nx, v) * n + dot(n, v) * nx), ry = 2 * (dot(ny, v) * n + dot(n, v) * ny);
  float a, b;
  float3 even = normalize(r + 2 * (dot(bend, v) * n + dot(n, v) * bend));
  float2 cover = float2(inStrip(s, 0, p, even, rx, ry, 0.012, a), inStrip(s, 1, p, even, rx, ry, 0.012, b));

  // The four dimples in a centre piece.
  float4 dent = float4(0);
  if (int(piece.look.x) == 2) {
    float3 c = float3(q.x > 0 ? DIMPLE.x : -DIMPLE.x, q.y > 0 ? DIMPLE.x : -DIMPLE.x, 0.5);
    dent = float4((piece.place * float4(c, 1)).xyz, saturate((DIMPLE.y + 0.008f - length(q - c)) / 0.008f));
  }

  // Tight curves turn within a pixel, which spreads the soft gloss.
  float alpha = sqrt(m.alpha * m.alpha + min(0.5f * (dot(nx, nx) + dot(ny, ny)), 0.18f));
  float open;
  float3 near = stored(direct, index, q, open);
  Lit lit = shared ? *shared
    : gatherLight(s, lights, maps, p, n, v, alpha, m.ior, float2(a, b), dent, piece.place[2].xyz, open > 0.999f && s.count.w > 0);
  float3 soft = stored(bounced, index, q);
  if (dent.w > 0) {
    // Light bouncing around inside a dimple: a hollow ball that is 47% wall as seen from any point in it.
    float3 again = passes(m);
    soft += dent.w * 0.25f * near * again / (1 - 0.47f * again);
  }

  float coat = m.coat * fresnel(nv, s.shell.w), base = sheen(nv, m.ior, m.alpha);

  // One traced reflection. Rough plastic uses how close the ray came to touching something.
  Hit hit = follow(s, p + n * 0.002f, r, int(index), 24);
  float3 mirrored = float3(0);
  float clear = 1, softly = saturate(hit.open / 0.25f);
  if (hit.piece >= 0) {
    constant Piece &other = pieces[hit.piece];
    float3 e = inside(other, hit.at);
    Plastic far = plastic(s, other, e, float3(0, 0, 1), 0.01, 0);
    // Frosted inner plastic would show as a pale patch in the gloss beside it, so reflections see it as near black.
    if (int(other.look.x) != 3) far.colour = mix(float3(s.more.y), far.colour, far.skin);
    mirrored = far.colour * (0.92f / M_PI_F) * (stored(direct, uint(hit.piece), e) + stored(bounced, uint(hit.piece), e));
    clear = 0;
    softly = 0;
  }
  if (dent.w > 0) {
    // From inside a dimple, a reflection that misses the opening sees the dimple's own wall.
    float free = intoDimple(p, r, dent, piece.place[2].xyz);
    float3 own = m.colour * (0.92f / M_PI_F) * (lit.light + soft);
    mirrored = hit.piece < 0 ? own : mix(own, mirrored, free);
    clear = min(clear, free);
    softly = min(softly, free);
  }
  float strength = mix(1.0f, s.more.z, black);
  // No tilt may show a white light in the flat side of a black piece. Its rounded edges still catch a thin line.
  cover *= mix(1.0f, max(s.more.w, smoothstep(0.0005f, 0.01f, 1 - max3(abs(qn.x), abs(qn.y), abs(qn.z)))), black);
  float3 shine = mix(mirrored, float3(patches(s, r, 0)), clear);
  float3 glow = mix(mirrored, float3(patches(s, r, 1.5f * m.alpha * m.alpha)), softly);
  shine += (cover.x * s.strip[0].w * lit.strips.x + cover.y * s.strip[4].w * lit.strips.y);

  float3 body = m.colour / M_PI_F * (lit.light + soft);
  if (m.skin < 1) {
    body += (1 - m.skin) * (1 - black) * s.frost.w * through(piece, direct, index, q);
    // The main light catches one side of the honeycomb's lines and leaves the other darker.
    if (piece.look.x < 0.5f && s.frost.z > 0) {
      body *= 1 - s.frost.z * (1 - m.skin) * dot((piece.place * float4(relief(q, qn, w), 0)).xyz, normalize(lights[0].at.xyz));
    }
  }
  return strength * coat * shine + (1 - coat) * (strength * (lit.gloss + base * glow) + (1 - base) * body);
}

/// Where the line of sight through a pixel meets the flat that touches the surface at `p`.
static float3 besides(constant Studio &s, float2 at, float2 size, float depth, float3 p, float3 n) {
  float4 e = s.back * float4(at.x / size.x * 2 - 1, 1 - at.y / size.y * 2, depth, 1);
  float3 d = e.xyz / e.w - s.eye.xyz;
  // Seen almost from the side, the flat runs off too far to say anything about the surface.
  float down = min(dot(d, n), -0.06f * length(d));
  return s.eye.xyz + d * (min(dot(p - s.eye.xyz, n), 0.0f) / down);
}

struct ScreenOut {
  float4 at [[position]];
  float2 uv;
};

/// One triangle over the whole picture.
vertex ScreenOut screenVertex(uint id [[vertex_id]]) {
  ScreenOut o;
  o.uv = float2(id == 1 ? 2 : 0, id == 2 ? 2 : 0);
  o.at = float4(o.uv.x * 2 - 1, 1 - o.uv.y * 2, 0, 1);
  return o;
}

/// On the domed sides light changes slowly, even at the edge of a shadow. There only every so many pixels across and down
/// look at all the lights, and the others take what's between the nearest four.
static uint apart(constant Studio &s) { return uint(s.finish.z); }

struct SoftOut {
  float4 light [[color(0)]];  // light, gloss and both strips
  uint side [[color(1)]];     // which side of which piece, or 0
};

static uint nameOf(uint piece, float3 side) { return piece * 3 + (side.x > 0 ? 1 : side.y > 0 ? 2 : 3); }

fragment SoftOut softFragment(ScreenOut in [[stage_in]], constant Studio &s [[buffer(5)]], constant Piece *pieces [[buffer(1)]],
                              constant Light *lights [[buffer(2)]], depth2d<float> maps [[texture(0)]],
                              texture2d<float> direct [[texture(1)]], texture2d<uint> front [[texture(4)]], depth2d<float> depths [[texture(5)]]) {
  SoftOut o;
  o.light = float4(0);
  o.side = 0;
  uint2 at = uint2(in.at.xy) * apart(s);
  if (s.count.w == 0 || at.x >= front.get_width() || at.y >= front.get_height()) return o;
  uint shown = front.read(at).x;
  if (shown == 0) return o;
  constant Piece &piece = pieces[shown - 1];
  int kind = int(piece.look.x);
  float2 size = float2(float(front.get_width()), float(front.get_height()));
  float4 e = s.back * float4((float(at.x) + 0.5f) / size.x * 2 - 1, 1 - (float(at.y) + 0.5f) / size.y * 2, depths.read(at), 1);
  float3 p = e.xyz / e.w, q = inside(piece, p), side;
  if (!onDome(kind, q, side)) return o;
  float3 qn = domed(kind, q, side), n = (piece.place * float4(qn, 0)).xyz, v = normalize(s.eye.xyz - p), r = 2 * dot(n, v) * n - v;
  Plastic m = plastic(s, piece, q, qn, 0.005, 0);
  float a, b, open;
  inStrip(s, 0, p, r, float3(0), float3(0), 0.012, a);
  inStrip(s, 1, p, r, float3(0), float3(0), 0.012, b);
  stored(direct, shown - 1, q, open);
  Lit lit = gatherLight(s, lights, maps, p, n, v, m.alpha, m.ior, float2(a, b), float4(0), float3(0), open > 0.999f);
  o.light = float4(float2(lit.light, lit.gloss), lit.strips);
  o.side = nameOf(shown - 1, side);
  return o;
}

/// The light between the nearest four, if they're all on this side of this piece.
static bool share(texture2d<float> soft, texture2d<uint> sides, uint2 at, uint apart, uint side, thread Lit &lit) {
  uint2 first = at / apart;
  float2 between = float2(at - first * apart) / float(apart);
  float4 sum = float4(0);
  for (uint i = 0; i < 4; i++) {
    uint2 one = uint2(i % 2, i / 2);
    float share = (one.x == 1 ? between.x : 1 - between.x) * (one.y == 1 ? between.y : 1 - between.y);
    if (share == 0) continue;
    if (sides.read(first + one).x != side) return false;
    sum += share * soft.read(first + one);
  }
  lit.light = sum.x;
  lit.gloss = sum.y;
  lit.strips = sum.zw;
  return true;
}

fragment float4 cubeFragment(ScreenOut in [[stage_in]], constant Studio &s [[buffer(5)]], constant Piece *pieces [[buffer(1)]],
                             constant Light *lights [[buffer(2)]], depth2d<float> maps [[texture(0)]],
                             texture2d<float> direct [[texture(1)]], texture2d<float> bounced [[texture(2)]],
                             texture2d<float> mark [[texture(3)]], texture2d<uint> front [[texture(4)]], depth2d<float> depths [[texture(5)]],
                             texture2d<float> soft [[texture(6)]], texture2d<uint> sides [[texture(7)]]) {
  uint2 at = uint2(in.at.xy);
  uint shown = front.read(at).x;
  if (shown == 0) return float4(0);
  constant Piece &piece = pieces[shown - 1];
  int kind = int(piece.look.x);
  float2 size = float2(float(front.get_width()), float(front.get_height()));
  float depth = depths.read(at);
  float4 e = s.back * float4(in.at.x / size.x * 2 - 1, 1 - in.at.y / size.y * 2, depth, 1);
  float3 p = e.xyz / e.w, q = inside(piece, p), side;
  bool dome = onDome(kind, q, side);
  float3 qn = dome ? domed(kind, q, side) : slope(kind, q), n = (piece.place * float4(qn, 0)).xyz;
  // The surface one pixel to the side and one below, for how fast it curves, and where it does also on the other two sides.
  float3 qx = inside(piece, besides(s, in.at.xy + float2(1, 0), size, depth, p, n)), qy = inside(piece, besides(s, in.at.xy + float2(0, 1), size, depth, p, n));
  float3 sx, sy;
  if (dome && !(onDome(kind, qx, sx) && onDome(kind, qy, sy) && dot(sx, side) + dot(sy, side) == 2)) {
    dome = false;
    qn = slope(kind, q);
  }
  float3 nx = (dome ? domed(kind, qx, side) : slope(kind, qx)) - qn, ny = (dome ? domed(kind, qy, side) : slope(kind, qy)) - qn, bend = float3(0);
  if (!dome && dot(nx, nx) + dot(ny, ny) > 1e-4f) {
    float3 mx = slope(kind, 2 * q - qx) - qn, my = slope(kind, 2 * q - qy) - qn;
    bend = (nx + mx + ny + my) / 4;
    nx = (nx - mx) / 2;
    ny = (ny - my) / 2;
  }
  float3x3 turned = float3x3(piece.place[0].xyz, piece.place[1].xyz, piece.place[2].xyz);
  qx -= q;
  qy -= q;
  float w = max(length(qx), length(qy));
  float ink = piece.look.z > 0 ? mark.sample(sharp, float2(q.x, -q.y) + 0.5f, gradient2d(float2(qx.x, -qx.y), float2(qy.x, -qy.y))).x : 0;
  Lit lit;
  bool known = dome && s.count.w > 0 && share(soft, sides, at, apart(s), nameOf(shown - 1, side), lit);
  return float4(shade(s, pieces, lights, maps, direct, bounced, shown - 1, p, n, q, qn, turned * nx, turned * ny, turned * bend, w, ink, known ? &lit : nullptr), 1);
}

/// Smooth edges: each sample takes the colour of its own piece from this pixel, or else from the nearest one that shows it.
fragment float4 edgeFragment(CubeOut in [[stage_in]], constant Studio &s [[buffer(5)]], constant Piece *pieces [[buffer(1)]],
                             texture2d<float> direct [[texture(1)]], texture2d<float> bounced [[texture(2)]],
                             texture2d<float> shaded [[texture(3)]], texture2d<uint> front [[texture(4)]]) {
  uint2 at = uint2(in.at.xy), last = uint2(front.get_width() - 1, front.get_height() - 1);
  uint mine = in.piece + 1;
  if (front.read(at).x == mine) return shaded.read(at);
  const int2 around[8] = { int2(1, 0), int2(-1, 0), int2(0, 1), int2(0, -1), int2(1, 1), int2(-1, 1), int2(1, -1), int2(-1, -1) };
  for (int i = 0; i < 8; i++) {
    uint2 there = uint2(clamp(int2(at) + around[i], int2(0), int2(last)));
    if (front.read(there).x == mine) return shaded.read(there);
  }
  // A sliver that no pixel shows whole: its light as it's stored.
  constant Piece &piece = pieces[in.piece];
  float4 e = s.back * float4(in.at.x / float(last.x + 1) * 2 - 1, 1 - in.at.y / float(last.y + 1) * 2, in.at.z, 1);
  float3 q = inside(piece, e.xyz / e.w);
  Plastic m = plastic(s, piece, q, slope(int(piece.look.x), q), 0.005, 0);
  return float4(m.colour * (0.92f / M_PI_F) * (stored(direct, in.piece, q) + stored(bounced, in.piece, q)), 1);
}

// MARK: 4. Finish

/// Khronos PBR Neutral: colours stay true, only the brightest parts are rolled off.
static float3 neutral(float3 c) {
  const float start = 0.8 - 0.04, desaturation = 0.15;
  float x = min3(c.x, c.y, c.z);
  c -= x < 0.08f ? x - 6.25f * x * x : 0.04f;
  float peak = max3(c.x, c.y, c.z);
  if (peak < start) return c;
  float d = 1 - start, top = 1 - d * d / (peak + d - start);
  c *= top / peak;
  return mix(float3(top), c, 1 / (desaturation * (peak - top) + 1));
}

static float3 encode(float3 c) {
  c = clamp(c, 0.0f, 1.0f);
  return float3(c.x <= 0.0031308f ? c.x * 12.92f : 1.055f * pow(c.x, 1 / 2.4f) - 0.055f,
                c.y <= 0.0031308f ? c.y * 12.92f : 1.055f * pow(c.y, 1 / 2.4f) - 0.055f,
                c.z <= 0.0031308f ? c.z * 12.92f : 1.055f * pow(c.z, 1 / 2.4f) - 0.055f);
}

/// Linear light to what the screen shows, see-through around the cube.
static float4 finish(constant Studio &s, texture2d<float> picture, float2 uv, float2 pixel) {
  // A lens never draws an edge harder than this.
  float2 soft = s.finish.w / float2(picture.get_width(), picture.get_height());
  float4 c = 0.25f * (picture.sample(smooth, uv + soft) + picture.sample(smooth, uv - soft)
    + picture.sample(smooth, uv + float2(soft.x, -soft.y)) + picture.sample(smooth, uv + float2(-soft.x, soft.y)));
  if (c.w < 0.002f) return float4(0);
  float3 light = neutral(c.xyz / c.w * s.finish.x);
  if (s.finish.y > 0) {
    light = float3(dot(light, float3(0.8224621, 0.1775380, 0)), dot(light, float3(0.0331941, 0.9668058, 0)), dot(light, float3(0.0170827, 0.0723974, 0.9105199)));
  }
  // Less than one step of brightness, so smooth shading doesn't show bands.
  float even = fract(52.9829189f * fract(dot(floor(pixel), float2(0.06711056, 0.00583715)))) - 0.5f;
  return float4(clamp(encode(light) + even / 255, 0.0f, 1.0f) * c.w, c.w);
}

fragment float4 finishFragment(ScreenOut in [[stage_in]], constant Studio &s [[buffer(5)]], texture2d<float> picture [[texture(0)]]) {
  return finish(s, picture, in.uv, in.at.xy);
}
