/** Draws the cube with three.js. Loaded only when it's needed. */
import {
  BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NoToneMapping,
  PerspectiveCamera, Scene, ShaderMaterial, SRGBColorSpace, SphereGeometry, Vector3, Vector4, WebGLRenderer, type Texture,
} from 'three';
import { FACES, type Face } from '../cube/state';
import { arrowGeometry, arrowMaterial } from './arrow';
import { logoTexture } from './logo';
import { type Band, DISTANCE, FIELD, rearSize } from './look';
import { type PieceData, read } from './model/file';
import modelUrl from './model/pieces.bin?url';
import { axisVector, turnedPose } from './motion';
import { ARROW_COLOURS, type Painter, type Picture } from './painter';
import { Paths } from './path';
import { PIECES, PIECE_GAPS, modelTurn } from './pieces';
import { type Quat, rotate } from './quat';
import { FRAGMENT, VERTEX } from './shader';
import { PLASTIC } from './studio';

const KIND_ORDER = ['corner', 'edge', 'centre'] as const;
/** A layer has to turn this far, in radians, before the light stored for the closed gap is fully gone. */
const OPEN_AT = 0.14;
/** The arrow's own shader writes these as they are. */
const colourOf = (hex: string) => new Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
const COLOURS = { regular: colourOf(ARROW_COLOURS.regular), prime: colourOf(ARROW_COLOURS.prime), wrong: colourOf(ARROW_COLOURS.wrong) };
const SIDE_COLOURS = Object.fromEntries(FACES.map((face) => [face, colourOf(PLASTIC[face])])) as Record<Face, Vector3>;
/** Which pieces a pass draws. */
const PASS = { all: 0, solid: 1, ghosts: 2 };

let model: Promise<ReturnType<typeof read>> | null = null;
export function loadModel(): Promise<ReturnType<typeof read>> {
  model ??= fetch(modelUrl).then(async (response) => {
    if (!response.ok) throw new Error(`The cube model didn't load (${response.status})`);
    return read(await response.arrayBuffer());
  });
  model.catch(() => { model = null; });
  return model;
}

interface Batch {
  who: number[];
  /** Corners of the triangles that can be seen while the layers are straight, and of all of them. */
  seen: number;
  all: number;
  geometry: InstancedBufferGeometry;
  material: ShaderMaterial;
}

export class Stage implements Painter {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD, 1, 1, 30);
  private readonly batches: Batch[] = [];
  private readonly arrow: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly paths: Paths;
  private band: Band | null = null;
  private size = { width: 1, height: 1 };
  private readonly shared = {
    uView: { value: new Vector4(0, 0, 0, 1) },
    uAxis: { value: new Vector3(0, 1, 0) },
    uAngles: { value: new Vector3() },
    uFocus: { value: 0 },
    uSolid: { value: 1 },
    uPass: { value: PASS.all },
    uLogo: { value: null as Texture | null },
  };

  constructor(readonly canvas: HTMLCanvasElement, pieces: Record<'corner' | 'edge' | 'centre', PieceData>) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' });
    // The shader does its own.
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.camera.position.z = DISTANCE;
    this.shared.uLogo.value = logoTexture(this.renderer.capabilities.getMaxAnisotropy());
    KIND_ORDER.forEach((kind, k) => {
      const who = PIECES.flatMap((piece, i) => (piece.kind === kind ? [i] : []));
      this.batches.push(this.batch(k, who, pieceGeometry(pieces[kind]), pieces[kind].seen));
    });
    this.batches.push(this.batch(3, [-1], coreGeometry()));
    this.arrow = new Mesh(new BufferGeometry(), arrowMaterial(this.shared));
    this.arrow.frustumCulled = false;
    this.arrow.renderOrder = 1;
    this.paths = new Paths(this.shared, SIDE_COLOURS);
    this.scene.add(this.arrow, this.paths.group);
    this.renderer.autoClear = false;
  }

  /** Whether the browser has taken the graphics card away. Nothing is drawn then. */
  get lost(): boolean { return this.renderer.getContext().isContextLost(); }

  resize(width: number, height: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.size = { width, height };
    this.lens(width / height);
  }

  draw(picture: Picture): void {
    const { turning, focus, solid, toCamera, behind } = picture;
    this.shared.uAxis.value.set(...axisVector(turning.axis));
    this.shared.uAngles.value.set(turning.angles[0], 0, turning.angles[1]);
    this.shared.uFocus.value = focus;
    this.shared.uSolid.value = solid;
    const straight = !turning.angles[0] && !turning.angles[1] && solid === 1;
    for (const batch of this.batches) {
      this.fill(batch, picture);
      batch.geometry.setDrawRange(0, straight ? batch.seen : batch.all);
    }
    this.placeArrow(picture);
    this.paths.show(picture.paths, toCamera);

    this.renderer.setViewport(0, 0, this.size.width, this.size.height);
    // Set each time, because three.js forgets it when the graphics card was taken away for a while.
    this.renderer.setClearColor(0, 0);
    this.renderer.clear();
    this.render(toCamera, solid < 1);
    if (behind) {
      const size = rearSize(this.size.width, this.size.height);
      this.renderer.setViewport(this.size.width - size, this.size.height - size, size, size);
      // It lies in front of the big cube wherever the two meet.
      this.renderer.clearDepth();
      this.arrow.visible = this.paths.group.visible = false;
      const { aspect, fov } = this.camera;
      this.lens(1);
      this.render(behind, solid < 1);
      Object.assign(this.camera, { aspect, fov });
      this.camera.updateProjectionMatrix();
    }
  }

  /** Ghosts are drawn last: first how near they are, so that only their fronts show, then their colour. */
  private render({ x, y, z, w }: Quat, ghosts: boolean): void {
    this.shared.uView.value.set(x, y, z, w);
    const pass = (which: number, transparent: boolean, colorWrite: boolean) => {
      this.shared.uPass.value = which;
      for (const { material } of this.batches) Object.assign(material, { transparent, colorWrite });
      this.renderer.render(this.scene, this.camera);
    };
    if (!ghosts) { pass(PASS.all, false, true); return; }
    const [arrow, paths] = [this.arrow.visible, this.paths.group.visible];
    this.arrow.visible = this.paths.group.visible = false;
    pass(PASS.solid, false, true);
    pass(PASS.ghosts, false, false);
    this.arrow.visible = arrow;
    this.paths.group.visible = paths;
    pass(PASS.ghosts, true, true);
  }

  private placeArrow({ arrow }: Picture): void {
    this.arrow.visible = !!arrow;
    if (!arrow) return;
    const { band, colour, lean: { x, y, z, w } } = arrow;
    const { uniforms } = this.arrow.material;
    if (JSON.stringify(band) !== JSON.stringify(this.band)) {
      this.arrow.geometry.dispose();
      this.arrow.geometry = arrowGeometry(band);
      this.band = band;
    }
    uniforms.uLength.value = this.arrow.geometry.userData.length;
    uniforms.uTwo.value = band.half ? 1 : 0;
    uniforms.uColour.value = COLOURS[colour];
    uniforms.uLean.value.set(x, y, z, w);
  }

  /** On a tall canvas the width is what the cube has to fit into. */
  private lens(aspect: number): void {
    const half = Math.tan((FIELD * Math.PI) / 360) / Math.min(1, aspect);
    Object.assign(this.camera, { aspect, fov: (Math.atan(half) * 360) / Math.PI });
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    for (const { geometry, material } of [...this.batches, this.arrow]) { geometry.dispose(); material.dispose(); }
    this.paths.dispose();
    this.shared.uLogo.value?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private batch(kind: number, who: number[], geometry: InstancedBufferGeometry, seen?: number): Batch {
    const material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, premultipliedAlpha: true, uniforms: { ...this.shared, uKind: { value: kind } },
    });
    const add = (name: string, size: number) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(who.length * size), size);
      geometry.setAttribute(name, attribute);
      return attribute;
    };
    add('iAt', 3); add('iTurned', 4); add('iLit', 3); add('iGaps', 4); add('iGhost', 3); add('iGhostColours', 3);
    const colours = add('iColours', 3);
    const info = add('iInfo', 3);
    who.forEach((i, n) => {
      const sides = PIECES[i]?.sides ?? [null, null, null];
      colours.setXYZ(n, ...(sides.map((face) => Math.max(0, FACES.indexOf(face!))) as [number, number, number]));
      // A number of its own, whether it has the logo, and whether it can stay solid among ghosts.
      info.setXYZ(n, i + 1, PIECES[i]?.name === 'U' ? 1 : 0, i < 0 ? 0 : 1);
    });
    geometry.instanceCount = who.length;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    const all = geometry.getIndex()!.count;
    return { who, seen: seen ?? all, all, geometry, material };
  }

  private fill({ who, geometry }: Batch, { pieces, turning, lit, ghosts }: Picture): void {
    const at = geometry.getAttribute('iAt') as InstancedBufferAttribute;
    const turned = geometry.getAttribute('iTurned') as InstancedBufferAttribute;
    const shine = geometry.getAttribute('iLit') as InstancedBufferAttribute;
    const gaps = geometry.getAttribute('iGaps') as InstancedBufferAttribute;
    const places = geometry.getAttribute('iGhost') as InstancedBufferAttribute;
    const own = geometry.getAttribute('iGhostColours') as InstancedBufferAttribute;
    who.forEach((i, n) => {
      if (i < 0) {
        turned.setXYZW(n, 0, 0, 0, 1);
        shine.setXYZ(n, 1, 1, 1);
        return;
      }
      const pose = pieces[i];
      const now = turnedPose(pose, turning);
      const q = modelTurn(i, now);
      at.setXYZ(n, ...(now.at as [number, number, number]));
      turned.setXYZW(n, q.x, q.y, q.z, q.w);
      shine.setXYZ(n, lit[i * 3], lit[i * 3 + 1], lit[i * 3 + 2]);
      const here = [0, 1, 2].map((axis) => ghosts.find((ghost) => ghost.piece === i && ghost.axis === axis));
      places.setXYZ(n, ...(here.map((ghost) => ghost?.strength ?? 0) as [number, number, number]));
      own.setXYZ(n, ...(here.map((ghost) => (ghost ? FACES.indexOf(ghost.colour) : 0)) as [number, number, number]));
      const still = modelTurn(i, pose);
      const angle = (layer: number) => (layer ? turning.angles[layer > 0 ? 1 : 0] : 0);
      const open = PIECE_GAPS[PIECES[i].kind].map((gap) => {
        const step = Math.round(rotate(still, gap)[turning.axis]);
        if (!step || Math.abs(now.layer + step) > 1) return 0;
        const quarter = Math.PI / 2;
        const apart = Math.abs(angle(now.layer + step) - angle(now.layer)) % quarter;
        const x = Math.min(1, Math.min(apart, quarter - apart) / OPEN_AT);
        return x * x * (3 - 2 * x);
      });
      gaps.setXYZW(n, open[0], open[1], open[2], open[3] ?? 0);
    });
    for (const attribute of [at, turned, shine, gaps, places, own]) attribute.needsUpdate = true;
  }
}

function pieceGeometry(data: PieceData): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.position, 3, true));
  geometry.setAttribute('normal', new BufferAttribute(data.normal, 3, true));
  geometry.setAttribute('open', new BufferAttribute(data.open, 3, true));
  geometry.setAttribute('light', new BufferAttribute(data.light, 1, true));
  geometry.setAttribute('gaps', new BufferAttribute(data.gaps, 4, true));
  geometry.setIndex(new BufferAttribute(data.index, 1));
  return geometry;
}

/** The mechanism: only ever seen in shadow, deep in the gaps. */
function coreGeometry(): InstancedBufferGeometry {
  const sphere = new SphereGeometry(1.12, 24, 16);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', sphere.getAttribute('position'));
  geometry.setAttribute('normal', sphere.getAttribute('normal'));
  geometry.setAttribute('open', sphere.getAttribute('normal'));
  const count = sphere.getAttribute('position').count;
  geometry.setAttribute('light', new BufferAttribute(new Float32Array(count).fill(0.12), 1));
  geometry.setAttribute('gaps', new BufferAttribute(new Float32Array(count * 4), 4));
  geometry.setIndex(sphere.getIndex());
  return geometry;
}
