/** The arrow for the next turn: a ribbon that hugs the layer and runs round its edge. */
import { BufferAttribute, BufferGeometry, ShaderMaterial, Vector3, Vector4 } from 'three';
import type { Vec } from '../cube/state';
import type { Band } from './look';

/** How far the ribbon floats from the middle of the cube, and how round it goes over the edge. */
const OUT = 1.525;
const BEND = 0.12;
/** Half the width of the strip it's drawn on. */
const HALF_WIDTH = 0.42;
/** A half turn starts and ends this far from the middle of its sides, so it covers both. */
const HALF_TURN_REACH = 1.12;

interface Step { out: number; along: number }

/** Points on the ribbon's path, measured along the first side and then the second. */
function path(reach: number): { steps: Step[]; at: number[] } {
  const steps: Step[] = [{ out: OUT, along: -reach }];
  const flat = OUT - BEND;
  for (let i = 0; i <= 8; i++) steps.push({ out: OUT, along: -reach + ((flat + reach) * i) / 8 });
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    steps.push({ out: flat + BEND * Math.cos(a), along: flat + BEND * Math.sin(a) });
  }
  for (let i = 1; i <= 8; i++) steps.push({ out: flat - ((flat + reach) * i) / 8, along: OUT });
  let length = 0;
  const at = steps.map((step, i) => {
    if (i) length += Math.hypot(step.out - steps[i - 1].out, step.along - steps[i - 1].along);
    return length;
  });
  return { steps, at };
}

/** The strip for a band, with distances along and across it for the shader to draw the arrow in. */
export function arrowGeometry({ axis, from, to, half, middle, wide }: Band): BufferGeometry {
  const { steps, at } = path(half ? HALF_TURN_REACH : 0);
  const point = ({ out, along }: Step, side: number): Vec =>
    [0, 1, 2].map((k) => from[k] * out + to[k] * along + axis[k] * ((middle ? 0 : wide ? 0.5 : 1) + side * HALF_WIDTH)) as unknown as Vec;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(steps.flatMap((s) => [...point(s, -1), ...point(s, 1)])), 3));
  geometry.setAttribute('along', new BufferAttribute(new Float32Array(at.flatMap((v) => [v, -HALF_WIDTH, v, HALF_WIDTH])), 2));
  geometry.setIndex(steps.slice(1).flatMap((_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]));
  geometry.userData.length = at.at(-1);
  return geometry;
}

export function arrowMaterial(shared: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: 2, premultipliedAlpha: true,
    uniforms: { ...shared, uLean: { value: new Vector4(0, 0, 0, 1) }, uColour: { value: new Vector3(1, 1, 1) }, uLength: { value: 1 }, uTwo: { value: 0 }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
attribute vec2 along;
uniform vec4 uView;
uniform vec4 uLean;
varying vec2 vAlong;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vAlong = along;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(turn(uView, turn(uLean, position)), 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColour;
uniform float uLength;
uniform float uTwo;
uniform float uAlpha;
varying vec2 vAlong;
/* Distance to a rounded triangle with its point at the origin, opening backwards. */
float head(vec2 p) {
  const vec2 corner = vec2(-0.36, 0.25);
  p.y = abs(p.y);
  vec2 edge = corner * clamp(dot(p, corner) / dot(corner, corner), 0.0, 1.0);
  float slant = length(p - edge);
  vec2 q = vec2(corner.x, min(p.y, corner.y));
  float back = length(p - q);
  bool inside = p.x > corner.x && p.y * -corner.x < corner.y * -p.x;
  return (inside ? -1.0 : 1.0) * min(slant, back) - 0.035;
}
void main() {
  vec2 p = vec2(vAlong.x - uLength + 0.06, vAlong.y);
  bool two = uTwo > 0.5;
  float shape = head(p);
  if (two) shape = min(shape, head(p + vec2(0.46, 0.0)));
  float shaft = max(abs(p.y) - 0.085, p.x - (two ? -0.8 : -0.34));
  shape = min(shape, shaft);
  float soft = max(fwidth(vAlong.y), 1e-4);
  // The tail fades in, so the way it points is clear at a glance.
  float tail = smoothstep(0.02, uLength * 0.45, vAlong.x);
  float fill = clamp(0.5 - shape / soft, 0.0, 1.0) * tail;
  // A shadow round it, so that it shows on any sticker.
  float shade = 0.6 * (1.0 - smoothstep(0.0, 0.11, shape)) * min(1.0, tail * 1.4);
  float alpha = fill + shade * (1.0 - fill);
  gl_FragColor = vec4(uColour * fill, alpha) * uAlpha;
}`,
  });
}
