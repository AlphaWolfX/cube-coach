import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Route, Router, match } from '../src/app/router';

const page = () => null;
const ROUTES: Route[] = [
  { path: 'solve', name: 'Solve', page, tab: true },
  { path: 'progress', name: 'Progress', page, tab: true },
  { path: 'review/:solve', name: 'Review', page, under: 'progress' },
  { path: 'settings', name: 'Settings', page, under: 'solve' },
];

/** Just enough of a browser's history. */
class FakeBrowser {
  entries: { state: unknown; url: string }[] = [];
  at = 0;
  private listeners: ((event: PopStateEvent) => void)[] = [];

  constructor(hash = '') { this.entries = [{ state: null, url: hash }]; }
  get location() { return { hash: this.entries[this.at].url } as Location; }
  get history() {
    return {
      state: this.entries[this.at].state,
      pushState: (state: unknown, _: string, url: string) => { this.entries = [...this.entries.slice(0, ++this.at), { state, url }]; },
      replaceState: (state: unknown, _: string, url: string) => { this.entries[this.at] = { state, url }; },
      back: () => this.travel(-1),
      go: (by: number) => this.travel(by),
    } as unknown as History;
  }
  addEventListener = ((_: string, listener: (event: PopStateEvent) => void) => { this.listeners.push(listener); }) as Window['addEventListener'];

  travel(by: number): void {
    this.at += by;
    this.listeners.forEach((listener) => listener({ state: this.entries[this.at].state } as PopStateEvent));
  }
  type(hash: string): void {
    this.entries = [...this.entries.slice(0, ++this.at), { state: null, url: hash }];
    this.travel(0);
  }
}

const paths = (router: Router) => router.stack.value.map(({ path }) => path);

beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: true })); });

describe('finding a page', () => {
  it('reads what’s in the path', () => {
    expect(match(ROUTES, 'review/a%20b')).toEqual({ route: ROUTES[2], params: { solve: 'a b' } });
    expect(match(ROUTES, 'review')).toBeNull();
    expect(match(ROUTES, 'review/%')).toBeNull();
  });
});

describe('moving between pages', () => {
  it('opens pages over each other and goes back', () => {
    const browser = new FakeBrowser();
    const router = new Router(ROUTES, 'solve', browser);
    router.go('review/1');
    router.go('settings');
    expect(paths(router)).toEqual(['solve', 'review/1', 'settings']);
    const under = router.stack.value[1];
    router.back();
    expect(paths(router)).toEqual(['solve', 'review/1']);
    // The page underneath was there all along.
    expect(router.current.value).toBe(under);
    browser.travel(-1);
    expect(paths(router)).toEqual(['solve']);
    expect(router.move.value).toBeNull();
    browser.travel(1);
    expect(paths(router)).toEqual(['solve', 'review/1']);
  });

  it('doesn’t pile up tabs', () => {
    const browser = new FakeBrowser();
    const router = new Router(ROUTES, 'solve', browser);
    router.tab('progress');
    router.tab('solve');
    router.go('progress');
    expect(paths(router)).toEqual(['progress']);
    expect(browser.entries.length).toBe(1);
  });

  it('closes what’s open when a tab is chosen from it', () => {
    const browser = new FakeBrowser();
    const router = new Router(ROUTES, 'solve', browser);
    router.go('settings');
    router.tab('progress');
    expect(paths(router)).toEqual(['progress']);
    expect(browser.at).toBe(0);
    expect(browser.location.hash).toBe('#/progress');
  });

  it('opens a link with a way back', () => {
    const browser = new FakeBrowser('#/review/7');
    const router = new Router(ROUTES, 'solve', browser);
    expect(paths(router)).toEqual(['progress', 'review/7']);
    router.back();
    expect(paths(router)).toEqual(['progress']);
  });

  it('is where it was after a reload', () => {
    const browser = new FakeBrowser();
    new Router(ROUTES, 'solve', browser).go('review/7');
    expect(paths(new Router(ROUTES, 'solve', browser))).toEqual(['solve', 'review/7']);
  });

  it('follows an address typed by hand, and ignores ones that don’t exist', () => {
    const browser = new FakeBrowser('#history');
    const router = new Router(ROUTES, 'solve', browser);
    expect(paths(router)).toEqual(['solve']);
    browser.type('#/review/3');
    expect(paths(router)).toEqual(['solve', 'review/3']);
    router.back();
    expect(paths(router)).toEqual(['solve']);
  });

  it('stays where it is during a solve, whatever the browser does', () => {
    const browser = new FakeBrowser();
    const router = new Router(ROUTES, 'solve', browser);
    router.go('settings');
    router.back();
    router.immersive.value = true;
    browser.travel(1);
    expect(paths(router)).toEqual(['solve']);
    expect(browser.location.hash).toBe('#/solve');
    expect(router.move.value).toBeNull();
    router.immersive.value = false;
    router.go('review/1');
    expect(paths(router)).toEqual(['solve', 'review/1']);
  });

  it('lets pages that were still fading go on from there when another tab is chosen', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const router = new Router(ROUTES, 'solve', new FakeBrowser());
    const [solve] = router.stack.value;
    router.tab('progress');
    const [progress] = router.stack.value;
    router.progress.value = 0.4;
    router.tab('solve');
    const { leaving, to } = router.move.value!;
    expect(to).not.toBe(solve);
    expect([...leaving!]).toEqual([[progress, 0.4], [solve, 0.6]]);
  });

  it('puts another page in place of the current one', () => {
    const router = new Router(ROUTES, 'solve', new FakeBrowser());
    router.go('review/1');
    router.replace('review/2');
    expect(paths(router)).toEqual(['solve', 'review/2']);
    router.back();
    expect(paths(router)).toEqual(['solve']);
  });
});
