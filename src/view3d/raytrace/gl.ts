/** The few WebGL helpers the renderer needs. */
export type GL = WebGL2RenderingContext;

export function program(gl: GL, vertex: string, fragment: string): WebGLProgram {
  const made = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(made);
  return made;
}

/** Checked after all programs have started compiling, so they can compile side by side. */
export function check(gl: GL, made: WebGLProgram): void {
  if (gl.getProgramParameter(made, gl.LINK_STATUS) || gl.isContextLost()) return;
  const logs = (gl.getAttachedShaders(made) ?? []).map((s) => gl.getShaderInfoLog(s)).filter(Boolean);
  throw new Error(`Shader: ${logs.join('\n') || gl.getProgramInfoLog(made)}`);
}

export interface Picture {
  internal: number;
  format: number;
  type: number;
  width: number;
  height: number;
  data?: ArrayBufferView | null;
  smooth?: boolean;
}

export function texture(gl: GL, { internal, format, type, width, height, data = null, smooth = false }: Picture): WebGLTexture {
  const made = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, data);
  const filter = smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return made;
}

export function target(gl: GL, textures: WebGLTexture[]): WebGLFramebuffer {
  const made = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, made);
  textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  const state = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (state !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`Can't draw light maps (${state})`);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return made;
}
