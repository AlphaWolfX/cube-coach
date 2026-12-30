/** The mark on the white centre, drawn once into a texture. The same outline as tools/photo/mark.svg. */
const OUTLINE = 'M500.0 260.0L698.6 374.7L645.0 405.6L500.0 321.9L410.6 373.5L504.0 427.4L527.8 413.7L462.3 375.8L502.0 352.9L619.2 420.5L500.0 489.3L301.4 374.7ZM289.1 396.0L487.7 510.7L487.7 740.0L436.0 710.2L436.0 648.3L342.7 594.4L342.7 656.3L289.1 625.3ZM342.7 486.6L436.0 540.5L436.0 584.1L342.7 530.2ZM512.3 510.7L554.0 486.6L657.3 546.2L657.3 427.0L710.9 396.0L710.9 625.3L683.1 641.4L565.9 578.3L565.9 709.0L512.3 740.0Z';

export function markTexture(gl: WebGL2RenderingContext, size = 1024): WebGLTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = '#000';
  draw.fillRect(0, 0, size, size);
  draw.scale(size / 1000, size / 1000);
  draw.fillStyle = '#fff';
  draw.fill(new Path2D(OUTLINE), 'evenodd');
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharper) gl.texParameteri(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return texture;
}
