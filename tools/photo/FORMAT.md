# The two files in public/photo

`pieces.bin` holds the shapes, `light.bin` how light reaches every point of them. Neither knows about lights, colours or the way the cube is held, so all of those can change while the app runs. `mesh.py`, `bake.py` and `pack.py` write them; `files.ts`, `softlight.ts` and `arrange.ts` read them.

Both are gzip. Unpacked, both are: a `u32` with the length of a JSON text, the JSON text (padded with spaces to a multiple of 4 bytes), then numbers. Everything is little-endian.

## Axes

One piece is 1 unit wide. x right, y up, z towards you, as in `src/cube/state.ts`. A corner is modelled pointing along +x +y +z, an edge along +x +z, a centre along +z, all around their own middle. The core is modelled as the sixth of a ball behind the +z centre, around the middle of the cube. Every other place is one of the 24 rotations of these.

## pieces.bin

`{ "scale": 1.2, "kinds": { "corner": { "points", "triangles", "pointsAt", "trianglesAt" }, "edge", "centre", "core" } }`

- At `pointsAt` bytes after the JSON: for each point 8 × `i16`: x, y, z, 0, then its normal x, y, z, 0. Divide by 32767; places also times `scale`.
- At `trianglesAt`: 3 × `u16` for each triangle, anticlockwise from outside.

## light.bin

`{ "steps": 8, "points": [ ... ] }`: how many points each table has. A table has one record of 128 bytes for each point of its piece, in the order of `pieces.bin`.

The data is every table after another, but turned on its side: first byte 0 of every record, then byte 1 of every record, and so on. It packs much better that way.

### Which table

| Tables | Piece | For |
| --- | --- | --- |
| 0 to 3 | corner (1,1,1), edge (1,0,1), centre (0,0,1), core (0,0,1) | a cube with every layer in place |
| 4 + 9 × (step − 1) + 0 to 3 | corner (1,1,1), edge (0,1,1), centre (0,1,0), core (0,1,0) | the top layer turned `step` × 11.25° clockwise: pieces in it |
| … + 4 to 6 | edge (1,0,1), centre (0,0,1), core (0,0,1) | the same moment, pieces beside it |
| … + 7, 8 | corner (1,-1,1), edge (0,-1,1) | the same moment, pieces under it |

Steps run from 1 to 7. Steps 0 and 8 are the first four tables. Any piece and any layer is a rotation of one of these, and a moment between two steps is a mix of the two results. The bottom centre and the core behind it don't notice the turn and use tables 2 and 3.

### A record

A map of the half-space a point can see. The half-space is flattened onto a square so that every cell passes on the same share of light to a matte surface: a unit direction (a, b, c), with c along the normal, sits at (a, b) in a disk, and the disk is pulled out to a square as in `toSquare` in `softlight.ts` (`to_disk` in `bake.py` is the way back). a and b run along two directions beside the normal n, in the piece's own axes:

```
g = n.z >= 0 ? 1 : -1;  k = -1 / (g + n.z);  m = n.x * n.y * k
a: (1 + g * n.x * n.x * k, g * m, -g * n.x)      b: (m, g + n.y * n.y * k, -n.y)
```

- **Bytes 0 to 63, how clear:** 16 × 16 cells of 2 bits, row by row, a picking the row and b the cell in it. The lowest bits are the first cell. 0 is blocked, 3 is clear.
- **Bytes 64 to 127, what's in the way:** 8 × 8 cells of 1 byte in the same order. Bits 0 to 5 are what blocks most of the cell: 0 to 53 a sticker, 54 inner plastic, 55 the core, 63 nothing. Bits 6 and 7 are how much light reaches that thing, v: (v / 3)² of what it would get with nothing around it, light from its own neighbours included.

Sticker numbers are those of `FACELETS` in `src/cube/state.ts`, for the cube the table was made with and before its layer turned. For another piece or layer, rotate the sticker's place and side the same way as the piece; `arrange.ts` does this, and its tests check it against the cube.

A piece doesn't block its own light, except in the hollows of the centres. Where a flat side is covered by the next layer, its points hold what is seen from the nearest place that isn't covered, so the contact shadow is right at the edge and nothing darker smears out from under it.

### Lighting a point

- From a lamp: its light × slant × how clear its direction is (between the four nearest cells).
- From even surroundings: their light × the average of all clear cells.
- From neighbours: for each of the 64 cells, the blocked share × (v / 3)² × light on the open sticker × its colour, all averaged. This is why colours show on their neighbours, live.
- Reflections look up the mirrored direction in the same maps: clear shows the studio, blocked shows the neighbour.

`softLight` in `softlight.ts` does all of this in a vertex shader. It keeps soft light and what a reflection needs apart, so a renderer that traces its own reflections can use the first and leave the rest.
