// Ray tracing for bake.py: a small bounding box tree over triangles, called through ctypes.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <thread>
#include <vector>

struct V { float x, y, z; };
static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static float at(V v, int k) { return k == 0 ? v.x : k == 1 ? v.y : v.z; }

struct Node { V lo, hi; int first, count; };   // count 0: children at first and first + 1
struct Scene { std::vector<V> v; std::vector<int32_t> f, order; std::vector<Node> nodes; };

static void bounds(const Scene& s, Node& n) {
  n.lo = {1e9f, 1e9f, 1e9f}; n.hi = {-1e9f, -1e9f, -1e9f};
  for (int i = n.first; i < n.first + n.count; i++) for (int c = 0; c < 3; c++) {
    V p = s.v[s.f[3 * s.order[i] + c]];
    n.lo = {std::min(n.lo.x, p.x), std::min(n.lo.y, p.y), std::min(n.lo.z, p.z)};
    n.hi = {std::max(n.hi.x, p.x), std::max(n.hi.y, p.y), std::max(n.hi.z, p.z)};
  }
}

static void split(Scene& s, int at_) {
  Node n = s.nodes[at_];
  if (n.count <= 4) return;
  V d = n.hi - n.lo;
  int axis = d.x > d.y && d.x > d.z ? 0 : d.y > d.z ? 1 : 2;
  auto mid = [&](int t) { return at(s.v[s.f[3 * t]], axis) + at(s.v[s.f[3 * t + 1]], axis) + at(s.v[s.f[3 * t + 2]], axis); };
  int half = n.count / 2;
  std::nth_element(s.order.begin() + n.first, s.order.begin() + n.first + half, s.order.begin() + n.first + n.count,
                   [&](int a, int b) { return mid(a) < mid(b); });
  int kids = (int)s.nodes.size();
  Node a{{}, {}, n.first, half}, b{{}, {}, n.first + half, n.count - half};
  bounds(s, a); bounds(s, b);
  s.nodes.push_back(a); s.nodes.push_back(b);
  s.nodes[at_].first = kids; s.nodes[at_].count = 0;
  split(s, kids); split(s, kids + 1);
}

static int nearest(const Scene& s, V o, V d, const int32_t* skip, int from, float& best) {
  V inv{1 / d.x, 1 / d.y, 1 / d.z};
  int stack[64], top = 0, hit = -1;
  stack[top++] = 0;
  while (top) {
    const Node& n = s.nodes[stack[--top]];
    float x0 = (n.lo.x - o.x) * inv.x, x1 = (n.hi.x - o.x) * inv.x, y0 = (n.lo.y - o.y) * inv.y, y1 = (n.hi.y - o.y) * inv.y,
          z0 = (n.lo.z - o.z) * inv.z, z1 = (n.hi.z - o.z) * inv.z;
    float a = std::max({std::min(x0, x1), std::min(y0, y1), std::min(z0, z1), 0.f});
    float b = std::min({std::max(x0, x1), std::max(y0, y1), std::max(z0, z1), best});
    if (a > b) continue;
    if (!n.count) { stack[top++] = n.first; stack[top++] = n.first + 1; continue; }
    for (int i = n.first; i < n.first + n.count; i++) {
      int t = s.order[i];
      if (skip[t] == from) continue;
      V p = s.v[s.f[3 * t]], e1 = s.v[s.f[3 * t + 1]] - p, e2 = s.v[s.f[3 * t + 2]] - p, h = cross(d, e2);
      float det = dot(e1, h);
      if (std::fabs(det) < 1e-12f) continue;
      float k = 1 / det; V q = o - p; float u = dot(q, h) * k;
      if (u < 0 || u > 1) continue;
      V r = cross(q, e1); float w = dot(d, r) * k;
      if (w < 0 || u + w > 1) continue;
      float l = dot(e2, r) * k;
      if (l > 1e-5f && l < best) { best = l; hit = t; }
    }
  }
  return hit;
}

extern "C" {
void* make(const float* v, int nv, const int32_t* f, int nf) {
  auto* s = new Scene;
  s->v.resize(nv); std::memcpy(s->v.data(), v, nv * sizeof(V));
  s->f.assign(f, f + 3 * nf); s->order.resize(nf);
  for (int i = 0; i < nf; i++) s->order[i] = i;
  Node root{{}, {}, 0, nf}; bounds(*s, root); s->nodes.push_back(root); split(*s, 0);
  return s;
}
void drop(void* s) { delete (Scene*)s; }

// Rays from every origin into the half-space above it. `dirs` are around +z and are laid onto each normal with the
// same frame the shaders use: around the piece's `own` normals, then turned by its rotation `r` (row by row). Gives the triangle hit (-1 for none) and where on it, as two weights.
// `from` is the origin's piece. Triangles whose `piece` equals the origin's `skip` are ignored.
void trace(void* sp, const float* o, const float* own, const float* r, const int32_t* from, const int32_t* skip, int no, const float* dirs, int nd,
           const int32_t* piece, int32_t* hit, float* weights, int threads) {
  const Scene& s = *(Scene*)sp;
  auto work = [&](int k) {
    for (int i = k; i < no; i += threads) {
      V n{own[3 * i], own[3 * i + 1], own[3 * i + 2]};
      float g = n.z >= 0 ? 1 : -1, a = -1 / (g + n.z), b = n.x * n.y * a;
      V t{1 + g * n.x * n.x * a, g * b, -g * n.x}, u{b, g + n.y * n.y * a, -n.y};
      const float* m = r + 9 * from[i];
      auto lay = [&](V q) { return V{m[0] * q.x + m[1] * q.y + m[2] * q.z, m[3] * q.x + m[4] * q.y + m[5] * q.z, m[6] * q.x + m[7] * q.y + m[8] * q.z}; };
      n = lay(n); t = lay(t); u = lay(u);
      for (int j = 0; j < nd; j++) {
        float x = dirs[3 * j], y = dirs[3 * j + 1], z = dirs[3 * j + 2];
        V d{x * t.x + y * u.x + z * n.x, x * t.y + y * u.y + z * n.y, x * t.z + y * u.z + z * n.z};
        size_t at = (size_t)i * nd + j;
        V p{o[3 * i], o[3 * i + 1], o[3 * i + 2]};
        float best = 1e9f;
        int h = hit[at] = nearest(s, p, d, piece, skip[i], best);
        if (h < 0 || !weights) continue;
        V a0 = s.v[s.f[3 * h]], e1 = s.v[s.f[3 * h + 1]] - a0, e2 = s.v[s.f[3 * h + 2]] - a0;
        V q = V{p.x + d.x * best, p.y + d.y * best, p.z + d.z * best} - a0;
        float d11 = dot(e1, e1), d12 = dot(e1, e2), d22 = dot(e2, e2), q1 = dot(q, e1), q2 = dot(q, e2), det = d11 * d22 - d12 * d12;
        weights[2 * at] = (d22 * q1 - d12 * q2) / det;
        weights[2 * at + 1] = (d11 * q2 - d12 * q1) / det;
      }
    }
  };
  std::vector<std::thread> pool;
  for (int k = 0; k < threads; k++) pool.emplace_back(work, k);
  for (auto& t : pool) t.join();
}
}
