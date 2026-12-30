/** The page that view3d-picture.test.ts opens in Chrome: draws what it's asked for and sends the pixels back. */
import { SOLVED } from '../src/cube/state';
import { holdTurn, lookTurn } from '../src/view3d/look';
import { posesOf } from '../src/view3d/pieces';
import { multiply } from '../src/view3d/quat';
import { Stage, loadModel } from '../src/view3d/stage';
import type { Shot } from './view3d-picture.test';

const canvas = document.body.appendChild(document.createElement('canvas'));
const stage = new Stage(canvas, await loadModel());
const shots: Shot[] = await (await fetch('shots')).json();
for (const [i, { size, look, hold, angles, black }] of shots.entries()) {
  stage.resize(size, size, 1);
  stage.draw({
    toCamera: multiply(lookTurn(look), holdTurn(hold)), pieces: posesOf(SOLVED),
    turning: { axis: 1, angles: angles ?? [0, 0] }, lit: new Float32Array(78).fill(black ? 0 : 1),
    solid: 1, focus: black ? 1 : 0, behind: null, arrow: null, ghosts: [], paths: [],
  });
  const gl = canvas.getContext('webgl2')!;
  const pixels = new Uint8Array(size * size * 4);
  gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  await fetch(`shot/${i}`, { method: 'POST', body: pixels });
}
