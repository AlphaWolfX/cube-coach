import { BOUNCE_FRAGMENT, DIRECT_FRAGMENT, MAP_VERTEX } from './maps';
import { FINISH_FRAGMENT, FINISH_VERTEX, VIEW_FRAGMENT, VIEW_VERTEX } from './pixels';
import { SCENE, TRACE } from './trace';

export interface Fineness {
  /** Points along each side of a square in the shadow maps. */
  texels: number;
  /** The same for bounced light, which is softer and needs fewer. */
  bounceTexels: number;
  /** Parts each panel is split into for its shadow. */
  parts: 4 | 6;
  /** Rays gathered per point for bounced light. */
  rays: number;
}

/** Where on a panel each part sits, from -1 to 1. Strips are split along their length only. */
const PARTS: Record<Fineness['parts'], string> = {
  4: '((s) ? vec2(0, float(k) * 0.5 - 0.75) : vec2(k & 1, k >> 1) - 0.5)',
  6: '((s) ? vec2(0, (float(k) - 2.5) / 3.0) : vec2((float(k % 3) - 1.0) * 0.6667, float(k / 3) - 0.5))',
};

const STAGES = { map: MAP_VERTEX, direct: DIRECT_FRAGMENT, bounce: BOUNCE_FRAGMENT, view: VIEW_VERTEX, pixel: VIEW_FRAGMENT, finish: FINISH_FRAGMENT, cover: FINISH_VERTEX };

export const source = (stage: keyof typeof STAGES, { texels, bounceTexels, parts, rays }: Fineness, wide: boolean): string => `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define N ${texels}
#define M ${bounceTexels}
#define SIZE ${stage === 'bounce' ? 'M' : 'N'}
#define PARTS ${parts}
#define PART(s, k) ${PARTS[parts]}
#define RAYS ${rays}
${wide ? '#define WIDE' : ''}
${SCENE}${TRACE}${STAGES[stage]}`;
