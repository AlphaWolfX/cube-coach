import { COLOUR } from '../cube/hold';
import {
  MOVES, SLOTS, type Spot, type TurnCode, cornerCode, cornerSlot, cornerStickers, edgeCode, edgePlace,
  edgeSlot, facing, homeSpot, pairName, together, touching, turnOf,
} from './pieces';
import type { Part } from './search';
import { type Piece, say } from './words';

/** The three ideas every pair is made of: get one out of the other's way, bring them together, put them in. */
export type Idea = 'separate' | 'pair' | 'insert';

export interface StepPlan {
  idea: Idea;
  turns: TurnCode[];
  say: string;
  /** The same for the same idea on any pair and any side, so a learned sentence can be dropped. */
  key: string;
}

/** What one opening or closing turn does to a piece. */
type Motion = 'lift' | 'tuck' | 'swing' | 'still';

const onTop = (piece: Piece, spot: Spot): boolean => (piece === 'corner' ? cornerSlot(spot) < 0 : edgePlace(spot) >= 4 && edgeSlot(spot) < 0);
const codeOf = (piece: Piece, spot: Spot): number => (piece === 'corner' ? cornerCode(spot) : edgeCode(spot));

function motion(piece: Piece, before: Spot, after: Spot): Motion {
  if (codeOf(piece, before) === codeOf(piece, after)) return 'still';
  if (!onTop(piece, before)) return onTop(piece, after) ? 'lift' : 'still';
  return onTop(piece, after) ? 'swing' : 'tuck';
}

/** Splits one insert into the steps worth a sentence each. */
function explainPart(slot: number, from: Spot, { before, insert }: Part, last: boolean, towardsYou: boolean): { steps: StepPlan[]; to: Spot } {
  const lined = before === null ? from : MOVES[before][from];
  const opened = MOVES[insert.open][lined];
  const turned = MOVES[insert.top][opened];
  const to = MOVES[insert.close][turned];
  const opening = [...(before === null ? [] : [before]), insert.open];
  const closing = [insert.top, insert.close];
  const side = COLOUR[turnOf(insert.open).face];
  /** Named only when it isn't the pair's own. */
  const elsewhere = insert.slot === slot ? null : pairName(SLOTS[insert.slot]);
  const step = (idea: Idea, turns: TurnCode[], key: string, text: string): StepPlan => ({ idea, turns, say: text, key });
  const two = (first: [Idea, string, string], second: [Idea, string, string]) => ({
    steps: [step(first[0], opening, first[1], first[2]), step(second[0], closing, second[1], second[2])], to,
  });
  const one = (key: string, text: string) => ({ steps: [step('separate', [...opening, ...closing], key, text)], to });

  if (last) {
    const close: [Idea, string, string] = ['insert', 'close', say.close()];
    if (!together(slot, from)) return two(['pair', 'rule', say.rule(side, towardsYou)], close);
    return before === null
      ? two(['insert', 'straight-in', say.straightIn(side, towardsYou)], close)
      : two(['insert', 'clear', say.clear(side)], close);
  }

  const corner = motion('corner', lined, opened);
  const edge = motion('edge', lined, opened);
  const whiteUp = facing(cornerStickers(slot, from), 'U') === 'D';
  const tipped = whiteUp && facing(cornerStickers(slot, to), 'U') !== 'D';

  if (together(slot, to)) {
    const joined = touching(slot, opened) === 'match';
    const cornerLater = motion('corner', turned, to);
    const edgeLater = motion('edge', turned, to);
    const meet: [Idea, string, string] = joined ? ['pair', 'slide-away', say.slideAway()]
      : cornerLater === 'lift' ? ['pair', 'corner-rises', say.rise('corner')]
        : edgeLater === 'lift' && cornerLater === 'swing' ? ['pair', 'both-meet', say.riseAndSwing()]
          : edgeLater === 'lift' ? ['pair', 'edge-rises', say.rise('edge')]
            : ['pair', 'corner-swings', say.swing()];
    if (corner === 'lift' && edge === 'lift') return two(['separate', 'lift-block', say.liftBlock(pairName(SLOTS[insert.slot]))], meet);
    if (joined && touching(slot, from) === 'match') return two(['pair', 'tip-block', say.tipBlock(side)], meet);
    if (joined && edge === 'lift') return two(['pair', 'tip-to-edge', say.tipToEdge(side)], meet);
    if (joined) return two(['pair', 'lift-to-edge', elsewhere ? say.liftToEdgeFrom(side, elsewhere) : say.liftToEdge(side)], meet);
    return two(hide(), meet);
  }

  if (cornerSlot(from) < 0 && cornerSlot(to) >= 0) return one('park-corner', say.park('corner'));
  if (edgeSlot(from) < 0 && edgeSlot(to) >= 0) return one('park-edge', say.park('edge'));
  if (corner === 'lift' && edge === 'lift') return one('lift-both', say.liftBoth(elsewhere));
  if (corner === 'lift') return one(...lift('corner'));
  if (edge === 'lift') return tipped ? one('tip-and-lift', say.tipAndLift(side)) : one(...lift('edge'));
  if (tipped) return one('tip', say.tip(side));
  const down: Piece | null = edge === 'tuck' ? 'edge' : corner === 'tuck' ? 'corner' : null;
  if (!down) return one('swing-first', say.swingFirst());
  return touching(slot, from) === 'clash' ? one(`clash-${down}`, say.clash(down)) : one(`pass-${down}`, say.pass(down));

  /** Getting one piece out of the other's way, when they come together straight after. */
  function hide(): [Idea, string, string] {
    if (corner === 'lift' && edge === 'tuck') return ['separate', 'lift-corner-past', say.liftPast('corner')];
    if (edge === 'lift' && corner === 'tuck') return ['separate', 'lift-edge-past', say.liftPast('edge')];
    if (corner === 'lift') return ['separate', ...lift('corner')];
    if (edge === 'lift') return ['separate', ...lift('edge')];
    const tucked: Piece = edge === 'tuck' ? 'edge' : 'corner';
    return ['separate', `tuck-${tucked}`, say.tuck(tucked)];
  }

  function lift(piece: Piece): [string, string] {
    if (elsewhere) return [`lift-${piece}-from`, say.liftFrom(piece, elsewhere)];
    const right = codeOf(piece, from) === codeOf(piece, homeSpot(slot));
    return right ? [`lift-${piece}-alone`, say.liftAlone(piece)] : [`lift-${piece}-turned`, say.liftTurned(piece)];
  }
}

/** A way as a few steps, in order. Turns that join up between two steps are left as they are. */
export function explain(slot: number, from: Spot, parts: readonly Part[], isTowardsYou: (insert: Part['insert']) => boolean): StepPlan[] {
  let at = from;
  return parts.flatMap((part, i) => {
    const { steps, to } = explainPart(slot, at, part, i === parts.length - 1, isTowardsYou(part.insert));
    at = to;
    return steps;
  });
}
