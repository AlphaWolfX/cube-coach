"""Packs the pieces and their stored light into public/photo for the app. See FORMAT.md. Usage: pack.py bake.npz"""
import gzip, json, os, sys
import numpy as np
import bake, mesh, shape

OUT = os.path.join(bake.HERE, '../../public/photo')
KINDS = (*shape.KINDS, 'core')
SCALE = 1.2           # the largest coordinate a point can have


def container(about, *blocks):
    """The length of a JSON description, the description, then the numbers, everything on multiples of 4 bytes."""
    head = json.dumps(about, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    out = np.uint32(len(head)).tobytes() + head
    for b in blocks:
        raw = np.ascontiguousarray(b).tobytes()
        out += raw + b'\0' * (-len(raw) % 4)
    return out


def write(name, data):
    path = f'{OUT}/{name}'
    with open(path, 'wb') as f:
        f.write(gzip.compress(data, 9, mtime=0))
    print(name, f'{len(data) / 1e6:.2f} MB, packed {os.path.getsize(path) / 1e6:.3f} MB')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    about, blocks, start = {'scale': SCALE, 'kinds': {}}, [], 0
    for kind in KINDS:
        v, n, f = mesh.build(kind)
        points = np.zeros((len(v), 8), np.int16)
        points[:, :3] = np.rint(v / SCALE * 32767)
        points[:, 4:7] = np.rint(n * 32767)
        about['kinds'][kind] = {'points': len(v), 'triangles': len(f), 'pointsAt': start, 'trianglesAt': start + points.nbytes}
        index = f.astype(np.uint16).ravel()
        blocks += [points, index]
        start += points.nbytes + index.nbytes + (-index.nbytes % 4)
    write('pieces.bin', container(about, *blocks))

    tables = np.load(sys.argv[1])
    names = [f'resting{j}_0' for j in range(len(bake.RESTING))]
    names += [f'turning{j}_{s}' for s in range(1, bake.STEPS) for j in range(len(bake.TURNING))]
    records = [tables[n] for n in names]
    about = {'steps': bake.STEPS, 'points': [len(r) for r in records]}
    # Turned on its side: the same byte of every record in a row packs much better.
    write('light.bin', container(about, np.concatenate(records).T))
