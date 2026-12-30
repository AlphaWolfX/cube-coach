"""Compares the app's pictures with Blender's: measure.py <blender folder> <app folder> <side by side folder> [name ...]

Over #0b0c0e. Differences are in screen values out of 255; flat means away from any edge.
"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, maximum_filter, minimum_filter

BACK = np.array([11, 12, 14.])


def over(path):
    im = np.asarray(Image.open(path).convert('RGBA')).astype(float)
    a = im[..., 3:] / 255
    return im[..., :3] * a + BACK * (1 - a), a[..., 0]


def blocks(im):
    """Structural similarity on brightness, the usual 11-pixel window."""
    return im @ [.2126, .7152, .0722]


def similarity(a, b):
    a, b = blocks(a), blocks(b)
    f = lambda v: gaussian_filter(v, 1.5)
    ma, mb = f(a), f(b)
    va, vb, c = f(a * a) - ma * ma, f(b * b) - mb * mb, f(a * b) - ma * mb
    return ((2 * ma * mb + 6.5) * (2 * c + 58.5)) / ((ma ** 2 + mb ** 2 + 6.5) * (va + vb + 58.5))


if __name__ == '__main__':
    ref, app, out, *names = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    print(f'{"":14} mean  flat  worst 1%  PSNR   SSIM')
    rows = []
    for name in names or sorted(f[:-4] for f in os.listdir(app) if f.endswith('.png') and os.path.exists(f'{ref}/{f}')):
        a, alpha = over(f'{ref}/{name}.png')
        b, _ = over(f'{app}/{name}.png')
        if a.shape != b.shape:
            b = np.asarray(Image.fromarray(np.rint(b).astype(np.uint8)).resize(a.shape[1::-1], Image.LANCZOS)).astype(float)
        cube = maximum_filter(alpha, 5) > 0
        d = np.abs(a - b)
        lum = blocks(a)
        flat = (maximum_filter(lum, 9) - minimum_filter(lum, 9) < 10) & (minimum_filter(alpha, 9) == 1)
        row = (d[cube].mean(), d[flat].mean(), np.percentile(d[cube].max(-1), 99), 10 * np.log10(255 ** 2 / ((a - b)[cube] ** 2).mean()), similarity(a, b)[cube].mean())
        rows.append(row)
        print(f'{name:14} {row[0]:4.2f}  {row[1]:4.2f}  {row[2]:7.1f}  {row[3]:5.1f}  {row[4]:.4f}')
        gain = np.clip(np.abs(a - b) * 4, 0, 255)
        Image.fromarray(np.concatenate([a, b, gain], 1).round().astype(np.uint8)).save(f'{out}/{name}.png')
    print(f'{"mean":14} ' + '{:4.2f}  {:4.2f}  {:7.1f}  {:5.1f}  {:.4f}'.format(*np.mean(rows, 0)))
