"""Renders shots from shots.json, or the file named in SHOTS: shots.py <out folder> <pixels> <samples> [name ...]"""
import json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cube, scene, shape

SHOTS = json.load(open(os.environ.get('SHOTS', f'{HERE}/shots.json')))


def resolve(shot):
    """Fills in the state and turns named pieces into the slots they're in now."""
    shot = dict(shot)
    shot['state'] = cube.apply(cube.SOLVED, shot.get('turns', ''))
    if 'litPieces' in shot:
        want = {frozenset(p) for p in shot['litPieces']}
        shot['lit'] = shot['lit'] + [list(s) for s in shape.SLOTS if frozenset(cube.stickers(shot['state'], s).values()) in want]
    return shot


if __name__ == '__main__':
    out, px, samples, *names = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    for name in names or SHOTS:
        t = time.time()
        scene.render(resolve(SHOTS[name]), f'{out}/{name}', int(px), int(samples), resolution=230 if int(px) > 500 else 130)
        print(name, round(time.time() - t), 's', flush=True)
