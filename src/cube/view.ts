import {
  AmbientLight, DirectionalLight, Group, MathUtils, Mesh, MeshStandardMaterial, PerspectiveCamera,
  Quaternion, Scene, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FACELETS, NORMALS, SOLVED, type Face, type Turn } from './state';

const COLOURS: Record<Face, string> = {
  U: '#f7f7f5', R: '#d42a2f', F: '#17a34a', D: '#f7d117', L: '#f27a1a', B: '#1f5fd6',
};
const TURN_MS = 90;

interface Cubie { group: Group; position: Vector3; rotation: Quaternion }
interface Turning { axis: Vector3; angle: number; cubies: Cubie[]; started: number }

/** The 3D cube. It shows what it is told; the true state lives in the session. */
export class CubeView {
  /** How much of the picture's width the cube fills, held white up with green in front, and where its middle is. */
  static readonly share = 0.71;
  static readonly middle = { x: 0.466, y: 0.549 };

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
    this.camera.position.set(2.9, 3.1, 8.2);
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
    this.renderer.render(this.scene, this.camera);
  }

  private advanceTurn(time: number): void {
    // Catch up when turns arrive faster than they can be shown.
    const duration = TURN_MS / (1 + this.queue.length);
    if (!this.turning) {
      const next = this.queue.shift();
      if (!next) return;
      const axis = new Vector3(...NORMALS[next.face]);
      const quarters = next.quarters === 3 ? -1 : next.quarters;
      this.turning = {
        axis,
        angle: -quarters * Math.PI / 2,
        cubies: this.cubies.filter((c) => Math.round(c.position.dot(axis)) === 1),
        started: time,
      };
    }
    const { axis, angle, cubies, started } = this.turning;
    const progress = Math.min(1, (time - started) / duration);
    const spin = new Quaternion().setFromAxisAngle(axis, angle * MathUtils.smoothstep(progress, 0, 1));
    for (const cubie of cubies) {
      const position = cubie.position.clone().applyQuaternion(spin);
      const rotation = spin.clone().multiply(cubie.rotation);
      if (progress === 1) {
        cubie.position.copy(position).round();
        cubie.rotation.copy(rotation).normalize();
        place(cubie);
      } else {
        cubie.group.position.copy(position);
        cubie.group.quaternion.copy(rotation);
      }
    }
    if (progress === 1) this.turning = null;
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
