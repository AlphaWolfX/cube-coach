/**
 * Every page and state of the app, opened in Chrome with the pretend cube and made-up solves, and held against the rule
 * in CLAUDE.md: readable at a glance by someone holding a cube. Left out where there's no Chrome.
 *
 * `glance.page.ts` brings the app to each state, `glance.read.ts` reads what's written there, and `glance.budgets.ts`
 * says how much that may be. Run it by itself: it takes a couple of minutes.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALGORITHM_PX, BUDGETS, QUIET, SENTENCE_FROM, SENTENCE_PX, SENTENCE_WORDS, SENTENCES } from './glance.budgets';
import type { Looked } from './glance.page';
import type { Seen } from './glance.read';

const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
/** The walks through the app, as `glance.page.ts` has them. Each has a Chrome to itself. */
const WALKS = ['first', 'solve', 'train', 'learn', 'progress', 'review', 'slip'];
/** All of them are through well before this, on a machine that's doing nothing else. */
const LONGEST_MS = 250_000;
/** An iPhone's screen. */
const [WIDTH, HEIGHT] = [402, 874];
const TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css', wasm: 'application/wasm' };

const looked = new Map<string, Looked>();

async function look(chrome: string): Promise<void> {
  const page = fileURLToPath(new URL('glance.page.ts', import.meta.url));
  const built = await build({
    configFile: false, logLevel: 'error', base: './', define: { __MADE__: '0' },
    build: { write: false, target: 'esnext', minify: false, rolldownOptions: { input: page, output: { entryFileNames: 'page.js' } } },
  });
  const files = new Map((built as { output: ({ fileName: string } & ({ code: string } | { source: string | Uint8Array }))[] }).output
    .map((file) => [`/${file.fileName}`, 'code' in file ? file.code : file.source]));
  files.set('/', '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><body><script type="module" src="page.js"></script>');

  const homes: string[] = [];
  const left = new Set(WALKS);
  await new Promise<void>((done, fail) => {
    const children: ReturnType<typeof spawn>[] = [];
    // Chrome's helpers go with it: each Chrome is a group of its own, and the whole group is stopped.
    const stop = () => {
      clearTimeout(late);
      server.closeAllConnections();
      server.close();
      for (const { pid } of children) {
        try {
          if (pid) process.kill(-pid, 'SIGKILL');
        } catch {
          // It had gone already.
        }
      }
    };
    const late = setTimeout(() => { stop(); fail(new Error(`These took too long: ${[...left].join(', ')}`)); }, LONGEST_MS);
    const server = createServer((request, response) => {
      const path = request.url!.split('?')[0];
      const walk = /^\/looked\/(\w+)$/.exec(path);
      if (!walk) {
        const file = files.get(path);
        response.writeHead(file === undefined ? 404 : 200, { 'Content-Type': path === '/' ? 'text/html' : TYPES[path.split('.').pop()!] ?? 'application/octet-stream' });
        response.end(file);
        return;
      }
      const parts: Buffer[] = [];
      request.on('data', (part: Buffer) => parts.push(part)).on('end', () => {
        for (const one of JSON.parse(Buffer.concat(parts).toString()) as Looked[]) looked.set(one.name, one);
        response.end();
        left.delete(walk[1]);
        if (!left.size) { stop(); done(); }
      });
    }).listen(0, '127.0.0.1', () => {
      for (const walk of WALKS) {
        const home = mkdtempSync(join(tmpdir(), 'cube-glance-'));
        homes.push(home);
        children.push(spawn(chrome, ['--headless', `--user-data-dir=${home}`, `--window-size=${WIDTH},${HEIGHT}`, '--force-device-scale-factor=1', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
          '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
          `http://127.0.0.1:${(server.address() as AddressInfo).port}/?simulate&group=${walk}`], { stdio: 'ignore', detached: true })
          .on('exit', () => { if (left.has(walk)) { stop(); fail(new Error(`Chrome stopped early in “${walk}”`)); } }));
      }
    });
  });
  for (const home of homes) {
    try {
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      // Chrome's helpers can still be writing after it exits. A leftover temporary folder does no harm.
    }
  }
}

const isQuiet = ({ text }: Seen) => QUIET.some((quiet) => quiet.test(text));
const isSentence = (one: Seen) => one.kind === 'text' && one.words >= SENTENCE_FROM && !isQuiet(one);
/** A state the walk didn't get to says so in its own test, and isn't held against the budget of another page. */
const reached = () => [...looked.values()].filter(({ error }) => !error);
const written = (seen: Seen[]) => seen.map(({ kind, size, text }) => `\n    ${kind} ${size}px: ${text}`).join('');

// It reads pages by the clock, and a slow shared machine catches them between two states. Until it waits for each page
// to settle by itself, it's a check to run by hand after changing a page, not one that holds up publishing.
describe.skipIf(!CHROME || !!process.env.CI)('every page, at a glance', () => {
  beforeAll(() => look(CHROME!), 270_000);

  it('has a budget for every state, and a state for every budget', () => {
    expect([...looked.keys()].sort()).toEqual(Object.keys(BUDGETS).sort());
  });

  it('gets to every state', () => {
    expect([...looked.values()].filter(({ error }) => error).map(({ name, error }) => `${name}: ${error}`)).toEqual([]);
  });

  it('has no more to read than its budget', () => {
    const over = reached().flatMap(({ name, seen }) => {
      const budget = BUDGETS[name];
      const most = typeof budget === 'number' ? budget : budget?.things ?? 0;
      return seen.length > most ? [`${name}: ${seen.length} things to read, ${most} at most.${written(seen)}`] : [];
    });
    expect(over.join('\n')).toBe('');
  });

  it('says one thing, in eight words at most', () => {
    const over = reached().flatMap(({ name, seen }) => {
      const budget = BUDGETS[name];
      const most = typeof budget === 'number' ? SENTENCES : budget?.sentences ?? SENTENCES;
      const sentences = seen.filter(isSentence);
      return [
        ...(sentences.length > most ? [`${name}: ${sentences.length} sentences, ${most} at most.${written(sentences)}`] : []),
        ...sentences.filter(({ words }) => words > SENTENCE_WORDS).map(({ words, text }) => `${name}: ${words} words, ${SENTENCE_WORDS} at most: ${text}`),
      ];
    });
    expect(over.join('\n')).toBe('');
  });

  it('is large enough for arm’s length', () => {
    const small = reached().flatMap(({ name, seen }) => [
      ...seen.filter(({ kind, size }) => kind === 'algorithm' && size < ALGORITHM_PX).map(({ size, text }) => `${name}: an algorithm at ${size} px, ${ALGORITHM_PX} at least: ${text}`),
      ...seen.filter((one) => isSentence(one) && one.size < SENTENCE_PX).map(({ size, text }) => `${name}: a sentence at ${size} px, ${SENTENCE_PX} at least: ${text}`),
    ]);
    expect(small.join('\n')).toBe('');
  });
});
