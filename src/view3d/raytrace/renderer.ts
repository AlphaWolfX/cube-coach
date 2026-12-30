import { check, program, target, texture, type GL } from './gl';
import { SHINE } from './shine';
import { MOST_TILES, SceneData } from './scene';
import { source, type Fineness } from './shaders';
import { pointGrid } from './shape';
import { TILES_ACROSS, TILES_DOWN } from './trace';

/** Squares along each side of a piece's side in the mesh. Only outlines depend on it. */
const STEPS = 20;
/** Times bounced light is followed within each picture. */
const RUNS = 2;
const MARK_SIZE = 1024;
const MARK = 'M500 260L698.6 374.7L645 405.6L500 321.9L410.6 373.5L504 427.4L527.8 413.7L462.3 375.8L502 352.9L619.2 420.5L500 489.3L301.4 374.7ZM289.1 396L487.7 510.7L487.7 740L436 710.2L436 648.3L342.7 594.4L342.7 656.3L289.1 625.3ZM342.7 486.6L436 540.5L436 584.1L342.7 530.2ZM512.3 510.7L554 486.6L657.3 546.2L657.3 427L710.9 396L710.9 625.3L683.1 641.4L565.9 578.3L565.9 709L512.3 740Z';

/** Draws a scene: shadows, bounced light, then the picture. Knows nothing about time. */
export class Renderer {
  private readonly direct: WebGLProgram;
  private readonly bounce: WebGLProgram;
  private readonly view: WebGLProgram;
  private readonly scene: WebGLBuffer;
  private readonly tiles: WebGLBuffer;
  private readonly blockers: WebGLBuffer;
  private readonly shape: WebGLVertexArrayObject;
  private readonly points: WebGLTexture;
  private readonly normals: WebGLTexture;
  private readonly mesh: WebGLTexture;
  private readonly mark: WebGLTexture;
  private readonly shine: WebGLTexture;
  private readonly seen: WebGLTexture;
  private readonly light: WebGLTexture;
  private readonly bounced: [WebGLTexture, WebGLTexture];
  private readonly directTarget: WebGLFramebuffer;
  private readonly bounceTargets: [WebGLFramebuffer, WebGLFramebuffer];
  private again: WebGLUniformLocation | null = null;
  private ready = false;

  constructor(private readonly gl: GL, private readonly fineness: Fineness, wide: boolean) {
    if (!gl.getExtension('EXT_color_buffer_half_float') && !gl.getExtension('EXT_color_buffer_float')) {
      throw new Error("This device can't store light maps");
    }
    const map = source('map', fineness, wide);
    this.direct = program(gl, map, source('direct', fineness, wide));
    this.bounce = program(gl, map, source('bounce', fineness, wide));
    this.view = program(gl, source('view', fineness, wide), source('pixel', fineness, wide));

    const { texels } = fineness;
    const grid = pointGrid(texels);
    const fixed = { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
    this.points = texture(gl, { ...fixed, width: grid.width, height: grid.height, data: grid.points });
    this.normals = texture(gl, { ...fixed, width: grid.width, height: grid.height, data: grid.normals });
    const mesh = pointGrid(STEPS + 1);
    this.mesh = texture(gl, { ...fixed, width: mesh.width, height: mesh.height, data: mesh.points });
    this.shine = texture(gl, { internal: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT, width: 16, height: 3, data: SHINE, smooth: true });
    this.mark = this.drawMark();

    const size = { width: TILES_ACROSS * texels, height: TILES_DOWN * texels, smooth: true };
    const half = { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, ...size };
    this.seen = texture(gl, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, ...size });
    this.light = texture(gl, half);
    this.bounced = [texture(gl, half), texture(gl, half)];
    this.directTarget = target(gl, [this.seen, this.light]);
    this.bounceTargets = [target(gl, [this.bounced[0]]), target(gl, [this.bounced[1]])];

    this.scene = gl.createBuffer();
    this.tiles = gl.createBuffer();
    this.blockers = gl.createBuffer();
    this.shape = gl.createVertexArray();
    gl.bindVertexArray(this.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tiles);
    gl.bufferData(gl.ARRAY_BUFFER, MOST_TILES * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribIPointer(0, 4, gl.BYTE, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blockers);
    gl.bufferData(gl.ARRAY_BUFFER, MOST_TILES * 16, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  /** The brand mark on the white centre, drawn from its outline. */
  private drawMark(): WebGLTexture {
    const { gl } = this;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = MARK_SIZE;
    const pen = canvas.getContext('2d')!;
    pen.scale(MARK_SIZE / 1000, MARK_SIZE / 1000);
    pen.fillStyle = '#f00';
    pen.fill(new Path2D(MARK), 'evenodd');
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const slanted = gl.getExtension('EXT_texture_filter_anisotropic');
    if (slanted) gl.texParameterf(gl.TEXTURE_2D, slanted.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return made;
  }

  private prepare(scene: SceneData): void {
    const { gl } = this;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.scene);
    gl.bufferData(gl.UNIFORM_BUFFER, scene.block.data.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.scene);
    const samplers: [WebGLProgram, Record<string, number>][] = [
      [this.direct, { uPoints: 0, uNormals: 1 }],
      [this.bounce, { uPoints: 0, uNormals: 1, uLight: 2, uBefore: 3 }],
      [this.view, { uMesh: 0, uSeen: 1, uLight: 2, uBounce: 3, uMarkMap: 4, uShine: 5 }],
    ];
    for (const [made, names] of samplers) {
      check(gl, made);
      gl.useProgram(made);
      gl.uniformBlockBinding(made, gl.getUniformBlockIndex(made, 'Scene'), 0);
      for (const [name, unit] of Object.entries(names)) gl.uniform1i(gl.getUniformLocation(made, name), unit);
    }
    this.again = gl.getUniformLocation(this.bounce, 'uAgain');
    gl.useProgram(this.view);
    gl.uniform1i(gl.getUniformLocation(this.view, 'uSteps'), STEPS);
    this.ready = true;
  }

  private bind(...textures: WebGLTexture[]): void {
    const { gl } = this;
    textures.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
  }

  /** Every picture is worked out from the scene alone: nothing is kept from the one before. */
  draw(scene: SceneData, width: number, height: number): void {
    const { gl } = this;
    if (!this.ready) this.prepare(scene);
    const texels = this.fineness.texels;

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.scene);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, scene.block.data);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tiles);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, scene.tiles, 0, scene.lit * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blockers);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, scene.blockers, 0, scene.lit * 4);
    gl.bindVertexArray(this.shape);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, TILES_ACROSS * texels, TILES_DOWN * texels);
    gl.useProgram(this.direct);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.directTarget);
    this.bind(this.points, this.normals);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, scene.lit);

    gl.useProgram(this.bounce);
    for (let run = 0; run < RUNS; run++) {
      const into = (RUNS + run) & 1;
      gl.uniform1i(this.again, run);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bounceTargets[into]);
      this.bind(this.points, this.normals, this.light, this.bounced[1 - into]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, scene.lit);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(this.view);
    this.bind(this.mesh, this.seen, this.light, this.bounced[1], this.mark, this.shine);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, STEPS * STEPS * 6, scene.seen);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const { gl } = this;
    for (const p of [this.direct, this.bounce, this.view]) gl.deleteProgram(p);
    for (const b of [this.scene, this.tiles, this.blockers]) gl.deleteBuffer(b);
    for (const f of [this.directTarget, ...this.bounceTargets]) gl.deleteFramebuffer(f);
    for (const t of [this.points, this.normals, this.mesh, this.mark, this.shine, this.seen, this.light, ...this.bounced]) {
      gl.deleteTexture(t);
    }
    gl.deleteVertexArray(this.shape);
  }
}
