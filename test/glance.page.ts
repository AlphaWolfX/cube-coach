/**
 * The page that glance.test.ts opens in Chrome: the whole app with its pretend cube, brought to every page and state
 * one after another, and what's written on each sent back. `?group=` chooses which states, each group from nothing.
 * With `&held` it waits to be asked for each (`glance.next()`), so that whoever asks can take its picture.
 */
import { type Seen, inFront, read } from './glance.read';

export interface Looked { name: string; seen: Seen[]; error?: string }

interface Pretend {
  connect(): Promise<void>;
  fill(count: number, gyro?: boolean): Promise<void>;
  whole(seconds: number, how?: string): Promise<void>;
  scramble(gap?: number, leave?: number): Promise<void>;
  solve(seconds: number, until?: number): Promise<void>;
  solveClumsily(seconds: number, until?: number): Promise<void>;
  getStuck(at: string, oll?: string, pll?: string): Promise<void>;
  wrongTurn(opposite?: boolean): void;
  next(): Promise<boolean | null>;
  follow(gap?: number, patience?: number): Promise<void>;
  step(detour?: boolean, gap?: number): Promise<void>;
  recall(seeing?: number, gap?: number): Promise<void>;
  turn(text: string): void;
  nextPart(): Promise<void>;
  dropOut(ms?: number): Promise<void>;
  trouble: string;
  press(name: string, action: () => unknown): Promise<void>;
}

const params = new URLSearchParams(location.search);
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function until<T>(test: () => T | Promise<T>, what: string, ms = 20_000): Promise<NonNullable<T>> {
  for (const end = performance.now() + ms; ;) {
    const found = await test();
    if (found) return found;
    if (performance.now() > end) throw new Error(`waited in vain for ${what}`);
    await sleep(40);
  }
}
const pretend = () => (window as unknown as { simulate: Pretend }).simulate;

const isShown = (element: Element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden' && !element.closest('[inert]');
const nameOf = (element: Element) => (element.getAttribute('aria-label') ?? element.textContent ?? '').trim();
/** Something to tap by what it's called, in the sheet that's open or else on the page. */
const tappable = (name: string | RegExp, within: Element = inFront()) => [...within.querySelectorAll('button, a, [role=radio], [role=switch]')]
  .filter(isShown).find((one) => (typeof name === 'string' ? nameOf(one) === name : name.test(nameOf(one)))) as HTMLElement | undefined;
const has = (name: string | RegExp) => !!tappable(name);
async function tap(name: string | RegExp, settle = 500): Promise<void> {
  (await until(() => tappable(name), `“${name}” to tap`)).click();
  await sleep(settle);
}
async function go(path: string, settle = 900): Promise<void> {
  location.hash = `#/${path}`;
  await sleep(settle);
}
/** A sheet slides away before the next thing is looked at. */
async function close(): Promise<void> {
  const grabber = [...document.querySelectorAll('.sheet-grabber')].filter(isShown).at(-1) as HTMLElement | undefined;
  grabber?.click();
  await sleep(500);
}
type Step = [name: string, bring: () => Promise<unknown>];
/** No state takes longer than this to get to. */
const MOST_MS = 90_000;

/** Nothing slides or fades any more. What breathes or pulses for good doesn't count. */
async function settled(most = 4_000): Promise<void> {
  const moving = () => document.getAnimations().some((one) => one.playState === 'running' && Number.isFinite(one.effect?.getComputedTiming().endTime as number));
  for (let calm = 0, end = performance.now() + most; calm < 3 && performance.now() < end; await sleep(70)) calm = moving() ? 0 : calm + 1;
}
const textOf = (selector: string) => inFront().querySelector(selector)?.textContent?.trim() ?? '';
/** The turns that bring the cube to where a go begins, and none of the go itself. */
async function setUp(): Promise<void> {
  await sleep(500);
  for (let i = 0; i < 60 && textOf('.turn-strip'); i++) {
    if (!(await pretend().next())) break;
    await sleep(140);
  }
  await sleep(700);
}
/** A go from memory: the turns it takes, the whole cube turned where it has to be, until there's nothing left to turn. */
async function doIt(seeing = 500, gap = 130): Promise<void> {
  await sleep(seeing);
  for (let i = 0; i < 40 && (await pretend().next()); i++) await sleep(gap);
}
/** One turn after another, until the page is like this. */
async function turnUntil(like: () => boolean, most = 90): Promise<void> {
  for (let i = 0; i < most && !like(); i++) {
    await pretend().next();
    await sleep(160);
  }
  await sleep(600);
}

/** With a cube, and the history of someone who has done a few dozen solves. */
const filled = async () => {
  await pretend().connect();
  await pretend().fill(30, true);
  await sleep(2_500);
};

const first: Step[] = [
  ['connect', () => go('solve')],
  ['connect: no cube found', async () => { pretend().trouble = 'missing'; await tap('Connect cube'); await until(() => has('Connect cube'), 'the search to end'); }],
  ['connect: which cube', async () => { pretend().trouble = 'address'; await tap('Connect cube', 1_500); }],
  ['progress: nothing yet', async () => { await close(); await go('progress'); }],
  ['train: nothing yet', () => go('train')],
  ['settings', async () => { await go('solve'); await tap(/Settings$/); }],
  ['settings: cube', () => tap(/^Cube/)],
  ['settings: voices', async () => { await close(); if (has(/^Sounds like/)) await tap(/^Sounds like/); }],
  ['solve: scramble, first time', async () => { await close(); await go('solve'); await pretend().connect(); await sleep(1_500); }],
];

const solve: Step[] = [
  ['solve: scramble', async () => { await filled(); await go('solve'); await sleep(800); }],
  ['solve: scramble, all of it', async () => { (await until(() => inFront().querySelector<HTMLElement>('.turn-strip'), 'the scramble')).click(); await sleep(500); }],
  ['solve: scrambling', async () => { await close(); await pretend().scramble(30, 9); await sleep(400); }],
  ['solve: wrong turn', async () => { pretend().wrongTurn(); await sleep(600); }],
  ['solve: inspecting', async () => { await pretend().next(); await pretend().scramble(30); await sleep(700); }],
  ['solve: hint', () => tap('Hint', 1_200)],
  ['solve: help', () => tap('Help', 1_200)],
  ['solve: solving', async () => { if (has('Hide')) await tap('Hide'); void pretend().solveClumsily(9); await sleep(3_500); }],
  ['solve: result', async () => { await until(() => has('Review'), 'the result', 40_000); await sleep(1_500); }],
  ['solve: result, more', () => tap(/Change or delete/)],
  ['coach: choices', async () => { await close(); await tap(/^Coach/); }],
  ['coach: the cross planned', async () => { await tap('Every step'); await tap('Coach'); await close(); await pretend().scramble(30); await sleep(1_500); }],
  ['coach: in the cross', async () => { await pretend().next(); await sleep(900); }],
  ['coach: in a pair', () => turnUntil(() => /corner|pair|slot|They/.test(textOf('.solve-hint')))],
  // Only a case of the last layer has a name above what's said about it.
  ['coach: at OLL', () => turnUntil(() => !!textOf('.solve-stuck') && !/^Undo/.test(textOf('.solve-stuck')) && !!textOf('.solve-alg'))],
];

const train: Step[] = [
  ['train', async () => { await filled(); await go('train'); await sleep(600); }],
  ['train: goal', () => tap(/^Goal/)],
  ['cross: set up', async () => { await close(); await go('train/cross', 1_500); }],
  ['cross: ready', setUp],
  ['cross: hint', () => tap('Hint', 1_200)],
  ['cross: help', () => tap('Help', 1_200)],
  ['cross: after', async () => { await pretend().step(true, 150); await sleep(1_800); }],
  ['pairs: look ahead', async () => { await go('train'); await go('train/f2l', 1_500); await tap('Look ahead'); }],
  ['pairs: look ahead, ready', setUp],
  ['pairs: look ahead, after', async () => { for (let i = 0; i < 4; i++) await pretend().step(false, 110); await sleep(1_500); }],
  ['pairs: one pair', () => tap('One pair', 900)],
  ['pairs: one pair, ready', setUp],
  ['pairs: one pair, after', async () => {
    // Two turns that lead nowhere first, so there's a better way to look back at.
    for (const turn of ['U', "U'", 'U', "U'"]) { pretend().turn(turn); await sleep(150); }
    await doIt();
    await sleep(1_800);
  }],
  ['OLL: every case', async () => { await go('train'); await go('train/oll', 1_500); }],
  ['PLL: the path', async () => { await go('train'); await go('train/pll', 1_500); }],
  ['PLL practice: set up', async () => { await go('train'); await go('train/practise/pll', 1_500); }],
  ['PLL practice: ready', setUp],
  ['PLL practice: after', async () => { await doIt(); await sleep(1_500); }],
  ['PLL practice: the next one', async () => { await setUp(); await doIt(200, 90); await sleep(1_300); }],
];

const learn: Step[] = [
  ['case', async () => { await filled(); await go('train'); await go(`train/case/${encodeURIComponent('pll:T')}`, 1_800); }],
  ['case: more', async () => { await tap(/^More about/); }],
  ['case practice: set up', async () => { await close(); await tap('Practice', 1_200); }],
  ['case practice: turning', async () => { await setUp(); await pretend().next(); await sleep(300); await pretend().next(); await sleep(600); }],
  ['case practice: after', async () => { await doIt(); await sleep(1_500); }],
  ['session: begins', async () => { await go('train'); await tap(/^(Practice|Continue)$/, 1_500); }],
  ['session: ready', setUp],
  ['session: after', async () => { await doIt(); await sleep(1_500); }],
  ['session: the next part', async () => { await pretend().nextPart(); await sleep(1_500); }],
  ['session: the solves at the end', async () => { for (let i = 0; i < 8 && !has(/solves?$/); i++) { await pretend().nextPart(); await sleep(900); } }],
];

const progress: Step[] = [
  ['progress', async () => { await filled(); await go('progress', 4_000); }],
  ['progress: averages', async () => { await tap(/More averages/); }],
  ['progress: cross', async () => { await close(); await tap(/^Cross/); }],
  ['progress: F2L', async () => { await close(); await tap(/^F2L/); }],
  ['progress: OLL', async () => { await close(); await tap(/^OLL/); }],
  ['progress: PLL', async () => { await close(); await tap(/^PLL/); }],
  ['progress: the solves', async () => { await close(); inFront().querySelector('.page-body')!.scrollTo(0, 10_000); await sleep(500); }],
  ['algorithms', async () => { await go('progress/algorithms', 1_500); }],
  ['algorithms: OLL', async () => { await tap('OLL'); }],
];

const review: Step[] = [
  ['review: the whole solve', async () => {
    await pretend().connect();
    await pretend().fill(12, true);
    await go('solve');
    void pretend().whole(9, 'clumsily');
    await until(() => has('Review'), 'the solve to end', 60_000);
    await tap('Review', 2_500);
    const pressed = inFront().querySelector('.step-names [aria-pressed=true]') as HTMLElement | null;
    pressed?.click();
    await sleep(700);
  }],
  ['review: a step with nothing to say', () => stepLike((line) => !line)],
  ['review: a step with a better way', () => stepLike((line, best) => !!line && best)],
  ['review: an algorithm to learn', () => stepLike((_, best, button) => best && button === 'Learn it', true)],
  ['review: looking and turning', async () => { (await until(() => inFront().querySelector<HTMLElement>('.review-time'), 'the time')).click(); await sleep(500); }],
  ['review: more', () => tap(/^More about/)],
  ['better: set up', async () => { await close(); (await until(() => inFront().querySelector<HTMLElement>('.page-action button'), 'the button')).click(); await sleep(1_500); }],
  ['better: ready', async () => { await turnUntil(() => has('Better way') || has('Try it myself'), 40); }],
  ['better: led', async () => { await tap('Better way', 1_500); }],
];

/** A solve in which a wrong turn in PLL takes everything apart. */
const slip: Step[] = [
  ['review: opens on what went wrong', async () => {
    await pretend().connect();
    await pretend().fill(12, true);
    await go('solve');
    void pretend().whole(10, 'with a slip');
    await until(() => has('Review'), 'the solve to end', 80_000);
    await tap('Review', 2_500);
  }],
  ['review: a mistake', async () => { await stepLike((line) => /here, not|came (out|apart)|Wrong/.test(line)); }],
];

/** Goes through the steps of a review until one is like this. */
async function stepLike(like: (line: string, best: boolean, button: string) => boolean, backwards = false): Promise<void> {
  const names = [...inFront().querySelectorAll('.step-names button')] as HTMLElement[];
  for (const one of backwards ? names.reverse() : names) {
    if (one.getAttribute('aria-pressed') !== 'true') one.click();
    await sleep(700);
    if (like(textOf('.review-line'), !!inFront().querySelector('.review-way'), textOf('.page-action button'))) return;
  }
  // This solve has none like it: the step it's on is read instead.
}

export const GROUPS: Record<string, Step[]> = { first, solve, train, learn, progress, review, slip };

const steps = GROUPS[params.get('group') ?? 'first'] ?? [];
let at = 0;
async function next(): Promise<Looked | null> {
  if (at >= steps.length) return null;
  const [name, bring] = steps[at++];
  let error: string | undefined;
  try {
    // A pretend cube that never gets where it's going is stopped, and the page is read as it is.
    let isThere = false;
    const late = sleep(MOST_MS).then(async () => {
      if (isThere) return;
      await pretend().press('enough', () => {});
      throw new Error('took too long');
    });
    await Promise.race([bring(), late]);
    isThere = true;
    await settled();
    await sleep(250);
  } catch (problem) {
    error = String(problem);
  }
  return { name, seen: read(), error };
}

// The same pretend solves every time, so the same things come into view.
let seed = Number(params.get('seed') ?? 2);
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
// Nothing is left from another run.
await new Promise<void>((done) => {
  const asked = indexedDB.deleteDatabase('cube-coach-simulated');
  asked.onsuccess = asked.onerror = asked.onblocked = () => done();
});
localStorage.clear();
history.replaceState(null, '', `?${params.toString()}#/solve`);
document.body.innerHTML = '<div id="app"></div>';
await import('../src/main');
await until(() => pretend(), 'the app');
await sleep(600);

if (params.has('held')) Object.assign(window, { glance: { names: steps.map(([name]) => name), next } });
else {
  const all: Looked[] = [];
  for (let one = await next(); one; one = await next()) all.push(one);
  await fetch(`looked/${params.get('group')}`, { method: 'POST', body: JSON.stringify(all) });
}
