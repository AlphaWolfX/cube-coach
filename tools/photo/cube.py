"""Cube states in the app's own notation: 54 letters, U R F D L B, x right, y up, z towards you.

The same rule as src/cube/state.ts: a turn rotates the stickers of one layer.
"""
import numpy as np

FACES = 'URFDLB'
NORMAL = dict(U=(0, 1, 0), R=(1, 0, 0), F=(0, 0, 1), D=(0, -1, 0), L=(-1, 0, 0), B=(0, 0, -1))
SOLVED = ''.join(f * 9 for f in FACES)
COLOUR = dict(U='W', R='R', F='G', D='Y', L='O', B='B')


def _facelets():
    for face in FACES:
        for i in range(9):
            r, c = i // 3 - 1, i % 3 - 1
            yield dict(U=(c, 1, r), R=(1, -r, -c), F=(c, -r, 1), D=(c, -1, -r), L=(-1, -r, c), B=(-c, -r, -1))[face], NORMAL[face]


FACELETS = list(_facelets())
INDEX = {f: i for i, f in enumerate(FACELETS)}


def turn_matrix(face, degrees):
    """Rotation of a layer by this many degrees clockwise, seen from outside."""
    a = np.array(NORMAL[face], float)
    t = -np.radians(degrees)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * (k @ k)


def _turn(state, face):
    m = np.rint(turn_matrix(face, 90)).astype(int)
    out = list(state)
    for i, (p, n) in enumerate(FACELETS):
        if np.dot(p, NORMAL[face]) == 1:
            out[INDEX[tuple(int(v) for v in m @ p), tuple(int(v) for v in m @ n)]] = state[i]
    return ''.join(out)


def apply(state, turns):
    for t in turns.split():
        for _ in range({'': 1, '2': 2, "'": 3}[t[1:]]):
            state = _turn(state, t[0])
    return state


def quarters(turns, face='U'):
    """Net clockwise quarter turns of one face, which is how far its centre has twisted."""
    return sum({'': 1, '2': 2, "'": 3}[t[1:]] for t in turns.split() if t[0] == face) % 4


def stickers(state, slot):
    """{direction: letter} for the piece in this slot."""
    return {n: state[INDEX[slot, n]] for n in NORMAL.values() if (slot, n) in INDEX}


def hold_matrix(up='U', front='F'):
    """Turns cube directions into held ones: `up` ends on +y and `front` on +z."""
    u, f = np.array(NORMAL[up]), np.array(NORMAL[front])
    return np.stack([np.cross(u, f), u, f])


def rotation(axis, degrees):
    a = np.array(axis, float) / np.linalg.norm(axis)
    t = np.radians(degrees)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * (k @ k)
