/**
 * A few turns that the hand makes as one, and that cubers know by a name. This is the only list of them: the small
 * names above brackets, the names in sentences and what's read aloud all come from here.
 */
export interface Trigger {
  /** As held, yellow on top and green in front. */
  turns: string;
  /** In a sentence: "sexy move". */
  name: string;
  /** Above its bracket, in small writing: short enough to fit over four turns. */
  short: string;
  /** Known so well that reading aloud says the name instead of the turns. */
  said?: true;
}

/** Mirrored, backwards and wide ones are only here where that's what they're called. */
export const TRIGGERS: readonly Trigger[] = [
  { turns: "R U R' U'", name: 'sexy move', short: 'sexy', said: true },
  { turns: "U R U' R'", name: 'sexy move backwards', short: 'sexy back' },
  { turns: "L' U' L U", name: 'left sexy move', short: 'left sexy' },
  { turns: "r U R' U'", name: 'wide sexy move', short: 'wide sexy' },
  { turns: "R' F R F'", name: 'sledgehammer', short: 'sledge' },
  { turns: "F R' F' R", name: 'sledgehammer backwards', short: 'sledge back' },
  { turns: "r' F R F'", name: 'wide sledgehammer', short: 'wide sledge' },
  { turns: "R U R' U R U2 R'", name: 'Sune', short: 'Sune' },
  { turns: "R U2 R' U' R U' R'", name: 'Antisune', short: 'Antisune' },
  { turns: "R' U' R U' R' U2 R", name: 'back Sune', short: 'back Sune' },
  { turns: "r U R' U R U2 r'", name: 'wide Sune', short: 'wide Sune' },
  { turns: "r U2 R' U' R U' r'", name: 'wide Antisune', short: 'wide Antisune' },
  { turns: "r' U' R U' R' U2 r", name: 'wide back Sune', short: 'wide back Sune' },
];

const BY_TURNS = new Map(TRIGGERS.map((trigger) => [trigger.turns, trigger]));
const written = (turns: string | readonly string[]) => (typeof turns === 'string' ? turns : turns.join(' ')).replaceAll('′', "'");

/** The trigger that these turns are: all of them and nothing else. One that's only begun, or ends another way, isn't it. */
export const triggerOf = (turns: string | readonly string[]): Trigger | undefined => BY_TURNS.get(written(turns));

/** Lining up the top or turning the whole cube isn't part of an algorithm, and may stand in a bracket before its trigger. */
const LEAD = /^(?:U|[xyz])(?:2|')? /;
/** The trigger that a bracket is called by: the one it is, also with the top or the whole cube turned first. */
export function namedBy(turns: string | readonly string[]): Trigger | undefined {
  const text = written(turns);
  return BY_TURNS.get(text) ?? (LEAD.test(text) ? BY_TURNS.get(text.replace(LEAD, '')) : undefined);
}

/** The small name above each bracket, where it has one. */
export const namesOf = (groups: readonly (readonly string[])[]): (string | undefined)[] => groups.map((turns) => namedBy(turns)?.short);

/** As a sentence begins: "Sexy move". */
export const titled = ({ name }: Trigger): string => name[0].toUpperCase() + name.slice(1);
