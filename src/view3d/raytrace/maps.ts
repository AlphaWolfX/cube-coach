import { TILES_ACROSS, TILES_DOWN } from './trace';

/**
 * Soft light, worked out afresh each frame on the pieces themselves instead of
 * on the screen: a small square of points for each side of each piece. That's
 * about ten times fewer points than pixels, so each can afford many rays, and
 * the answer is fixed to the plastic, so nothing crawls when the cube moves.
 */
export const MAP_VERTEX = /* glsl */ `
layout(location = 0) in ivec4 aTile;      // slot, chart, kind, layer
layout(location = 1) in uvec4 aBlockers;  // per panel, up to six slots that may be in the way
flat out ivec4 vTile;
flat out uvec4 vBlockers;
void main() {
  int tile = aTile.x * 6 + aTile.y;
  vec2 at = vec2(gl_VertexID & 1, gl_VertexID >> 1) + vec2(tile % ${TILES_ACROSS}, tile / ${TILES_ACROSS});
  gl_Position = vec4(at / vec2(${TILES_ACROSS}, ${TILES_DOWN}) * 2.0 - 1.0, 0, 1);
  vTile = aTile;
  vBlockers = aBlockers;
}`;

const POINT = /* glsl */ `
uniform sampler2D uPoints;
uniform sampler2D uNormals;
flat in ivec4 vTile;
void point(out vec3 p, out vec3 n) {
  ivec2 at = ivec2(gl_FragCoord.xy) % N + ivec2(vTile.y, vTile.z) * N;
  vec3 q = texelFetch(uPoints, at, 0).xyz, m = texelFetch(uNormals, at, 0).xyz;
  p = layerOut(vTile.w, pieceOut(vTile.x, q) + slotCell(vTile.x));
  n = layerOut(vTile.w, pieceOut(vTile.x, m));
}
`;

/** First: how much of each panel every point sees. The contact shadows. */
export const DIRECT_FRAGMENT = POINT + /* glsl */ `
flat in uvec4 vBlockers;
layout(location = 0) out vec4 oSeen;
layout(location = 1) out vec4 oLight;

// Share of panel i that's visible. The panel is split into parts with soft
// edges that join up, so the shadow has no steps.
float panelSeen(int i, uint blockers, vec3 p, vec3 n) {
  bool strip = uPanelU[i].w > 0.5;
  float sum = 0.0, all = 0.0;
  for (int k = 0; k < PARTS; k++) {
    vec2 at = PART(strip, k);
    vec3 d = uPanelAt[i].xyz + uPanelU[i].xyz * at.x + uPanelV[i].xyz * at.y - p;
    float far = length(d);
    d /= far;
    float weight = max(dot(n, d) + 0.02, 0.0);
    if (weight <= 0.0) continue;
    float left = 1.0;
    uint list = blockers;
    for (int j = 0; j < 6; j++) {
      int s = int(list & 31u);
      if (s == 31 || left <= 0.0) break;
      left *= leaves(s, p, d, uPanelV[i].w / far);
      list = (list >> 5) | (31u << 25);
    }
    sum += left * weight;
    all += weight;
  }
  return all > 0.0 ? sum / all : 0.0;
}

void main() {
  vec3 p, n;
  point(p, n);
  vec4 seen = vec4(1);
  float light = 0.0;
  for (int i = 0; i < 4; i++) {
    float arriving = facing(fluxAt(i, p), n);
    if (arriving <= 0.0) seen[i] = 0.0;
    else if (vBlockers[i] != 0xffffffffu) seen[i] = panelSeen(i, vBlockers[i], p, n);
    light += arriving * seen[i] * uPanelAt[i].w;
  }
  oSeen = seen;
  oLight = vec4(vec3(light), 1);
}`;

/**
 * Second: light from everywhere, and light bouncing off other pieces. Run twice
 * in every picture, always from darkness, so nothing carries over from the last
 * one. All the bounces after that would add about half as much as the second run
 * did (measured against eight runs), so that's added on.
 */
export const BOUNCE_FRAGMENT = POINT + /* glsl */ `
uniform sampler2D uLight;
uniform sampler2D uBefore;
uniform bool uAgain;
layout(location = 0) out vec4 oBounce;
void main() {
  vec3 p, n;
  point(p, n);
  float s = n.z >= 0.0 ? 1.0 : -1.0, a = -1.0 / (s + n.z), b = n.x * n.y * a;
  vec3 tx = vec3(1.0 + s * n.x * n.x * a, s * b, -s * n.x), ty = vec3(b, s + n.y * n.y * a, -n.y);
  // Four neighbours share out four sets of rays; reading the map evens them out again.
  ivec2 px = ivec2(gl_FragCoord.xy) & 1;
  float turn = float(px.x + 2 * (px.x ^ px.y)) * 0.6;
  vec3 sum = vec3(0);
  float open = 0.0;
  for (int i = 0; i < RAYS; i++) {
    float r2 = (float(i) + 0.5) / float(RAYS), phi = float(i) * 2.39996 + turn;
    vec3 d = sqrt(r2) * (cos(phi) * tx + sin(phi) * ty) + sqrt(1.0 - r2) * n;
    vec3 at;
    float t;
    int slot = trace(p + n * 1e-3, d, vTile.x, at, t);
    if (slot < 0) { open += 1.0; continue; }
    vec2 corner, uv = mapAt(slot, at, corner) / MAP;
    vec3 light = texture(uLight, uv).rgb;
    if (uAgain) light += texture(uBefore, uv).rgb;
    sum += albedo(slot, at) * light;
  }
  vec3 all = (sum + open * uInside.w) / float(RAYS);
  if (uAgain) {
    vec3 first = texelFetch(uBefore, ivec2(gl_FragCoord.xy), 0).rgb;
    all = first + (all - first) * 1.5;
  }
  oBounce = vec4(all, open / float(RAYS));
}`;
