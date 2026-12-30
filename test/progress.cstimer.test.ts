import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { HOLDS, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurn, invertTurns } from '../src/cube/state';
import { Averages, ImportError, afterSolve, distribution, practiceDays, readCsTimer, timeChart, whatChanged } from '../src/progress';
import { isWholeCube } from '../src/progress/cstimer/check';
import { countTurns } from '../src/solve/solve';
import { Store } from '../src/storage/store';

type Raw = [[number, number, ...number[]], string, string, number, [string, string]?];

const START = 1_735_550_000;
const SCRAMBLE = "D2 B' R2 U2 F' L2 F2 R2 D2 B' U2 R' D' L B2 U L' F D' R2";
/** Random turns, as in csTimer's "random move" scrambles. */
function scrambleOf(seed: number): string {
  const turns: string[] = [];
  while (turns.length < 20) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const face = 'URFDLB'[(seed >>> 8) % 6];
    if (!turns.at(-1)?.startsWith(face)) turns.push(face + ['', '2', "'"][(seed >>> 16) % 3]);
  }
  return turns.join(' ');
}
const raw = (n: number, change: Partial<{ penalty: number; time: number; scramble: string; comment: string; started: number }> = {}): Raw =>
  [[change.penalty ?? 0, change.time ?? 45_000 + n * 137], change.scramble ?? scrambleOf(n + 1), change.comment ?? '', change.started ?? START + n * 70];

const file = (sessions: Record<number, { solves: Raw[]; name?: string | number; type?: string }>) => JSON.stringify({
  ...Object.fromEntries(Object.entries(sessions).map(([n, { solves }]) => [`session${n}`, solves])),
  properties: {
    sessionN: Object.keys(sessions).length,
    sessionData: JSON.stringify(Object.fromEntries(Object.entries(sessions).map(([n, { name = Number(n), type }]) =>
      [n, { name, opt: type ? { scrType: type } : {}, rank: Number(n) }]))),
  },
});

/** The same solves as csTimer's CSV shows them: local times, and +2 already added. */
function csv(solves: Raw[]): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const clock = (ms: number) => {
    const [minutes, seconds] = [Math.floor(ms / 60_000), Math.floor(ms / 10) % 6_000];
    const shown = `${Math.floor(seconds / 100)}.${two(seconds % 100)}`;
    return minutes ? `${minutes}:${shown.padStart(5, '0')}` : shown;
  };
  const cell = (text: string) => (/[;\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  return ['No.;Time;Comment;Scramble;Date;P.1', ...solves.map(([[penalty, time], scramble, comment, started], i) => {
    const d = new Date(started * 1_000);
    const date = started ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` : 'N/A';
    const shown = penalty === -1 ? `DNF(${clock(time)})` : clock(time + penalty) + (penalty ? '+' : '');
    return [String(i + 1), shown, cell(comment), scramble, date, clock(time)].join(';');
  })].join('\r\n');
}

const solvesIn = (text: string, here?: Parameters<typeof readCsTimer>[1]) =>
  readCsTimer(text, here).sessions.flatMap(({ entries }) => entries.map(({ solve }) => solve));

describe('a csTimer export', () => {
  it('becomes solves with the same time, penalty, scramble and date', () => {
    const [plus, dnf, slow] = solvesIn(file({ 1: { solves: [
      raw(0, { penalty: 2_000, time: 45_678, scramble: SCRAMBLE, started: 1_735_550_000 }), raw(1, { penalty: -1 }), raw(2, { penalty: 4_000, time: 50_000 }),
    ] } }));
    expect(plus).toEqual({
      id: expect.stringMatching(/^cstimer-1735550000-4567-\w+$/), at: '2024-12-30T09:13:20.000Z', time: 45_678, penalty: '+2', scramble: SCRAMBLE,
      turns: 0, thinking: 0, complete: false, updatedAt: 1_735_550_000_000, deletedAt: null,
    });
    expect(dnf).toMatchObject({ penalty: 'DNF', time: 45_137 });
    expect(slow).toMatchObject({ penalty: '+2', time: 52_000 });
  });

  it('gives the same solves as text and as CSV, whatever is in the comments', () => {
    const solves = [
      raw(0, { penalty: 2_000 }), raw(1, { penalty: -1, comment: 'pop; "again"' }), raw(2, { time: 62_340, comment: 'two\nlines; here' }),
      raw(3, { comment: '"quoted"' }), raw(4, { comment: 'said "hi' }), raw(5, { comment: '"open' }), raw(6),
    ];
    const [text, table] = [readCsTimer(file({ 1: { solves } })), readCsTimer(`\uFEFF${csv(solves)}\r\n`)];
    const short = ({ sessions }: typeof text) => sessions[0].entries.map(({ solve }) => ({ ...solve, time: Math.floor(solve.time / 10) }));
    expect(short(table)).toEqual(short(text));
    expect(table.sessions[0].comments).toEqual(text.sessions[0].comments);
    expect(text.sessions[0].comments.map(({ note }) => (note.data as { text: string }).text)).toEqual(solves.map(([, , comment]) => comment).filter(Boolean));
  });

  it('reads every way csTimer can write a time', () => {
    const lines = ['45.67', '45.678', '105.67', '1:45.67', '1:02:05.67', '3:45.678+', 'DNF(1:45.67)', '9.05', 'N/A']
      .map((time, i) => `${i + 1};${time};;${scrambleOf(i + 1)};2024-12-30 09:${10 + i}:00;${time}`);
    expect(solvesIn(['No.;Time;Comment;Scramble;Date;P.1', ...lines].join('\r\n')).map(({ time, penalty }) => [time, penalty])).toEqual([
      [45_670, ''], [45_678, ''], [105_670, ''], [105_670, ''], [3_725_670, ''], [223_678, '+2'], [105_670, 'DNF'], [9_050, ''],
    ]);
  });

  it('adds nothing the second time, and never brings back a deleted solve', async () => {
    const solves = Array.from({ length: 30 }, (_, i) => raw(i, { comment: i % 9 ? '' : 'nice' }));
    const store = new Store('import', ['cloud']);
    const save = async (text: string) => {
      const { sessions } = readCsTimer(text, await store.all());
      return store.merge(sessions.flatMap(({ entries, comments }) => [...entries, ...comments]));
    };
    expect(await save(file({ 1: { solves } }))).toBe(34);
    const [newest] = await store.all();
    await store.change(newest.id, { deletedAt: Date.now() });
    // Moved to another session, with one new solve in between and one deleted.
    expect(await save(file({ 4: { solves: [...solves.slice(3, 10), raw(99), ...solves.slice(10)] } }))).toBe(1);
    expect(await save(csv(solves))).toBe(0);
    // Even without looking at what's here first, storing the same solves changes nothing.
    const again = readCsTimer(file({ 1: { solves } })).sessions.flatMap(({ entries }) => entries);
    expect(await store.merge(again)).toBe(0);
    expect((await store.all()).find(({ id }) => id === newest.id)!.deletedAt).not.toBeNull();
    expect(await store.all()).toHaveLength(31);
  });

  it('recognises solves in a CSV that was made in another time zone', () => {
    const solves = Array.from({ length: 5 }, (_, i) => raw(i));
    const here = solvesIn(file({ 1: { solves } }));
    vi.stubEnv('TZ', 'Asia/Kathmandu');
    const elsewhere = csv(solves);
    vi.unstubAllEnvs();
    expect(elsewhere).not.toBe(csv(solves));
    expect(readCsTimer(elsewhere, here)).toEqual({ sessions: [], known: 5, skipped: 0 });
    expect(readCsTimer(elsewhere).sessions[0].entries).toHaveLength(5);
  });

  it('keeps solves without a date in order, just before the next one with a date', () => {
    const solves = [raw(0, { started: 0 }), raw(1, { started: 0 }), raw(2), raw(3, { started: 0 }), raw(1, { started: 0 })];
    const imported = solvesIn(file({ 1: { solves } }));
    expect(imported.map(({ time }) => time)).toEqual([...imported].sort((a, b) => (a.at < b.at ? -1 : 1)).map(({ time }) => time));
    expect(imported[1].at).toBe(new Date((START + 2 * 70 - 1) * 1_000).toISOString());
    expect(new Set(imported.map(({ id }) => id)).size).toBe(5);
    expect(readCsTimer(file({ 1: { solves } }), imported)).toMatchObject({ sessions: [], known: 5 });
  });

  it('reads older files, where parts are text inside the text', () => {
    const old = JSON.stringify({ session1: JSON.stringify([raw(0)]), session2: '[]', properties: JSON.stringify({ sessionData: JSON.stringify({ 1: { name: 'Main', scr: '333' } }) }) });
    expect(readCsTimer(old).sessions).toMatchObject([{ name: 'Main', ordinary: true, entries: [{}] }]);
    expect(solvesIn(JSON.stringify({ session1: [raw(0)] }))).toHaveLength(1);
  });

  it('says so when it’s another file, or a damaged one', () => {
    for (const text of ['', 'hello', '{}', '[1]', 'a;b\r\n1;2', '{"session1": [']) expect(() => readCsTimer(text)).toThrow(ImportError);
    expect(readCsTimer(JSON.stringify({ session1: [null, 5, [[0]], raw(0), [[0, 'x'], '', '', 1], raw(1, { time: 0 })] }))).toMatchObject({ skipped: 5, sessions: [{ entries: [{}] }] });
  });
});

describe('only whole 3x3 solves', () => {
  /** With yellow up. */
  const drills = {
    'a T permutation': "R U R' U' R' F R2 U' R' U' R U R' F'",
    Sune: "R U R' U R U2 R'",
    'a pair to insert': "R U R' U' R U R' U L' U' L",
    'three corners': "R' F R' B2 R F' R' B2 R2",
    'every edge flipped, corners done': "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2",
  };
  /** Changes nothing, but makes a drill look as long as a scramble. */
  const IDLE = 'U2 D2 F2 B2 F2 B2 U2 D2 L2 R2 L2 R2';

  it('counts real scrambles, and not practice of one step, whichever side is up', () => {
    expect(applyTurns(SOLVED, IDLE)).toBe(SOLVED);
    for (let i = 0; i < 2_000; i++) expect(isWholeCube(scrambleOf(i).split(' '))).toBe(true);
    for (const drill of Object.values(drills)) {
      for (const hold of HOLDS) {
        const turns = algTurns(`${drill} ${IDLE}`, hold).map(formatTurn);
        expect(isWholeCube(turns)).toBe(false);
        // Followed by a scramble, it's a whole solve again.
        expect(isWholeCube([...turns, ...SCRAMBLE.split(' ')])).toBe(true);
      }
    }
  });

  it('leaves other puzzles out, and asks about sessions that may be something else', () => {
    const many = Array.from({ length: 4 }, (_, i) => raw(i));
    const { sessions, skipped } = readCsTimer(file({
      1: { solves: many },
      2: { solves: [raw(10, { scramble: "R U2 F' R2 U R' U F2 R'" }), raw(11, { scramble: "U R2 F U' R2 F U2 F' R" })], type: '222so' },
      3: { solves: [raw(20, { scramble: "Rw2 F U' Fw2 D L2 Uw R' B2 U2 L D' Rw F2 U" })], type: '444wca' },
      4: { solves: [raw(30), raw(31)], type: '333oh' },
      5: { solves: [raw(40)], name: '3x3 one-handed' },
      6: { solves: [raw(50, { scramble: '' })], type: 'clkwca' },
      7: { solves: [raw(60, { scramble: '' }), raw(61)], name: 'Main', type: 'input' },
      8: { solves: [raw(70)], name: 'All solves' },
    }));
    expect(sessions.map(({ name, ordinary, entries }) => [name, ordinary, entries.length]))
      .toEqual([['1', true, 4], ['4', false, 2], ['3x3 one-handed', false, 1], ['Main', true, 2], ['All solves', true, 1]]);
    expect(skipped).toBe(4);
  });
});

describe('solves with a smart cube', () => {
  const solution = invertTurns(SCRAMBLE).split(' ');
  const timed = solution.map((turn, i) => `${turn}@${i * 1_000}`).join(' ');
  const total = (solution.length - 1) * 1_000;
  const smart = (turns: string, time = total): string => JSON.stringify({ session1: [[[0, time], SCRAMBLE, '', START, [turns, '333']]] });

  it('come with a recording that can be replayed', () => {
    const [{ entries: [{ solve, recording }] }] = readCsTimer(smart(timed)).sessions;
    expect(solve).toMatchObject({ complete: true, turns: countTurns(solution.join(' ')), time: total });
    expect(applyTurns(recording!.start, recording!.turns)).toBe(SOLVED);
    expect(recording!.turns).not.toContain('2');
    expect(recording!.times).toHaveLength(recording!.turns.split(' ').length);
    expect([recording!.times[0], recording!.times.at(-1)]).toEqual([0, total]);
  });

  it('are understood when turns were named with yellow up', () => {
    const swap: Record<string, string> = { U: 'D', D: 'U', L: 'R', R: 'L' };
    const held = timed.replace(/[UDLR]/g, (face) => swap[face]);
    const [{ entries: [{ recording }] }] = readCsTimer(smart(held)).sessions;
    expect(recording).toEqual(readCsTimer(smart(timed)).sessions[0].entries[0].recording);
  });

  it('are kept without a recording if the turns don’t solve the scramble', () => {
    for (const text of [smart(timed.replace('R2@0', 'R@0')), smart(timed, total + 5_000), smart('x@1'), smart(timed.split(' ').reverse().join(' '))]) {
      expect(readCsTimer(text).sessions[0].entries).toMatchObject([{ recording: null, solve: { complete: false, turns: 0 } }]);
    }
  });
});

it('imported solves work everywhere without a recording', () => {
  const solves = Array.from({ length: 5_000 }, (_, i) => raw(i, { penalty: [0, 2_000, -1][i % 40] ?? 0, started: START + i * 9_000 }));
  const started = performance.now();
  const averages = new Averages(solvesIn(file({ 1: { solves } })));
  expect(performance.now() - started).toBeLessThan(1_500);
  const now = new Date(averages.solves.at(-1)!.at);
  expect(averages.at(1000)).toBeGreaterThan(0);
  expect(averages.best(1)!.value).toBe(45_000);
  expect(timeChart(averages)!.points).toHaveLength(200);
  expect(distribution(averages)!.bins.length).toBeGreaterThan(1);
  expect(whatChanged(averages, [], now)!.text).toMatch(/slower than a month ago/);
  expect(afterSolve(averages)!.text).toMatch(/slower than usual|About usual/);
  expect(practiceDays(averages.solves.map(({ at }) => at), now).flat().some(({ count }) => count > 0)).toBe(true);
});
