import { type Face, SOLVED, type Turn, invertTurn } from '../cube/state';
import { turnsOf } from './algs';
import { CASES, type Case, type CaseId, OLL } from './cases';
import { readyState } from './effects';
import { matchAlg, recognise } from './recognise';
import { FRONTS, run, yellows } from './top';

export interface Relation {
  id: CaseId;
  /**
   * mirror: the same case seen in a mirror.
   * backwards: doing an algorithm for this case backwards solves that one.
   * contains: this case's first algorithm has all of that one's in it.
   * top: the top looks the same, so only the sides tell them apart.
   */
  how: 'mirror' | 'backwards' | 'contains' | 'top';
}

const backwards = (turns: readonly Turn[]) => [...turns].reverse().map(invertTurn);
const otherWay = (turns: readonly Turn[]) => turns.map(invertTurn);
const OTHER_HAND: Partial<Record<Face, Face>> = { R: 'L', L: 'R' };
const otherHand = (turns: readonly Turn[]) => otherWay(turns).map((turn) => ({ ...turn, face: OTHER_HAND[turn.face] ?? turn.face }));

function caseAfter(turns: readonly Turn[]): CaseId | null {
  const reading = recognise(run(SOLVED, turns));
  return 'case' in reading ? reading.case.id : null;
}

const written = (c: Case) => ` ${c.algs[0].chunks.map((chunk) => chunk.text).join(' ')} `;

/** The top nine stickers, the same whichever way the cube is held. */
const topShape = (c: Case) => FRONTS.map((hold) => yellows(readyState(c), hold).slice(0, 9)).sort()[0];

function relate(c: Case): Relation[] {
  const list: Relation[] = [];
  const add = (how: Relation['how'], id?: CaseId | null) => { if (id && id !== c.id) list.push({ id, how }); };
  const turns = turnsOf(c.algs[0]);
  add('mirror', caseAfter(backwards(otherHand(turns))));
  // For OLL it depends on the algorithm, so it only counts if the result is one worth using.
  add('backwards', c.step === 'pll' ? caseAfter(turns) : c.algs.map((alg) => matchAlg(backwards(turnsOf(alg)))?.case.id).find((id) => id && id !== c.id));
  for (const other of CASES) if (written(c).includes(written(other))) add('contains', other.id);
  if (c.step === 'oll') for (const other of OLL) if (topShape(other) === topShape(c)) add('top', other.id);
  return list;
}

const relations = new Map<CaseId, Relation[]>();

/** Cases worth learning, or telling apart, together with this one. */
export function related(c: Case): Relation[] {
  if (!relations.has(c.id)) relations.set(c.id, relate(c));
  return relations.get(c.id)!;
}

/** Cases that are easy to mix up while both are new: a mirror image, or the same loop of pieces the other way round. */
export const twins = (c: Case): CaseId[] =>
  related(c).filter(({ how }) => how === 'mirror' || (how === 'backwards' && c.step === 'pll')).map(({ id }) => id);

let followers: Map<CaseId, Set<CaseId>> | undefined;

/** Cases whose first algorithm is this case's done backwards, with every turn the other way, or with the other hand. */
export function followedBy(id: CaseId): ReadonlySet<CaseId> {
  followers ??= new Map(CASES.map((c) => {
    const first = turnsOf(c.algs[0]);
    const found = [backwards, otherWay, otherHand].flatMap((change) => {
      const match = matchAlg(change(first));
      return match && match.alg === match.case.algs[0] ? [match.case.id] : [];
    });
    return [c.id, new Set([...found, ...related(c).filter(({ how }) => how === 'backwards' && c.step === 'pll').map((other) => other.id)])];
  }));
  return followers.get(id)!;
}
