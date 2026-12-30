# What a renderer has to match

**30 December 2026, 07:43 UTC. The cube's shape and inside changed, after measuring the real one again. All eight pictures in `reference/` show the new cube.**

- Dimples sit further out and are larger (`CAP` in `shape.py`): 0.31 from the middle, 0.065 in radius.
- The inner corners of edge pieces are a little tighter (`TONGUE`): 0.39, still at power 2.4.
- The mark is bigger: 0.49 wide, 0.54 tall. `mark.svg` is new.
- The inside is frosted white with a faint honeycomb on corners. It takes on a little of the piece's own colours, more so near the tips, so that a resting cube still shows no grey in its star openings.
- Lights and camera are the same.

06:50 UTC. Changed: weaker patches in the reflections, so the top face keeps its colour. One studio for everything: black pieces no longer change the light. Reflections see the inside as near black. Coloured pieces keep their inner plastic when others go black.

The scene every renderer of the cube is compared against. `studio.json` holds the numbers, `scene.py` builds the same thing in Blender, `shots.json` lists the test pictures, `shape.py` is the exact shape of the pieces. Read lights and colours from `studio.json` rather than baking them in: they may still move a little.

## Axes and sizes

- x right, y up, z towards the camera (level, not tilted). One cubie is 1 unit; pieces sit at -1, 0, 1. A state's own axes are the same as in `src/cube/state.ts`.
- The lights and the camera never move. The cube turns inside them:
  `studio = tilt × Ry(-40°) × hold`, where `hold` takes the held up face to +y and the held front face to +z.
- Camera: at distance 17, 32° above level, so at (0, 9.009, 14.417), looking at the origin. Square picture, 5.55 units wide at the origin (18.55° field of view). No depth of field.
- With the default yaw the camera sees the held U, F (left) and R (right) faces.

## Lights

Rectangles facing the origin. Width runs sideways (level), height at right angles to it. Radiance is `watts / (π × width × height)`, one-sided, white.

| Centre | Size | Watts | Radiance | Seen in reflections |
| --- | --- | --- | --- | --- |
| -5, 11, 7 | 7 × 5 | 1500 | 13.64 | no |
| 6, 5, 9 | 6 × 6 | 420 | 3.714 | no |
| 10, 4, -1 | 1.4 × 9 | 420 | 10.61 | yes |
| -10, 4, -2 | 1.4 × 9 | 420 | 10.61 | yes |

The surroundings are white and give matte surfaces 0.16 from every direction. Reflections see something else in their place: 0.03 everywhere plus three soft patches, each `strength × max(0, d · towards) ^ tightness`, with `towards` normalised.

| Towards | Strength | Tightness |
| --- | --- | --- |
| -0.35, 0.75, -1 (behind, above) | 0.16 | 4 |
| -1, -0.35, 0.55 (front left, below) | 0.45 | 6 |
| 1, -0.3, 0.6 (front right, below) | 0.40 | 6 |

There is one studio. Pieces going black must not change how the others look.

Only the two strips are real shapes in a reflection, and only rounded edges ever catch them.

## Materials

Blender's Principled BSDF: clear coat over specular over diffuse, GGX. Colours are sRGB. Roughness is squared to get GGX alpha.

| | Colour | Roughness | IOR | Specular level | Coat |
| --- | --- | --- | --- | --- | --- |
| Shell | white #eeeeec, yellow #ffec00, green #12bf1c, blue #0063d8, red #d8100c, orange #ff7600 | 0.34 | 1.49 | normal | 1 |
| Inner plastic | #dcdad8, mixed in linear light with 10% of the average of the piece's own sticker colours; in a reflection 0.012 linear grey | 0.55 | 1.49 | normal | 0.15 |
| Core, a sphere of radius 1.15 | #3a3c40 | 0.5 | 1.45 | normal | 0 |
| Black piece | #232528, lifting to #2c2f33 where the surface curves; inner walls #17181b | 0.36 | 1.49 | 0.45 of normal | 0.35 |

- Every coat has roughness 0.05 and IOR 1.5.
- The shell ends 0.30 below the outer face on centres, 0.42 on edges (0.05 where an edge touches its corner neighbours, `|y| > 0.482`), and 0.05 on corners. On a corner it goes deeper towards the two inner tips of each side, up to 0.28, following the width of the opening beside it: `corner_shell` in `shape.py`. On a corner or edge each point takes the colour of the face it's furthest out on.
- Below the shell a corner's plastic keeps up to 85% of that face's colour near the same tips, fading out by 0.75 deep: `tip_glow` in `shape.py`. Without it the deepest parts that show in a star opening look grey.
- Corners have a honeycomb on their flat inner sides, 7 cells to a cubie from flat side to flat side, with lines that are 0.86 of the colour. `draw_honeycomb` in `scene.py` has the pattern. Edges and centres are smooth.
- Stickers beside a turning layer must not mirror the white inside as a pale patch: that's what the near-black in reflections is for.
- Going black changes only the black pieces, inner walls included. Everything else keeps its material.
- The mark is #0b3fe6, on the white centre only, 0.49 cubies wide and 0.54 tall (`mark.svg` covers one cubie). In a solved cube its top points at the blue side. It turns with its centre.

## Tone mapping

Khronos PBR Neutral at exposure 0 (compression starts at 0.76, desaturation 0.15, the same as three.js `NeutralToneMapping` at exposure 1), then the sRGB curve. Edges are averaged in linear light before tone mapping. Blender works this out from a table, so the darkest channel of its .png can be up to 5 of 255 off; the .exr has the exact light.

## Test pictures

`shots.json`, 900 × 900, denoised, on a transparent background. `.png` is the finished picture, `.webp` the same for pages, `.exr` the same in linear light. Turns are in cube names, from solved; `turn` is a layer caught part-way, in degrees clockwise; `tilt` lists rotations applied one after another in studio axes; `lit` are the slots that keep their colour and `litPieces` the pieces that do, wherever they are.

Start with `scrambled`: white up, green front, after `R2 F' U2 L D2 B' R U' F2 D L2 B`. Then `turning` (yellow up, orange side 33° clockwise) and `cross` (black pieces).

- The eight: `solved`, `scrambled`, `turning`, `turning-top`, `cross`, `tilted`, `behind`, `facing`.
- Compare over #0b0c0e.
- Extras such as dust, waviness, pieces that sit a hair off, grain and blur aren't in these pictures: switch them off when measuring.
- On faces that point at the camera, as in `behind`, the darkest channel in Blender's pictures is up to about 10 of 255 higher than the numbers here give. The cause isn't known, so don't tune for it.
- No reflection may wash out a colour: a sticker's saturation on the top face must stay within about 0.12 of the same colour on the front.
