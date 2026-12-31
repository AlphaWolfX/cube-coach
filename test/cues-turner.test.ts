import { Capacitor } from '@capacitor/core';
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AskCoach, answers } from '../src/app/answers';
import { bitesFor, spokenTurn, spokenTurns } from '../src/app/bites';
import { itemOf } from '../src/app/coaches';
import type { Helper } from '../src/app/settings';
import { Stuck } from '../src/app/stuck';
import { handLesson, turnsIn } from '../src/app/walks';
import type { Speaker } from '../src/cues/speaker';
import { type Hold, SOLVING_HOLD, algTurns, heldText } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurns, invertTurns, parseTurn, parseTurns } from '../src/cube/state';
import { caseOf } from '../src/lastlayer';
import type { CaseRecord, ItemId } from '../src/training';

const native = vi.hoisted(() => ({ say: vi.fn<Speaker['say']>(), stop: vi.fn<Speaker['stop']>() }));
vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>();
  return { ...real, registerPlugin: (name: string, ...rest: []) => (name === 'Speech' ? native : real.registerPlugin(name, ...rest)) };
});
const { Cues } = await import('../src/cues');

/** About fourteen letters a second. */
const LETTER_MS = 70;
/** Every line that began, or 'cut off'. */
let lines: { words: string; at: number; due: string }[] = [];
let isTalking = false;
/** What has to be turned next, in the words it's said with. */
let due = () => '';

/** Says it, and calls `ended` when it's over. */
function begin(words: string, ended: () => void): void {
  if (isTalking) lines.push({ words: 'cut off', at: performance.now(), due: '' });
  isTalking = true;
  lines.push({ words, at: performance.now(), due: due() });
  setTimeout(() => { isTalking = false; ended(); }, words.length * LETTER_MS);
}

const MOUTHS = {
  phone: () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'isPluginAvailable').mockImplementation((name) => name === 'Speech');
    native.say.mockImplementation(({ words }) => new Promise((resolve) => { begin(words, () => resolve({ said: true })); }));
    native.stop.mockImplementation(async () => { lines.push({ words: 'cut off', at: performance.now(), due: '' }); });
  },
  browser: () => {
    vi.stubGlobal('SpeechSynthesisUtterance', class { onend = () => {}; constructor(readonly text: string) {} });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Samantha', lang: 'en-US', voiceURI: 's', localService: true }],
      get speaking() { return isTalking; },
      pending: false,
      speak: (line: { text: string; onend: () => void }) => begin(line.text, () => line.onend()),
      cancel: () => { lines.push({ words: 'cut off', at: performance.now(), due: '' }); },
    });
  },
};

beforeEach(() => { vi.useFakeTimers(); [lines, isTalking, due] = [[], false, () => '']; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Someone who asks out loud for help from here on, and makes every turn of it. `think`: how long before each. */
async function turnAlong(state: string, before: string, think: () => Promise<unknown>) {
  const stuck = new Stuck({
    ask: (async (name: keyof typeof answers, ...args: never[]) => (answers[name] as (...args: never[]) => unknown)(...args)) as AskCoach,
    cues: new Cues(),
    link: { hold: signal<Hold | null>(SOLVING_HOLD), asked: signal(SOLVING_HOLD) },
    helper: signal<Helper>({ on: false, when: 'next' }),
    training: () => ({ records: signal<ReadonlyMap<ItemId, CaseRecord>>(new Map([[itemOf('pll', 'T'), { item: itemOf('pll', 'T'), standing: 'learning' } as CaseRecord]])), taught: signal({}) }),
  });
  due = () => (stuck.next.peek() ? spokenTurn(heldText(SOLVING_HOLD, stuck.next.peek()!.text)) : '');
  let now = state;
  const turn = (text: string) => { for (const one of parseTurns(text)) stuck.turn(one, now = applyTurn(now, one)); };
  stuck.ready(now);
  if (before) turn(before);
  stuck.help(true);
  await vi.advanceTimersByTimeAsync(300);
  const { name } = stuck;
  while (stuck.next.peek() && name.peek()) {
    await think();
    if (stuck.next.peek()) turn(formatTurns([parseTurn(stuck.next.peek()!.text)]));
  }
  const doneAt = performance.now();
  await vi.advanceTimersByTimeAsync(30_000);
  return { doneAt };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Listens to the end first. */
const slowly = async () => {
  while (isTalking) await pass(50);
  await pass(400);
};
/** The first turn that's read out in a line. Its turns come last, after the name and a few words about them. */
const firstIn = (words: string) => words.replace(/\.$/, '').split('. ').at(-1)!.replace(/^sexy move/i, 'R').split(',')[0];

describe.each(['phone', 'browser'] as const)('someone who turns along with the voice of the %s', (mouth) => {
  const last = "R U R'";
  const start = applyTurns(SOLVED, invertTurns(formatTurns(algTurns(caseOf('T').algs[0].text, SOLVING_HOLD))));
  const pattern = () => {
    const walk = handLesson(itemOf('pll', 'T'), { alg: 0, top: 0, front: SOLVING_HOLD.front, done: 0, from: start }, {});
    return bitesFor('pll', walk).map(({ from, to }) => `${spokenTurns(turnsIn(walk).slice(from, to).map(({ text }) => text))}.`);
  };

  it('hears every pattern in full if they wait for it', async () => {
    MOUTHS[mouth]();
    await turnAlong(applyTurns(start, invertTurns(last)), last, slowly);
    const [said, turns] = [lines.map(({ words }) => words.replace(/^T perm\. /, '')), pattern()];
    expect(said.map((words, i) => words.endsWith(turns[i] ?? 'nothing'))).toEqual(turns.map(() => true));
    // Before its turns, a few words on what a pattern is.
    expect(said.filter((words, i) => words !== turns[i]).length).toBeGreaterThan(1);
  });

  it.each([120, 250, 400, 700])('hears no line cut off and none that’s old, with a turn every %i ms', async (every) => {
    MOUTHS[mouth]();
    const { doneAt } = await turnAlong(applyTurns(start, invertTurns(last)), last, () => pass(every));
    const words = lines.map((line) => line.words);
    expect(words).not.toContain('cut off');
    expect(words.length).toBeGreaterThan(every > 200 ? 1 : 0);
    // Every line begins with the turn that's due by then.
    for (const line of lines) expect(firstIn(line.words), words.join(' ')).toBe(line.due);
    // Once it's done nothing follows.
    expect(lines.at(-1)!.at).toBeLessThanOrEqual(doneAt);
  });

  it('hears about the edge that’s next in a cross, however fast they are', async () => {
    MOUTHS[mouth]();
    const { doneAt } = await turnAlong(applyTurns(SOLVED, "R2 D F' L U2 B R' D2 F"), '', () => pass(700));
    expect(lines.map(({ words }) => words)).not.toContain('cut off');
    expect(lines.length).toBeGreaterThan(1);
    expect(new Set(lines.map(({ words }) => words)).size).toBe(lines.length);
    expect(lines.at(-1)!.at).toBeLessThanOrEqual(doneAt);
  });
});
