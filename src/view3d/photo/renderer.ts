/** Draws one moment of the cube with WebGL 2. */
import { KINDS } from './arrange';
import type { Light, Pieces } from './files';
import { SHINE_STEPS, shineTable } from './gloss';
import { markTexture } from './mark';
import { inverse, times } from './matrix';
import { type Moment, PIECE_COUNT, blocksOf, cameraMatrix, presentColours, writePieces } from './scene';
import { CUBE_FRAGMENT, CUBE_VERTEX, PIECE_TEXELS, SCREEN_FRAGMENT, SCREEN_VERTEX } from './shaders';
import { StoredLight } from './softlight';

export interface Frame { framebuffer: WebGLFramebuffer | null; x: number; y: number; width: number; height: number }

type Program = { program: WebGLProgram; at: Record<string, WebGLUniformLocation | null> };

export class Renderer {
  private readonly cube: Program;
  private readonly screen: Program;
  private readonly light: StoredLight;
  private readonly pieces: WebGLTexture;
  private readonly rows = new Float32Array(PIECE_COUNT * PIECE_TEXELS * 4);
  private readonly shine: WebGLTexture;
  private readonly mark: WebGLTexture;
  private readonly meshes: { array: WebGLVertexArrayObject; count: number; first: number; instances: number }[];
  private readonly empty: WebGLVertexArrayObject;
  private readonly scale: number;
  /** Smooth edges are worked out in linear light, so highlights don't turn edges jagged. */
  private smooth: { samples: number; format: number; width: number; height: number; many: WebGLFramebuffer; one: WebGLFramebuffer; picture: WebGLTexture; buffers: WebGLRenderbuffer[] } | null = null;

  constructor(private readonly gl: WebGL2RenderingContext, pieces: Pieces, light: Light, private readonly wide: boolean) {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No room for bright light');
    this.cube = link(gl, CUBE_VERTEX, CUBE_FRAGMENT);
    this.screen = link(gl, SCREEN_VERTEX, SCREEN_FRAGMENT);
    this.light = new StoredLight(gl, light, PIECE_COUNT);
    this.pieces = plainTexture(gl);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, PIECE_TEXELS, PIECE_COUNT);
    this.shine = plainTexture(gl);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, SHINE_STEPS, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SHINE_STEPS, 1, gl.RGBA, gl.FLOAT, shineTable());
    this.mark = markTexture(gl);
    this.scale = pieces.scale;
    let first = 0;
    this.meshes = KINDS.map((kind) => {
      const { vertices, triangles } = pieces.models[kind];
      const instances = { corner: 8, edge: 12, centre: 6, core: 6 }[kind];
      const array = gl.createVertexArray()!;
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      for (const k of [0, 1]) {
        gl.enableVertexAttribArray(k);
        gl.vertexAttribPointer(k, 3, gl.SHORT, true, 16, k * 8);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
      const mesh = { array, count: triangles.length, first, instances };
      first += instances;
      return mesh;
    });
    this.empty = gl.createVertexArray()!;
    gl.bindVertexArray(null);
  }

  draw(moment: Moment, to: Frame): void {
    const { gl, cube, screen } = this;
    // Pieces of one kind are drawn together, so they have to sit together.
    const order = [...moment.arrangement.pieces].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
    const sorted: Moment = { ...moment, arrangement: { ...moment.arrangement, pieces: order } };
    writePieces(this.rows, sorted, (table) => this.light.start(table));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pieces);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PIECE_TEXELS, PIECE_COUNT, gl.RGBA, gl.FLOAT, this.rows);
    this.light.update(sorted.arrangement, moment.held, presentColours(moment.state, moment.lit));

    const smooth = this.fit(to.width, to.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.many);
    gl.viewport(0, 0, to.width, to.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(cube.program);
    [this.pieces, this.light.records, this.light.glow, this.shine, this.mark].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    ['pieces', 'storedLight', 'sourceGlow', 'shine', 'mark'].forEach((name, i) => gl.uniform1i(cube.at[name], i));
    const { toScreen, eye } = cameraMatrix(to.width / to.height);
    gl.uniformMatrix4fv(cube.at.toScreen, false, toScreen);
    gl.uniform3f(cube.at.eye, ...eye);
    gl.uniform1f(cube.at.modelScale, this.scale);
    gl.uniform1f(cube.at.between, moment.arrangement.between);
    const { face, spin } = moment.arrangement;
    gl.uniform1i(cube.at.turning, face ? 1 : 0);
    if (face) {
      gl.uniformMatrix3fv(cube.at.toCube, false, inverse(moment.held).flat());
      gl.uniformMatrix3fv(cube.at.toLayer, false, inverse(times(moment.held, spin)).flat());
      gl.uniform3fv(cube.at['blocks[0]'], blocksOf(face));
    }
    for (const { array, count, first, instances } of this.meshes) {
      gl.bindVertexArray(array);
      gl.uniform1i(cube.at.firstPiece, first);
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, instances);
    }

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, smooth.one);
    gl.blitFramebuffer(0, 0, to.width, to.height, 0, 0, to.width, to.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);

    gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
    gl.viewport(to.x, to.y, to.width, to.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(screen.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, smooth.picture);
    gl.uniform1i(screen.at.picture, 0);
    gl.uniform2i(screen.at.corner, to.x, to.y);
    gl.uniform1i(screen.at.wide, this.wide ? 1 : 0);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /** Buffers of the right size: four samples for each pixel, then one. */
  private fit(width: number, height: number) {
    const { gl } = this;
    if (this.smooth?.width === width && this.smooth.height === height) return this.smooth;
    this.release();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const format = gl.RGBA16F;
    const many = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, many);
    const buffers = ([[format, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const).map(([kind, place]) => {
      const buffer = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
      return buffer;
    });
    const picture = plainTexture(gl);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    const one = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, one);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    return (this.smooth = { samples, format, width, height, many, one, picture, buffers });
  }

  private release(): void {
    if (!this.smooth) return;
    const { gl } = this;
    this.smooth.buffers.forEach((buffer) => gl.deleteRenderbuffer(buffer));
    gl.deleteFramebuffer(this.smooth.many);
    gl.deleteFramebuffer(this.smooth.one);
    gl.deleteTexture(this.smooth.picture);
    this.smooth = null;
  }
}

function plainTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  return texture;
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader');
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? 'Program');
  const at: Program['at'] = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i)!;
    at[name] = gl.getUniformLocation(program, name);
  }
  return { program, at };
}
