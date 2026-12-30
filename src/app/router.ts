import { computed, signal } from '@preact/signals';
import type { ComponentType } from 'preact';
import { QUICK, SMOOTH, Spring } from '../ui';

export interface PageProps { params: Record<string, string> }

export interface Route {
  /** Parts starting with a colon are passed on, for example `progress/:solve`. */
  path: string;
  /** Said aloud when it opens. */
  name: string;
  page: ComponentType<PageProps>;
  /** One of the tabs. Any other page slides in over the page it was opened from. */
  tab?: boolean;
  /** Where back leads when the page was opened directly, for example from a link. */
  under?: string;
}

/** An open page. The same page opened twice has two. */
export interface Entry { id: string; path: string; route: Route; params: Record<string, string> }

export interface Match { route: Route; params: Record<string, string> }

export function match(routes: readonly Route[], path: string): Match | null {
  const parts = path.split('/').filter(Boolean);
  for (const route of routes) {
    const names = route.path.split('/');
    if (names.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const same = names.every((name, i) => {
      if (!name.startsWith(':')) return name === parts[i];
      try { params[name.slice(1)] = decodeURIComponent(parts[i]); } catch { return false; }
      return true;
    });
    if (same) return { route, params };
  }
  return null;
}

/** One page taking the place of another. `forward` slides in, `back` slides out, `swap` fades. */
export interface Move {
  kind: 'forward' | 'back' | 'swap';
  from: Entry;
  to: Entry;
  /** For a swap: the pages going away, and how visible each was when it began. There's more than one if the last swap wasn't over yet. */
  leaving?: ReadonlyMap<Entry, number>;
}

type Browser = Pick<Window, 'history' | 'location' | 'addEventListener'>;
interface Saved { stack: string[] }

/**
 * Pages are a pile: a tab at the bottom, and whatever was opened from it on top.
 * The whole pile is kept in the browser's history, so its back button and a reload both work.
 */
export class Router {
  readonly stack = signal<readonly Entry[]>([]);
  readonly move = signal<Move | null>(null);
  readonly current = computed(() => this.stack.value[this.stack.value.length - 1]);
  /** While true there are no tabs and no way back, so nothing distracts from a solve. */
  readonly immersive = signal(false);
  /** 1 when the top page is fully there, 0 when it's fully away. */
  readonly progress = new Spring(1, (value) => this.painted(value), 0.001);
  /** Called for every step of a move. */
  painted: (progress: number) => void = () => {};
  /** How far each tab was scrolled. */
  readonly scrolled = new Map<string, number>();

  private last = 0;
  /** Waiting for the browser to go back to the entry a tab will replace. */
  private returning = false;

  constructor(private readonly routes: readonly Route[], private readonly home: string, private readonly browser: Browser = window) {
    const saved = (browser.history.state as Saved | null)?.stack;
    const path = this.fromHash();
    const { route } = this.match(path);
    const stack = saved?.length ? saved : route.tab ? [path] : [route.under ?? home, path];
    this.stack.value = stack.map((one) => this.entry(one));
    if (!saved) {
      this.write(stack.slice(0, 1), 'replaceState');
      if (stack.length > 1) this.write(stack, 'pushState');
    }
    browser.addEventListener('popstate', (event) => this.travelled(event));
  }

  /** Opens a page over this one, or switches to a tab. */
  go(path: string): void {
    const entry = this.entry(path);
    if (entry.route.tab) return this.tab(path);
    this.stack.value = [...this.stack.peek(), entry];
    this.write(this.paths, 'pushState');
    this.forward();
  }

  /** Switches to a tab, closing anything open. */
  tab(path: string): void {
    const before = this.current.peek();
    if (path === before.path) return;
    const extra = this.stack.peek().length - 1;
    this.stack.value = [this.entry(path)];
    if (extra) {
      this.returning = true;
      this.browser.history.go(-extra);
    } else this.write([path], 'replaceState');
    this.swap(before);
  }

  /** Puts another page in place of this one, for example the next case of a drill. */
  replace(path: string): void {
    const before = this.current.peek();
    this.stack.value = [...this.stack.peek().slice(0, -1), this.entry(path)];
    this.write(this.paths, 'replaceState');
    this.swap(before);
  }

  back(speed?: number): void {
    if (this.stack.peek().length < 2) return;
    this.close(1, speed);
    this.browser.history.back();
  }

  /** The finger is pulling the page away: `progress` is how much of it is left. */
  drag(progress: number): void {
    const [from, to] = [this.current.peek(), this.stack.peek()[this.stack.peek().length - 2]];
    if (!to) return;
    if (this.move.peek()?.kind !== 'back') this.move.value = { kind: 'back', from, to };
    this.progress.set(Math.min(1, Math.max(0, progress)));
  }

  /** The finger let go before halfway: the page returns. */
  release(speed: number): void {
    this.progress.to(1, { velocity: speed, rested: () => { this.move.value = null; } });
  }

  private get paths(): string[] { return this.stack.peek().map(({ path }) => path); }

  private forward(): void {
    const stack = this.stack.peek();
    this.begin({ kind: 'forward', from: stack[stack.length - 2], to: stack[stack.length - 1] });
  }

  private close(count: number, speed?: number): void {
    const from = this.current.peek();
    this.stack.value = this.stack.peek().slice(0, -count);
    this.move.value = { kind: 'back', from, to: this.current.peek() };
    this.progress.to(0, { velocity: speed, feel: SMOOTH, rested: () => { this.move.value = null; this.progress.set(1); } });
  }

  private swap(from: Entry): void {
    const before = this.move.peek();
    const p = this.progress.value;
    const leaving = new Map([[from, before?.kind === 'swap' ? p : 1]]);
    for (const [entry, seen] of before?.leaving ?? []) leaving.set(entry, seen * (1 - p));
    this.begin({ kind: 'swap', from, to: this.current.peek(), leaving });
  }

  private begin(move: Move): void {
    // The pages are still set up to draw the last move, and would draw its first moment again.
    this.painted = () => {};
    this.move.value = move;
    this.progress.set(0);
    this.progress.to(1, { feel: move.kind === 'swap' ? QUICK : SMOOTH, rested: () => { this.move.value = null; } });
  }

  /** The browser went back or forward, or the address was changed by hand. */
  private travelled(event: PopStateEvent): void {
    if (this.returning) {
      this.returning = false;
      return this.write(this.paths, 'replaceState');
    }
    // A stray swipe mustn't end a solve. The browser has already moved, so this page becomes its newest again.
    if (this.immersive.peek()) return this.write(this.paths, 'pushState');
    const now = this.paths;
    let target = (event.state as Saved | null)?.stack;
    if (!target) {
      const path = this.fromHash();
      target = this.match(path).route.tab ? [path] : [...now, path];
      this.write(target, 'replaceState');
    }
    if (target.join('\n') === now.join('\n')) return;
    // The browser's own swipe already showed the page leaving.
    const seen = (event as { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
    const same = target.every((one, i) => one === now[i]);
    if (same && target.length < now.length && !seen) return this.close(now.length - target.length);
    const before = this.current.peek();
    const deeper = target.length === now.length + 1 && now.every((one, i) => one === target[i]);
    this.stack.value = target.map((one, i) => (one === now[i] ? this.stack.peek()[i] : this.entry(one)));
    if (seen) { this.move.value = null; this.progress.set(1); } else if (deeper) this.forward(); else this.swap(before);
  }

  private match(path: string): Match { return match(this.routes, path) ?? match(this.routes, this.home)!; }

  private entry(path: string): Entry {
    const found = this.match(path);
    return { id: `page-${++this.last}`, path: match(this.routes, path) ? path : this.home, ...found };
  }

  private fromHash(): string {
    const path = this.browser.location.hash.replace(/^#\/?/, '');
    return match(this.routes, path) ? path : this.home;
  }

  private write(stack: string[], how: 'pushState' | 'replaceState'): void {
    this.browser.history[how]({ stack } satisfies Saved, '', `#/${stack[stack.length - 1]}`);
  }
}
