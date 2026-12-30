"""The three pieces of the cube as signed distance functions, measured from photos of the real one.

A piece is 1 unit wide and centred on its own origin. A corner points outward along +x +y +z,
an edge along +x +z, a centre along +z. Every other slot is one of the 24 rotations of these.
"""
import itertools
import numpy as np

H = .4945             # half the width of a corner or edge
ROUND = .05           # radius of the outer edges
CROWN = .014          # how much the faces bulge
TONGUE = (.39, 2.4)   # corner radius and squareness of an edge's rounded inner end
CAP = dict(h=.4895, r=.40, p=2.25, up=.503, soft=.06, dome=.045, dimple=.31, dimple_r=.065)

KINDS = ('corner', 'edge', 'centre')
CANON = dict(corner=(1, 1, 1), edge=(1, 0, 1), centre=(0, 0, 1))

# Where the coloured shell ends and the frosted inner plastic begins: depth below the outer face.
SHELL = dict(corner=.05, edge=.42, centre=.30)
GLOW = .85            # the most the white plastic is tinted near those tips
STAR = .28            # the most it reaches down a corner's inner tips, which show in the star openings


def corner_shell(middle):
    """How deep a corner's colour goes, by the piece's middle coordinate. It follows the width of the opening beside it,
    so a cube at rest shows no white, and a turning layer shows white with only the tips coloured."""
    r, p = TONGUE
    return np.minimum(STAR, SHELL['corner'] + r * np.clip((r - H - middle) / r, 0, 1) ** p)


def tip_glow(middle, depth):
    """How much the white plastic below that takes on the colour of the shell above it. Without this the deepest parts
    that show in a star opening would look grey."""
    step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
    return GLOW * step(-.14, -.34, middle) * (1 - step(.35, .75, depth))


def _rmax(planes, r):
    u = np.stack([a + r for a in planes])
    return np.sqrt((np.maximum(u, 0) ** 2).sum(0)) + np.minimum(u.max(0), 0) - r


def _squircle(a, b, r, p):
    u, v = a + r, b + r
    return (np.maximum(u, 0) ** p + np.maximum(v, 0) ** p + 1e-12) ** (1 / p) + np.minimum(np.maximum(u, v), 0) - r


def sdf(kind, x, y, z):
    k = CROWN
    if kind == 'corner':
        return _rmax([z - H + k * (x * x + y * y), x - H + k * (y * y + z * z), y - H + k * (x * x + z * z),
                      -x - H, -y - H, -z - H], ROUND)
    if kind == 'edge':
        ay = np.abs(y)
        tongue = lambda a: _squircle(-a - H, ay - H, *TONGUE)
        return _rmax([z - H + k * (x * x + y * y), x - H + k * (y * y + z * z), np.maximum(tongue(x), tongue(z))], ROUND)
    c = CAP
    side = _squircle(np.abs(x) - c['h'], np.abs(y) - c['h'], c['r'], c['p'])
    d = _rmax([z - c['up'] + c['dome'] * (x * x + y * y), side], c['soft'])
    d = np.maximum(d, -z - .42)
    a = np.sqrt((np.abs(x) - c['dimple']) ** 2 + (np.abs(y) - c['dimple']) ** 2 + (z - .5) ** 2)
    return _rmax([d, c['dimple_r'] - a], .012)


def gradient(kind, v, e=1.5e-3):
    x, y, z = v.T
    return np.stack([sdf(kind, x + e, y, z) - sdf(kind, x - e, y, z),
                     sdf(kind, x, y + e, z) - sdf(kind, x, y - e, z),
                     sdf(kind, x, y, z + e) - sdf(kind, x, y, z - e)], 1) / (2 * e)


def normals(kind, v):
    g = gradient(kind, v)
    return g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-9)


def snap(kind, v, steps=3):
    """Moves points onto the exact surface."""
    for _ in range(steps):
        g = gradient(kind, v)
        v = v - g * (sdf(kind, *v.T) / np.maximum((g * g).sum(1), 1e-6))[:, None]
    return v


def fine_mesh(kind, n=230):
    from skimage.measure import marching_cubes
    g = np.linspace(-.54, .54, n)
    d = sdf(kind, *np.meshgrid(g, g, g, indexing='ij'))
    v, f, _, _ = marching_cubes(d.astype(np.float32), 0, spacing=(g[1] - g[0],) * 3)
    v = v + g[0]
    if np.einsum('ij,ij->i', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum() < 0:
        f = f[:, ::-1]
    return snap(kind, v, 2), f


# The 24 rotations of a cube, as columns: where a piece's own x, y and z end up.
_AXES = [np.array(a) for a in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
ROTATIONS = [np.stack([a, b, np.cross(a, b)], 1) for a in _AXES for b in _AXES if a @ b == 0]

SLOTS = [p for p in itertools.product((-1, 0, 1), repeat=3) if p != (0, 0, 0)]
KIND_OF = {p: KINDS[3 - sum(abs(v) for v in p)] for p in SLOTS}


def placement(slot):
    """The first rotation that points a canonical piece at this slot."""
    canon = np.array(CANON[KIND_OF[slot]])
    return next(r for r in ROTATIONS if (r @ canon == slot).all())
