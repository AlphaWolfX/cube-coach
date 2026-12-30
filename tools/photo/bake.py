"""Works out how each point of each piece receives light, and stores it. See FORMAT.md.

Nothing here knows about the lights: it stores which directions a point can see and which
neighbours pass light on to it, so lights, colours and the cube's angle can all change live.
"""
import ctypes, os, subprocess, sys
import numpy as np
import cube, mesh, shape

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH = os.environ.get('PHOTO_SCRATCH', '/tmp')
THREADS = 2
AXIS = 'U'            # the layer that turns in the bake; +y
INNER, CORE, SKY = 54, 55, 63

FP = np.ctypeslib.ndpointer(np.float32, flags='C')
IP = np.ctypeslib.ndpointer(np.int32, flags='C')


def tracer():
    lib = f'{SCRATCH}/trace.so'
    if not os.path.exists(lib) or os.path.getmtime(lib) < os.path.getmtime(f'{HERE}/trace.cpp'):
        subprocess.check_call(['g++', '-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', '-pthread', f'{HERE}/trace.cpp', '-o', lib])
    t = ctypes.CDLL(lib)
    t.make.restype = ctypes.c_void_p
    t.make.argtypes = [FP, ctypes.c_int, IP, ctypes.c_int]
    t.drop.argtypes = [ctypes.c_void_p]
    t.trace.argtypes = [ctypes.c_void_p, FP, FP, FP, IP, IP, ctypes.c_int, FP, ctypes.c_int, IP, IP, FP, ctypes.c_int]
    return t


def to_disk(square):
    """Lays a square of side 2 onto a disk, keeping areas even."""
    a, b = square[..., 0], square[..., 1]
    wide = np.abs(a) > np.abs(b)
    with np.errstate(all='ignore'):
        r = np.where(wide, a, b)
        angle = np.where(wide, np.pi / 4 * (b / a), np.pi / 2 - np.pi / 4 * (a / b))
    angle = np.nan_to_num(angle)
    return np.stack([r * np.cos(angle), r * np.sin(angle)], -1)


def cells(n, sub):
    """Directions around +z for an n x n map, sub x sub in each cell. Every cell passes on the same share of an even sky."""
    g = (np.arange(n * sub) + .5) / (n * sub) * 2 - 1
    d = to_disk(np.stack(np.meshgrid(g, g, indexing='ij'), -1))      # first index runs along the first tangent
    z = np.sqrt(np.maximum(1 - (d ** 2).sum(-1), 0))
    d = np.concatenate([d, z[..., None]], -1).reshape(n, sub, n, sub, 3).transpose(0, 2, 1, 3, 4)
    return d.reshape(-1, 3).astype(np.float32)


class Scene:
    """All 26 pieces and the core, with one layer part-way through a turn."""

    def __init__(self, degrees=0.0):
        self.degrees = degrees
        self.tracer = tracer()
        self.meshes = {k: mesh.build(k) for k in (*shape.KINDS, 'core')}
        self.pieces = []      # (kind, slot, rotation, position)
        spin = cube.turn_matrix(AXIS, degrees)
        for slot in shape.SLOTS:
            r = shape.placement(slot)
            q = spin if slot[1] == 1 else np.eye(3)
            self.pieces.append((shape.KIND_OF[slot], slot, q @ r, q @ slot))
        for n in cube.NORMAL.values():
            self.pieces.append(('core', n, shape.placement(n), np.zeros(3)))
        v, n, f, p = [], [], [], []
        base = 0
        self.first = []
        for i, (kind, _, r, t) in enumerate(self.pieces):
            mv, mn, mf = self.meshes[kind]
            v.append(mv @ r.T + t); n.append(mn @ r.T); f.append(mf + base); p.append(np.full(len(mf), i))
            self.first.append(base)
            base += len(mv)
        self.v, self.n = np.concatenate(v).astype(np.float32), np.concatenate(n).astype(np.float32)
        self.f, self.piece = np.concatenate(f).astype(np.int32), np.concatenate(p).astype(np.int32)
        self.own = np.concatenate([self.meshes[k][1] for k, *_ in self.pieces]).astype(np.float32)
        self.point_piece = np.concatenate([np.full(len(self.meshes[k][0]), i) for i, (k, *_) in enumerate(self.pieces)]).astype(np.int32)
        self.turns = np.ascontiguousarray([r for _, _, r, _ in self.pieces], np.float32).reshape(-1)
        self.handle = self.tracer.make(self.v, len(self.v), self.f, len(self.f))

    def trace(self, points, dirs, hollow=None, at=None):
        """For these points (a slice): what each ray hits, shaped (points, rays), and where on that triangle.
        A piece doesn't block its own light, except at the points marked hollow. `at` looks from somewhere else instead."""
        o = np.ascontiguousarray((self.v[points] if at is None else at) + self.n[points] * 1e-3, np.float32)
        own, piece = np.ascontiguousarray(self.own[points]), np.ascontiguousarray(self.point_piece[points])
        skip = piece if hollow is None else np.where(hollow, -1, piece).astype(np.int32)
        hit = np.empty((len(o), len(dirs)), np.int32)
        at = np.zeros((len(o), len(dirs), 2), np.float32)
        self.tracer.trace(self.handle, o, own, self.turns, piece, np.ascontiguousarray(skip), len(o), dirs, len(dirs), self.piece, hit, at, THREADS)
        return hit, at

    def rows(self, i):
        """The points of piece i."""
        return slice(self.first[i], self.first[i] + len(self.meshes[self.pieces[i][0]][0]))

    def prepare(self):
        """Tables for `source`, and how open to light every point of the scene is, light passed on between pieces included."""
        self.local = np.concatenate([self.meshes[k][0] for k, *_ in self.pieces]).astype(np.float32)
        self.kind = np.array([[*shape.KINDS, 'core'].index(k) for k, *_ in self.pieces])
        self.stickers = np.full((len(self.pieces), 4), INNER)
        for i, (kind, slot, _, _) in enumerate(self.pieces):
            if kind == 'core':
                self.stickers[i] = CORE
                continue
            r = shape.placement(slot)
            for a in range(3):
                self.stickers[i, a] = cube.INDEX.get((slot, tuple(int(v) for v in r[:, a])), INNER)
        dirs = cells(8, 2)
        hit, at = self.trace(slice(None), dirs)
        lit = hit < 0
        base = self.open = lit.mean(1)
        source = np.where(lit, SKY, self.source(hit, at))
        # What an average surface passes on, less the light its own gloss turns away.
        albedo = np.full(64, .4 * .83)
        albedo[[INNER, CORE, SKY]] = .19 * .9, .045, 0
        for _ in range(4):
            self.open = base + (self.openness(hit, at) * albedo[source]).mean(1)

    def source(self, hit, at):
        """What a ray hit: the sticker (0 to 53, by its place before the turn), inner plastic or the core."""
        tri = self.f[hit]
        a, b = at[..., 0, None], at[..., 1, None]
        p = self.local[tri[..., 0]] * (1 - a - b) + self.local[tri[..., 1]] * a + self.local[tri[..., 2]] * b
        piece = self.piece[hit]
        kind = self.kind[piece]
        side = np.full(hit.shape, 3)
        for k, name in enumerate(shape.KINDS):
            m = (kind == k) & (hit >= 0)
            side[m] = facet(name, p[m])
        return self.stickers[piece, side]

    def openness(self, hit, at):
        tri = self.f[hit]
        a, b = at[..., 0], at[..., 1]
        return np.where(hit < 0, 0, self.open[tri[..., 0]] * (1 - a - b) + self.open[tri[..., 1]] * a + self.open[tri[..., 2]] * b)

    def record(self, i):
        """What every point of piece i sees. Two maps of the half-space above it, laid out as in `cells`:
        16 x 16 cells of how much sky (0 to 3), and 8 x 8 cells of what blocks it (source, and how lit that is, 0 to 3)."""
        r = self.rows(i)
        p = np.abs(self.local[r])
        c = shape.CAP                           # the centre's dimples are the only hollows
        hollow = (np.hypot(p[:, 0] - c['dimple'], p[:, 1] - c['dimple']) < c['dimple_r'] + .02) & (p[:, 2] > .4)
        hit, at = self.trace(r, cells(16, 2), hollow if self.pieces[i][0] == 'centre' else None, self.beside(i))
        n = len(hit)
        sky = np.rint((hit < 0).reshape(n, 256, 4).mean(2) * 3).astype(np.uint8)
        source = np.where(hit < 0, SKY, self.source(hit, at))
        glow = self.openness(hit, at)
        # Four neighbouring cells of the fine map make one of the coarse map.
        big = lambda q: q.reshape(n, 8, 2, 8, 2, 4).transpose(0, 1, 3, 2, 4, 5).reshape(n * 64, 16)
        source, glow, blocked = big(source), big(glow), big(hit >= 0)
        count = np.zeros((n * 64, 64), np.int32)
        np.add.at(count, (np.arange(n * 64)[:, None], source), blocked)
        count[:, SKY] = 0
        best = count.argmax(1)
        level = np.rint(3 * np.sqrt(np.clip((glow * blocked).sum(1) / np.maximum(blocked.sum(1), 1), 0, 1))).astype(np.uint8)
        seen = blocked.any(1)
        thing = np.where(seen, best | (level << 6), SKY).astype(np.uint8).reshape(n, 64)
        packed = (sky[:, 0::4] | sky[:, 1::4] << 2 | sky[:, 2::4] << 4 | sky[:, 3::4] << 6).astype(np.uint8)
        return np.concatenate([packed, thing], 1)

    def cast(self, points, at, down=False):
        """How far straight up from `at` the next piece is, or straight down the piece itself. One ray for each of these points."""
        way = self.n[points] * (-1 if down else 1)
        o = np.ascontiguousarray(at + self.n[points] * (4e-3 if down else 1e-3), np.float32)
        own = np.ascontiguousarray(self.own[points] * (-1 if down else 1))
        piece = np.ascontiguousarray(self.point_piece[points])
        hit, w = np.empty((len(o), 1), np.int32), np.zeros((len(o), 1, 2), np.float32)
        skip = np.full_like(piece, -1) if down else piece
        self.tracer.trace(self.handle, o, own, self.turns, piece, skip, len(o), np.array([[0, 0, 1]], np.float32), 1, self.piece, hit, w, THREADS)
        corner = self.v[self.f[hit[:, 0]]]
        a, b = w[:, 0, 0, None], w[:, 0, 1, None]
        reach = ((corner[:, 0] * (1 - a - b) + corner[:, 1] * a + corner[:, 2] * b - o) * way).sum(1)
        return np.where(hit[:, 0] < 0, np.inf, reach)

    def beside(self, i):
        """Where each point of piece i looks from. A flat side that slides under the next layer is dark there and lighter
        beside it. Spread over the triangle at the border that would look like spikes, so covered points look from the
        nearest place that isn't covered: just where the contact shadow is."""
        r = self.rows(i)
        v, n = self.v[r].copy(), self.n[r]
        if self.degrees == 0 or self.pieces[i][0] == 'core':
            return v
        moves = self.pieces[i][1][1] == 1
        flat = (n[:, 1] * (-1 if moves else 1) > .995) & (np.abs(v[:, 1] - .5) < .03)
        points = np.where(flat)[0] + r.start
        points = points[self.cast(points, self.v[points]) < COVERED]
        ring = np.linspace(0, 2 * np.pi, 32, endpoint=False)
        ring = np.stack([np.cos(ring), 0 * ring, np.sin(ring)], 1).astype(np.float32)
        for reach in (.004, .008, .013, .02, .028, .037, .048, .06, .075, .09, .11, .13, .155, .18, .21, .25, .3):
            if not len(points):
                break
            many = np.repeat(points, len(ring))
            at = self.v[many] + np.tile(ring * reach, (len(points), 1))
            open_ = (self.cast(many, at) > COVERED) & (np.abs(self.cast(many, at, True) - 4e-3) < 2e-3)
            open_ = open_.reshape(len(points), -1)
            found = open_.any(1)
            v[points[found] - r.start] = at.reshape(len(points), -1, 3)[found, open_[found].argmax(1)]
            points = points[~found]
        return v


COVERED = .03         # another piece this close above a point hides it


def facet(kind, p):
    """0, 1, 2 for the coloured x, y, z sides of a piece, 3 for inner plastic. The shaders use the same rule."""
    x, y, z = p.T
    depth = shape.SHELL[kind]
    if kind == 'corner':
        top = p.max(1)
        low = p.min(1)
        middle = p.sum(1) - top - low
        depth = shape.H - top
        skin = (depth < shape.corner_shell(middle)) | (shape.tip_glow(middle, depth) > .5)
        return np.where(skin, p.argmax(1), 3)
    if kind == 'edge':
        skin = np.maximum(x, z) > np.where(np.abs(y) > .482, shape.H - .05, shape.H - depth)
        return np.where(skin, np.where(z > x, 2, 0), 3)
    return np.where(z > shape.H - depth, 2, 3)


# One piece stands for every other in the same position relative to the turning layer (here U).
RESTING = [('corner', (1, 1, 1)), ('edge', (1, 0, 1)), ('centre', (0, 0, 1)), ('core', (0, 0, 1))]
TURNING = [('corner', (1, 1, 1)), ('edge', (0, 1, 1)), ('centre', (0, 1, 0)), ('core', (0, 1, 0)),
           ('edge', (1, 0, 1)), ('centre', (0, 0, 1)), ('core', (0, 0, 1)), ('corner', (1, -1, 1)), ('edge', (0, -1, 1))]
STEPS = 8             # stored positions in a quarter turn


def bake(out):
    import time
    tables = {}
    for step in range(STEPS):
        t = time.time()
        s = Scene(90 * step / STEPS)
        s.prepare()
        names = [(k, tuple(p)) for k, p, *_ in s.pieces]
        for j, rep in enumerate(TURNING if step else RESTING):
            tables[f'{"turning" if step else "resting"}{j}_{step}'] = s.record(names.index(rep))
        s.tracer.drop(s.handle)
        print(f'{step + 1}/{STEPS}', round(time.time() - t), 's', flush=True)
    np.savez(out, **tables)


if __name__ == '__main__':
    bake(sys.argv[1])
