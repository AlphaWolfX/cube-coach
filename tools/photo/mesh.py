"""Light meshes of the three pieces and the core, made for storing light at their vertices.

Rows of points follow the rounded edges, where light changes quickly; flat parts get an even
spread. Every mesh has the same symmetry as its piece, so it doesn't matter which way round it's used.
"""
import numpy as np
from scipy.spatial import Delaunay, cKDTree
from shape import CAP, H, ROUND, TONGUE, _squircle as _squircle_distance, snap, normals

BEVEL = np.radians([0, 12, 25, 38, 51, 64, 77, 90])
FLAT = .06            # spacing on flat parts
NEAR = (.012, .035)   # extra rows just past a rounded edge, where a gap goes dark


def _clean(v, f, tol=1e-5):
    """Joins points that coincide and drops triangles without area."""
    _, first, back = np.unique(np.round(v / tol).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    v, f = v[first], back.ravel()[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    area = np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1)
    f = f[area > 1e-9]
    used = np.unique(f)
    index = np.full(len(v), -1)
    index[used] = np.arange(len(used))
    return v[used], index[f]


def _merge(v, f, near=.002):
    """Joins points that are nearly in the same place. The slivers between them would sparkle."""
    keep = np.arange(len(v))
    for a, b in sorted(cKDTree(v).query_pairs(near)):
        keep[b] = min(keep[b], keep[a])
    f = keep[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    used, back = np.unique(f, return_inverse=True)
    return v[used], back.reshape(-1, 3)


def _outward(v, f, n):
    """Winds every triangle anticlockwise as seen from outside."""
    g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    flip = np.einsum('ij,ij->i', g, n[f].sum(1)) < 0
    f = f.copy()
    f[flip] = f[flip][:, ::-1]
    return f


def _strip(a, b, closed):
    """Quads between two rows of point numbers."""
    m = len(a)
    i = np.arange(m if closed else m - 1)
    j = (i + 1) % m
    return np.concatenate([np.stack([a[i], b[i], b[j]], 1), np.stack([a[i], b[j], a[j]], 1)])


def _cap(border, extra, spacing, keep):
    """Fills a convex outline: its own points, extra points, and an even symmetric spread between them."""
    steps = np.arange(-9, 10) * spacing
    xy = np.stack(np.meshgrid(steps, steps), -1).reshape(-1, 2)
    fixed = np.concatenate([border, extra]) if len(extra) else border
    gap = np.min(np.linalg.norm(xy[:, None] - fixed[None], axis=2), 1)
    c = border.mean(0)
    e = np.roll(border, -1, 0) - border
    out = np.stack([e[:, 1], -e[:, 0]], 1)
    out *= np.sign((out * (border - c)).sum(1))[:, None]
    inside = ((xy[:, None] - border[None]) * out[None]).sum(2).max(1) < 0
    pts = np.concatenate([fixed, xy[inside & (gap > spacing * .45) & keep(xy)]])
    return pts, Delaunay(pts).simplices


def corner():
    r = ROUND
    half = H - r
    flat = np.linspace(-half, half, 2 * round(half / FLAT) + 1)
    flat = np.sort(np.concatenate([flat, [s * (half - d) for s in (-1, 1) for d in NEAR]]))
    bend = np.radians([15, 30, 45])
    # Each line is a place on the inner box plus the tangent of how far it leans over the edge.
    at = np.concatenate([[-half] * 3, flat, [half] * 3])
    lean = np.concatenate([-np.tan(bend[::-1]), np.zeros(len(flat)), np.tan(bend)])
    n = len(at)
    u, v = np.meshgrid(np.arange(n), np.arange(n), indexing='ij')
    u, v = u.ravel(), v.ravel()
    d = np.stack([lean[u], lean[v], np.ones(n * n)], 1)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    p = np.stack([at[u], at[v], np.full(n * n, half)], 1) + r * d
    i = np.arange(n * n).reshape(n, n)
    a, b, c, e = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
    swap = (u[a] < n // 2) ^ (v[a] < n // 2)   # diagonals run the same way in mirrored corners
    f = np.concatenate([np.where(swap[:, None], np.stack([a, b, e], 1), np.stack([a, b, c], 1)),
                        np.where(swap[:, None], np.stack([b, c, e], 1), np.stack([a, c, e], 1))])
    vs, fs = [], []
    for axis in range(3):
        for sign in (1, -1):
            q = np.roll(p * [1, 1, sign], axis + 1, axis=1)
            fs.append(f + n * n * len(vs))
            vs.append(q)
    return np.concatenate(vs), np.concatenate(fs)


def _tongue(steps):
    """The rounded end of an edge piece's outline, inset by the edge rounding, from +y to -y."""
    r, p = TONGUE
    inner = r - ROUND
    t = np.linspace(0, np.pi, 2 * steps + 1)
    c, s = np.maximum(np.sin(t), 0) ** (2 / p), np.sign(np.cos(t)) * np.abs(np.cos(t)) ** (2 / p)
    return np.stack([-(H - r) - inner * c, np.sign(s) * (H - r) + inner * s], 1)


def _outline_normals(o):
    e = np.roll(o, -1, 0) - np.roll(o, 1, 0)
    n = np.stack([e[:, 1], -e[:, 0]], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    return n * np.sign((n * (o - o.mean(0))).sum(1))[:, None]


def edge():
    r, h = ROUND, H - ROUND
    side = np.linspace(h, -(H - TONGUE[0]), 9)
    tongue = _tongue(11)
    front = np.linspace(-h, h, 2 * round(h / FLAT) + 1)
    turn = np.radians([0, 22.5, 45, 67.5, 90])
    rows = [(h, y, 1, 0) for y in front[1:-1]]
    rows += [(h, h, np.cos(a), np.sin(a)) for a in turn]
    rows += [(x, h, 0, 1) for x in side[1:-1]]
    n = _outline_normals(np.concatenate([[(side[-2], h)], tongue, [(side[-2], -h)]]))[1:-1]
    n[0], n[-1] = (0, 1), (0, -1)
    rows += [(*q, *m) for q, m in zip(tongue, n)]
    rows += [(x, -h, 0, -1) for x in side[::-1][1:-1]]
    rows += [(h, -h, np.cos(a), -np.sin(a)) for a in turn[::-1]]
    rows = np.array(rows)
    at, out = rows[:, :2], rows[:, 2:]
    # The other half is this one with x and z swapped, so stop where the surface crosses z = x.
    last = np.where(out[:, 0] > 1e-6, np.arctan2(1, np.maximum(out[:, 0], 1e-9)), np.pi / 2)
    last = np.where((at[:, 0] < h - 1e-6), np.pi / 2, last)
    pts, faces, rings = [], [], []
    for a in BEVEL / BEVEL[-1]:
        t = a * last
        q = np.column_stack([at + r * np.sin(t)[:, None] * out, h + r * np.cos(t)])
        rings.append(q)
    top = rings[-1]
    down = np.where(at[:, 0] < h - 1e-6, top[:, 0], top[:, 2])
    down = np.where(at[:, 0] >= h - 1e-6, top[:, 2], down)
    for w in np.linspace(0, 1, 16)[1:] ** 1.6:
        rings.append(np.column_stack([top[:, :2], top[:, 2] * (1 - w) + np.minimum(down, top[:, 2]) * w]))
    m = len(rows)
    border, first = np.unique(np.round(at, 9), axis=0, return_index=True)
    first = np.sort(first)
    cap, tri = _cap(at[first], np.zeros((0, 2)), FLAT, lambda q: np.ones(len(q), bool))
    pts = [np.column_stack([cap, np.full(len(cap), H)])]
    faces = [tri]
    base = len(cap)
    for k, q in enumerate(rings):
        pts.append(q)
        if k:
            faces.append(_strip(base + (k - 1) * m + np.arange(m), base + k * m + np.arange(m), True))
    v, f = np.concatenate(pts), np.concatenate(faces)
    return np.concatenate([v, v[:, ::-1]]), np.concatenate([f, f + len(v)])


def _squircle(h, r, p, inset, steps):
    q = r - inset
    t = np.linspace(0, np.pi / 2, steps + 1)
    c = np.stack([np.maximum(np.cos(t), 0) ** (2 / p), np.sin(t) ** (2 / p)], 1) * q + (h - r)
    quarter = np.concatenate([[(c[0, 0], 0)], c])       # the middle of a straight side, then the corner
    out = [quarter]
    for _ in range(3):
        quarter = np.stack([-quarter[:, 1], quarter[:, 0]], 1)
        out.append(quarter)
    return np.concatenate(out)


def centre():
    c = CAP
    r = c['soft']
    o = _squircle(c['h'], c['r'], c['p'], r, 16)
    n = _outline_normals(o)
    # The dimples reach into the rounded edge, so the top is filled in one go, edge included, to where the wall gets steep.
    # It's laid out flat first: the edge is unrolled, so that spacing means the same everywhere.
    side = lambda q: _squircle_distance(np.abs(q[:, 0]) - c['h'], np.abs(q[:, 1]) - c['h'], c['r'], c['p'])
    def out(q, e=1e-4):
        g = np.stack([side(q + [e, 0]) - side(q - [e, 0]), side(q + [0, e]) - side(q - [0, e])], 1)
        return g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-12)
    def flat(q):
        d = np.clip(side(q) + r, 0, r)[:, None]
        return q + out(q) * (r * np.arcsin(d / r) - d)
    top = 6                                 # rows of BEVEL that belong to the top
    rows = [o + r * np.sin(a) * n for a in BEVEL[:top]]
    limit = -r + r * np.sin(BEVEL[top - 1])
    extra = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            d = np.array([sx, sy]) * c['dimple']
            extra.append([d])
            for radius, count in ((.41, 8), (.69, 12), (.86, 16), (.957, 16), (1.017, 16), (1.10, 16), (1.22, 16), (1.46, 12)):
                t = (np.arange(count) + .5) * 2 * np.pi / count
                extra.append(d + radius * c['dimple_r'] * np.stack([np.cos(t), np.sin(t)], 1))
    extra = np.concatenate(extra)
    extra = extra[side(extra) < limit - .004]
    hub = lambda q: np.sqrt(((np.abs(q) - c['dimple']) ** 2).sum(1))
    inner = np.concatenate(rows[:-1])
    inner = inner[hub(inner) > c['dimple_r'] * 1.3]
    fixed = np.concatenate([rows[-1], extra, inner])
    fixed = np.concatenate([rows[-1], fixed[len(o):][_apart(fixed, len(o), .006)]])
    steps = np.arange(-9, 10) * FLAT
    grid = np.stack(np.meshgrid(steps, steps), -1).reshape(-1, 2)
    grid = grid[(side(grid) < -r) & (np.linalg.norm(grid[:, None] - fixed[None], axis=2).min(1) > FLAT * .45)]
    cap = np.concatenate([fixed, grid])
    tri = Delaunay(flat(cap)).simplices
    lean = np.arcsin(np.clip((side(cap) + r) / r, 0, 1))
    z = c['up'] - c['dome'] * (cap ** 2).sum(1) - r * (1 - np.cos(lean))
    hole = hub(cap) < c['dimple_r'] - .004
    z = np.where(hole, .5 - np.sqrt(np.maximum(c['dimple_r'] ** 2 - hub(cap) ** 2, 0)), z)
    rings = []
    for a in BEVEL[top - 1:]:
        rings.append(np.column_stack([o + r * np.sin(a) * n, c['up'] - c['dome'] * (o ** 2).sum(1) - r * (1 - np.cos(a))]))
    for z_ in c['up'] - r - .01 - np.linspace(0, 1, 15)[1:] ** 1.6 * (c['up'] - r + .39):
        rings.append(np.column_stack([rings[len(BEVEL) - top][:, :2], np.full(len(o), z_)]))
    pts, faces = [np.column_stack([cap, z])], [tri]
    base, m = len(cap), len(o)
    # The first ring is the border of the top, which comes first there too.
    for k in range(1, len(rings)):
        pts.append(rings[k])
        above = np.arange(m) if k == 1 else base + (k - 2) * m + np.arange(m)
        faces.append(_strip(above, base + (k - 1) * m + np.arange(m), True))
    return np.concatenate(pts), np.concatenate(faces)


def _apart(points, first, near):
    """Which points after the first few keep their distance from all before them."""
    keep = list(range(first))
    out = []
    for i in range(first, len(points)):
        ok = np.linalg.norm(points[keep] - points[i], axis=1).min() > near
        out.append(ok)
        if ok:
            keep.append(i)
    return np.array(out)


def core(radius=1.15, n=24):
    """The part of the inner ball behind one centre: a sixth of a sphere."""
    t = np.tan(np.linspace(-np.pi / 4, np.pi / 4, n + 1))
    u, v = np.meshgrid(t, t, indexing='ij')
    p = np.stack([u.ravel(), v.ravel(), np.ones(u.size)], 1)
    p *= radius / np.linalg.norm(p, axis=1, keepdims=True)
    i = np.arange((n + 1) ** 2).reshape(n + 1, n + 1)
    a, b, c, e = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
    return p, np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, e], 1)])


def build(kind):
    """Points, normals and triangles. A core's points are around the cube's centre, the rest around the piece's."""
    if kind == 'core':
        v, f = core()
        return v, v / np.linalg.norm(v, axis=1, keepdims=True), f
    v, f = dict(corner=corner, edge=edge, centre=centre)[kind]()
    v = snap(kind, v, 6)
    v, f = _merge(*_clean(v, f, 2e-4))
    n = normals(kind, v)
    return v, n, _outward(v, f, n)


if __name__ == '__main__':
    from shape import sdf
    for k in ('corner', 'edge', 'centre', 'core'):
        v, n, f = build(k)
        g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        area = np.linalg.norm(g, axis=1)
        lean = np.einsum('ij,ij->i', g / area[:, None], n[f].sum(1) / np.linalg.norm(n[f].sum(1), axis=1, keepdims=True))
        edges = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
        _, count = np.unique(edges, axis=0, return_counts=True)
        mid = v[f].mean(1)
        off = 0 if k == 'core' else np.abs(sdf(k, *mid.T)).max()
        volume = np.einsum('ij,ij->i', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum() / 6
        print(f'{k:7} points {len(v):5} triangles {len(f):5} area {area.sum() / 2:.3f} volume {volume:.3f} open edges {(count == 1).sum()} '
              f'shared by >2 {(count > 2).sum()} lean min {lean.min():.2f} bad {(lean < .8).sum()} centre off {off:.4f}')
