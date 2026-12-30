import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { HOLDS } from '../src/cube/hold';
import { Orientation, drawnAs } from '../src/cube/orientation';
import { type Face, NORMALS } from '../src/cube/state';

const turnAbout = (axis: 'x' | 'y' | 'z', degrees: number) => {
  const half = (degrees * Math.PI) / 360;
  return { x: 0, y: 0, z: 0, w: Math.cos(half), [axis]: Math.sin(half) };
};

// The cube reports +x red, +y blue, +z white.
describe('how the cube is held', () => {
  it('starts white up, green front', () => {
    const o = new Orientation();
    o.update(turnAbout('z', 0));
    expect(o.grip()).toEqual({ up: 'U', front: 'F' });
  });

  it('follows a turn about the white side', () => {
    const o = new Orientation();
    o.update(turnAbout('z', 0));
    o.update(turnAbout('z', 90)); // red swings to where blue was, so orange faces you
    expect(o.grip()).toEqual({ up: 'U', front: 'L' });
  });

  it('follows flipping the cube so white is on the bottom', () => {
    const o = new Orientation();
    o.update(turnAbout('z', 0));
    o.update(turnAbout('x', 180));
    expect(o.grip()).toEqual({ up: 'D', front: 'B' });
    o.update(turnAbout('y', 180));
    expect(o.grip()).toEqual({ up: 'D', front: 'F' });
  });

  it('recentres from any starting direction', () => {
    const o = new Orientation();
    o.update(turnAbout('z', 137));
    o.update(turnAbout('z', 250));
    o.recentre();
    expect(o.grip()).toEqual({ up: 'U', front: 'F' });
    o.update(turnAbout('z', 340));
    expect(o.grip()).toEqual({ up: 'U', front: 'L' });
  });

  it('can be counted from any known hold, also before the first reading', () => {
    for (const hold of HOLDS) {
      const o = new Orientation();
      o.recentre(hold);
      expect(o.grip()).toEqual(hold);
      o.update(turnAbout('z', 137));
      expect(o.grip()).toEqual(hold);
      o.recentre({ up: 'U', front: 'F' });
      expect(o.grip()).toEqual({ up: 'U', front: 'F' });
      o.recentre(hold);
      expect(o.grip()).toEqual(hold);
    }
  });

  it('knows how every way of holding it looks', () => {
    for (const hold of HOLDS) {
      const to = (face: Face) => new Vector3(...NORMALS[face]).applyQuaternion(drawnAs(hold)).round().toArray().map((v) => v + 0);
      expect([to(hold.up), to(hold.front)]).toEqual([[0, 1, 0], [0, 0, 1]]);
    }
  });
});
