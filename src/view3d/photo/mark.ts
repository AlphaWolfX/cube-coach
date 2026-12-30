/** The mark on the white centre, drawn once into a texture. The same outline as tools/photo/mark.svg. */
const OUTLINE = 'M500.0 230.0L730.7 359.0L668.4 393.8L500.0 299.6L396.1 357.7L504.6 418.3L532.3 402.9L456.2 360.3L502.3 334.5L638.5 410.6L500.0 488.0L269.3 359.0ZM255.0 383.0L485.7 512.0L485.7 770.0L425.7 736.5L425.7 666.8L317.3 606.2L317.3 675.8L255.0 641.0ZM317.3 484.9L425.7 545.6L425.7 594.6L317.3 534.0ZM514.3 512.0L562.7 484.9L682.7 552.0L682.7 417.9L745.0 383.0L745.0 641.0L712.7 659.1L576.6 588.1L576.6 735.1L514.3 770.0Z';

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
