import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three';

/** The mark on the white centre, in a square 1000 wide that covers the whole piece. */
const PATH = 'M500 260L698.6 374.7L645 405.6L500 321.9L410.6 373.5L504 427.4L527.8 413.7L462.3 375.8L502 352.9L619.2 420.5L500 489.3L301.4 374.7ZM289.1 396L487.7 510.7L487.7 740L436 710.2L436 648.3L342.7 594.4L342.7 656.3L289.1 625.3ZM342.7 486.6L436 540.5L436 584.1L342.7 530.2ZM512.3 510.7L554 486.6L657.3 546.2L657.3 427L710.9 396L710.9 625.3L683.1 641.4L565.9 578.3L565.9 709L512.3 740Z';
const SIZE = 512;
/** The drawing is 0.43 of a piece wide; on the real cube it's 0.49. */
const GROW = 1.13;

export function logoTexture(sharpness: number): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext('2d')!;
  c.fillRect(0, 0, SIZE, SIZE);
  c.translate(SIZE / 2, SIZE / 2);
  c.scale((SIZE / 1000) * GROW, (SIZE / 1000) * GROW);
  c.translate(-500, -500);
  c.fillStyle = '#fff';
  c.fill(new Path2D(PATH), 'evenodd');
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = Math.min(8, sharpness);
  return texture;
}
