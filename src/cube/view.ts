import {
  AmbientLight, BackSide, CatmullRomCurve3, ConeGeometry, DirectionalLight, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, TubeGeometry, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FACELETS, NORMALS, SOLVED, type Face, type Turn } from './state';

const COLOURS: Record<Face, string> = {
  U: '#f7f7f5', R: '#d42a2f', F: '#17a34a', D: '#f7d117', L: '#f27a1a', B: '#1f5fd6',
};
const TURN_MS = 90;
/** How far a layer has already moved when it's the next one to turn. */
const LEAN = MathUtils.degToRad(16);

interface Cubie { group: Group; position: Vector3; rotation: Quaternion }
/** A layer and which way it goes, in radians around its axis. */
interface Layer { axis: Vector3; angle: number; cubies: Cubie[] }
interface Turning extends Layer { from: number; started: number }

/** The 3D cube. It shows what it is told; the true state lives in the session. */
export class CubeView {
  /** How much of the picture's width the cube fills, held white up with green in front, and where its middle is. */
  static readonly share = 0.805;
  /** Nearly the point it turns around. The nearest corner reaches a little further down than the others do up. */
  static readonly middle = { x: 0.49, y: 0.525 };

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(34, 1, 0.1, 50);
  private readonly cube = new Group();
  private readonly cubies: Cubie[] = [];
  private readonly stickers: Mesh[] = [];
  private readonly materials: Record<Face, MeshStandardMaterial>;
  private readonly target = new Quaternion();
  private readonly queue: Turn[] = [];
  private turning: Turning | null = null;
  private coming: Turn | null = null;
  private readonly arrow = new Arrow();
  /** Something changed since the last picture. */
  private changed = true;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement);

    this.materials = Object.fromEntries(Object.entries(COLOURS).map(([face, color]) =>
      [face, new MeshStandardMaterial({ color, roughness: 0.45 })])) as Record<Face, MeshStandardMaterial>;
    this.build();

    const key = new DirectionalLight('#ffffff', 1.9);
    key.position.set(3, 6, 8);
    this.scene.add(this.cube, new AmbientLight('#ffffff', 1.5), key);
    this.cube.add(this.arrow.group);
    // Three sides about equally: then every layer shows, and the ring behind it stays clear.
    this.camera.position.set(4.6, 4.6, 6.5);
    this.camera.lookAt(0, 0, 0);

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.rest(false);
  }

  /** Stops drawing while the cube can't be seen. */
  rest(resting: boolean): void { this.renderer.setAnimationLoop(resting ? null : (time) => this.frame(time)); }

  /** Jump straight to a state. */
  show(state: string): void {
    this.changed = true;
    this.queue.length = 0;
    this.turning = null;
    for (const cubie of this.cubies) {
      cubie.position.copy(cubie.group.userData.home as Vector3);
      cubie.rotation.identity();
      place(cubie);
    }
    this.stickers.forEach((sticker, i) => { sticker.material = this.materials[state[i] as Face]; });
  }

  turn(turn: Turn): void { this.queue.push(turn); }

  /** Shows which turn to make: its layer leans that way, with an arrow around it, red if it undoes a mistake. */
  next(turn: Turn | null, wrong = false): void {
    this.coming = turn;
    this.arrow.colour(wrong);
    this.changed = true;
  }

  /** How the cube is held. The view glides there, which hides gaps between gyro readings. */
  hold(orientation: Quaternion): void { this.target.copy(orientation); }

  private build(): void {
    const body = new RoundedBoxGeometry(0.98, 0.98, 0.98, 3, 0.09);
    const tile = new RoundedBoxGeometry(0.86, 0.86, 0.05, 3, 0.02);
    const dark = new MeshStandardMaterial({ color: '#17181a', roughness: 0.6 });
    const at = new Map<string, Cubie>();
    for (const { position } of FACELETS) {
      if (at.has(position.join())) continue;
      const group = new Group();
      const home = new Vector3(...position);
      group.userData.home = home;
      group.add(new Mesh(body, dark));
      const cubie = { group, position: home.clone(), rotation: new Quaternion() };
      place(cubie);
      at.set(position.join(), cubie);
      this.cubies.push(cubie);
      this.cube.add(group);
    }
    FACELETS.forEach(({ position, normal }, i) => {
      const sticker = new Mesh(tile, this.materials[SOLVED[i] as Face]);
      const out = new Vector3(...normal);
      sticker.position.copy(out).multiplyScalar(0.475);
      sticker.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), out);
      at.get(position.join())!.group.add(sticker);
      this.stickers.push(sticker);
    });
  }

  private frame(time: number): void {
    if (!this.changed && !this.turning && !this.queue.length && this.cube.quaternion.angleTo(this.target) < 1e-3) return;
    this.changed = false;
    this.advanceTurn(time);
    this.cube.quaternion.slerp(this.target, 0.35);
    if (!this.turning) {
      this.cubies.forEach(place);
      const coming = this.coming && this.layer(this.coming);
      if (coming) spin(coming, Math.sign(coming.angle) * LEAN);
      this.arrow.point(coming, this.cube.worldToLocal(this.camera.position.clone()));
    }
    this.renderer.render(this.scene, this.camera);
  }

  private layer({ face, quarters }: Turn): Layer {
    const axis = new Vector3(...NORMALS[face]);
    return {
      axis,
      angle: -(quarters === 3 ? -1 : quarters) * Math.PI / 2,
      cubies: this.cubies.filter((c) => Math.round(c.position.dot(axis)) === 1),
    };
  }

  private advanceTurn(time: number): void {
    // Catch up when turns arrive faster than they can be shown.
    const duration = TURN_MS / (1 + this.queue.length);
    if (!this.turning) {
      const next = this.queue.shift();
      if (!next) return;
      const layer = this.layer(next);
      const leaning = this.coming?.face === next.face && (this.coming.quarters === 3) === (next.quarters === 3);
      this.cubies.forEach(place);
      this.turning = { ...layer, from: leaning ? Math.sign(layer.angle) * LEAN : 0, started: time };
    }
    const { angle, cubies, from, started } = this.turning;
    const progress = Math.min(1, (time - started) / duration);
    spin(this.turning, from + (angle - from) * MathUtils.smoothstep(progress, 0, 1));
    if (progress < 1) return;
    for (const { group, position, rotation } of cubies) {
      position.copy(group.position).round();
      rotation.copy(group.quaternion).normalize();
    }
    this.turning = null;
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.changed = true;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}

function place({ group, position, rotation }: Cubie): void {
  group.position.copy(position);
  group.quaternion.copy(rotation);
}

/** Shows a layer turned this far from where it belongs. */
function spin({ axis, cubies }: Layer, angle: number): void {
  const by = new Quaternion().setFromAxisAngle(axis, angle);
  for (const { group, position, rotation } of cubies) {
    group.position.copy(position).applyQuaternion(by);
    group.quaternion.copy(by).multiply(rotation);
  }
}

/** Bends around the near side of a layer, whichever layer that is. */
class Arrow {
  readonly group = new Group();
  private readonly line = new MeshBasicMaterial({ color: '#ffffff', depthTest: false });

  constructor() {
    const at = (angle: number) => new Vector3(Math.cos(angle), Math.sin(angle), 0).multiplyScalar(1.8);
    const points = Array.from({ length: 24 }, (_, i) => at((1 - (i / 23) * 1.9) * 0.85));
    const curve = new CatmullRomCurve3(points);
    // Its dark edge keeps it apart from a white sticker.
    const edge = new MeshBasicMaterial({ color: '#0b0c0d', side: BackSide, depthTest: false });
    // Drawn over the cube, first the edge and then the line.
    for (const [material, extra, renderOrder] of [[edge, 0.035, 1], [this.line, 0, 2]] as const) {
      const head = new Mesh(new ConeGeometry(0.15 + extra * 1.6, 0.32 + extra * 3, 24), material);
      head.position.copy(at(-0.85));
      head.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), at(-0.85 - Math.PI / 2).normalize());
      const tube = new Mesh(new TubeGeometry(curve, 48, 0.05 + extra, 12), material);
      tube.renderOrder = head.renderOrder = renderOrder;
      this.group.add(tube, head);
    }
  }

  colour(wrong: boolean): void { this.line.color.set(wrong ? '#ff5247' : '#ffffff'); }

  /** `eye` is where it's seen from, in the cube's own space. */
  point(layer: Layer | null, eye: Vector3): void {
    this.group.visible = !!layer;
    if (!layer) return;
    const { axis, angle } = layer;
    const near = eye.clone().addScaledVector(axis, -eye.dot(axis)).normalize();
    this.group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(near, axis.clone().cross(near), axis));
    this.group.position.copy(axis);
    this.group.scale.y = angle < 0 ? 1 : -1;
  }
}
