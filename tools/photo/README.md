# The photo cube

The app draws the cube live in WebGL 2 (`src/view3d/photo`). What makes it look real is worked out beforehand by the scripts here: how light gets between the pieces, past a turning layer and from one sticker to the next.

- `src/view3d/photo/studio.json`: lights, camera, colours and materials. Used by the app and by Blender. Changing it needs no new bake.
- `MATCH.md`: the scene in words, for other renderers. `FORMAT.md`: the stored files.

## Making the files

Needs Python with numpy and scipy, and g++. About 15 minutes on two threads.

```
export PHOTO_SCRATCH=/some/scratch/folder
python mesh.py                                # checks the shapes
python bake.py $PHOTO_SCRATCH/bake.npz
python pack.py $PHOTO_SCRATCH/bake.npz        # writes public/photo
```

Only needed after a change to `shape.py`, `mesh.py` or `bake.py`. If where a colour ends changes in `shape.py`, `sticker` in `shaders.ts` has to change with it.

## Comparing with Blender

Needs Python with bpy 4 or later and Pillow, and Playwright. `shots.json` is the main set, `random.json` twelve random cubes and angles, and `inside-13`, which shows the inner plastic.

```
python shots.py ref 900 64                    # Blender, a few minutes for each picture
npx vite --port 4391                          # in another window
node compare.mjs http://localhost:4391 app 900
python measure.py ref app side                # numbers, and pictures side by side with the difference times four
```

For the random set put `SHOTS=random.json` (with its full path) before the first and third commands, and use 512 instead of 900.
