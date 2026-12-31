import { type ReadonlySignal, batch, computed, effect, signal, untracked } from '@preact/signals';
import { DOT_MOVE, LINE_MOVE, L_MOVE, TWO_LOOK_OLL, caseOf, lacksMiddle } from '../lastlayer';
import type { Reviewed } from '../progress';
import type { Solve } from '../solve/solve';
import {
  type Attempt, type CaseRecord, type Easier, type Focus, type CatalogueItem, type Coach, type ItemId, LOOK_AHEAD, NEW_GOES, type NextTask, type Notes, type Part, type PathStep, PracticeLog, type SessionPart,
  type Skill, type SolveReport, type Spot, type StepReport, type Task, type WeekChoice, type WeekFocus, chooseWeek, dayOf, firstTempo, focusOn, focusRun, forOneRun, fromSolves, heldBack, isKnown, isLastLayer, kindOf, pathOf, planSession, recordsOf,
  sessionLine, skillOf, skillsOf, tasksFor, toTheBeat, waiting, weakSpots, weekFocus, weekOf, weekWords,
} from '../training';
import type { Highlight } from '../view3d';
import { type AheadStart, aheadCoach } from './ahead';
import { type Aim, aimOf } from './aim';
import { caseIn, type Preferred, itemOf } from './coaches';
import { Coached } from './coached';
import type { CubeLink } from './link';
import type { Practice, PracticeOptions } from './practice';
import type { Progress } from './progress';
import type { Settings } from './settings';
import { FIRST_PACE } from './steps';
import { choicesFor, easierThan, waysOf } from './walks';

export interface TrainingOptions extends Pick<PracticeOptions, 'ask' | 'path' | 'cues' | 'asAsked'> {
  /** Everything there is to learn, if that's known already. Otherwise it's asked for, which takes a moment. */
  catalogue?: readonly CatalogueItem[];
  settings: Settings;
  progress: Progress;
  link: Pick<CubeLink, 'hold' | 'asked'>;
  /** The store, for the goes. */
  notes: Notes;
  /** Called after anything was stored, so it can be backed up. */
  saved?: () => void;
}

export interface PracticeWish {
  /** Which goes: `reviews`, `newCase`, `crosses` and `toTheBeat` in src/training, or any function like them. */
  next: NextTask;
  /** What it's for. Left out, they just felt like it. */
  part?: Part;
  spot?: Spot;
  /** Set things up or judge them another way than usual. */
  coach?: Partial<Coach>;
  /** There's a better way than theirs, so before every go they choose: to try it alone, or to be led through it. */
  offers?: boolean;
  /** What to keep in colour before anything is set up. */
  lit?: Highlight | null;
  /** Teach these algorithms this time, whatever is chosen: the one of a `Choice`, to try it. */
  preferred?: Preferred;
}

/** Practice on what costs the most. `aims` are in the order they come. */
export interface Run { aims: readonly Aim[]; coached: Coached }

/** Working out what to practise takes a moment, so it waits until nothing has changed for this long. */
const QUIET_MS = 1_000;
/** Nobody comes back to a session after this long. */
const LEFT_MS = 3_600_000;
/** One note each: every preferred algorithm, and the cases they say they know. */
const PREFERRED = 'algorithms';
const KNOWN = 'known-cases';
/** One note a week: what that week was about. */
const WEEK = 'week-focus';
/** Solves that say how fast the pairs go, for the pace to begin with. */
const RECENT = 12;

/** Everything about practice that outlives one page. */
export class Training {
  /** Cases they say they know. Each is checked once before it's believed, and not at all once a solve showed it done some other way. Set it with `know`. */
  get says(): ReadonlySignal<readonly ItemId[]> { return this.said; }
  /** Every case they know: done once in a solve, or in practice, or what they say until a go shows otherwise. */
  get knows(): ReadonlySignal<readonly ItemId[]> { return this.sure; }
  /** The algorithm they chose for a case, once they did. Set it with `prefer`. From then on nothing else is suggested. */
  get preferred(): ReadonlySignal<Preferred> { return this.chosen; }
  /** The algorithm that's taught, where that isn't the first one listed: the one they chose, or the one they know it by. */
  get taught(): ReadonlySignal<Preferred> { return this.shown; }
  /** How well each thing in `catalogue` is known. */
  get skills(): ReadonlySignal<ReadonlyMap<ItemId, Skill>> { return this.known; }
  /** How they do with every last-layer case, as their solves show it. */
  get records(): ReadonlySignal<ReadonlyMap<ItemId, CaseRecord>> { return this.recorded; }
  /** The perms in the order to learn them: what's known, the one to learn now, and those that wait for it to stick. */
  get path(): ReadonlySignal<readonly PathStep[]> { return this.way; }
  /** What was begun last on the cube. */
  get current(): Practice | null { return this.latest.value; }
  /** The parts of a session, if it began now. The first says best what today is about. */
  get plan(): ReadonlySignal<readonly SessionPart[]> { return this.planned; }
  /** Whether the plan knows every solve. */
  get isPlanned(): boolean { return this.upToDate.value; }
  /** What a session is for, in one line: the weak points it works on, and the new thing after them. For these parts, or else for today's plan. Nothing about a step that's `shown` anyway. */
  lineFor(parts: readonly SessionPart[] = this.planned.value, shown?: 'cross' | 'oll' | 'pll'): string { return sessionLine(parts, this.catalogue, shown); }
  /** The one thing this week is about, with its numbers as they are now. Null with too few solves to tell, or with nothing over the target. */
  get week(): ReadonlySignal<WeekFocus | null> { return this.weekly; }
  /** Whether that's been worked out from all the solves. Until then nothing can be said about the week, not even that there's nothing. */
  get isWeekKnown(): boolean { return this.weekLooked.value; }
  /** Whether a part of a session is what the week is about. Never once that's within the goal: then practice is the usual. */
  isOfWeek(part: SessionPart | null | undefined): boolean {
    const week = this.weekly.value;
    if (!week || week.isMet || !part) return false;
    return part.spot === week.spot || (part.part === 'new' && (week.item ? part.items[0] === week.item : kindOf(part.items[0]) === week.spot));
  }
  /** The week's focus in words: its line, and how it's going against last week. */
  get weekText(): ReturnType<typeof weekWords> | null {
    const focus = this.weekly.value;
    if (!focus) return null;
    const name = this.catalogue.find(({ id }) => id === focus.item)?.name ?? '';
    return weekWords(focus, this.goal, kindOf(focus.item ?? 'f2l:') === 'pll' ? `${name} perm` : /^\d/.test(name) ? `OLL ${name}` : name);
  }

  private readonly said = signal<readonly ItemId[]>([]);
  private readonly chosen = signal<Preferred>({});
  private readonly known = signal<ReadonlyMap<ItemId, Skill>>(new Map());
  private readonly sure = computed<readonly ItemId[]>(() => {
    const [said, skills] = [new Set(this.said.value), this.known.value];
    const knows = skills.size ? this.catalogue.map(({ id }) => id).filter((id) => isKnown(skills.get(id)!, said)) : this.said.value;
    // The same list as long as it says the same, for whoever compares it.
    const before = this.lastSure;
    return this.lastSure = knows.length === before.length && knows.every((id, i) => id === before[i]) ? before : knows;
  });
  private lastSure: readonly ItemId[] = [];
  private readonly recorded = computed<ReadonlyMap<ItemId, CaseRecord>>(() => {
    const skills = this.known.value;
    return skills.size ? recordsOf(this.catalogue, this.attempts, skills, new Set(this.said.value), Date.now()) : new Map();
  });
  private readonly way = computed<readonly PathStep[]>(() => {
    const [skills, said, chosen] = [this.known.value, new Set(this.said.value), this.chosen.value];
    if (!skills.size) return [];
    // A perm they know may have an easier algorithm than theirs. That one is worth learning like a new perm.
    const knows = (id: ItemId) => kindOf(id) === 'pll' && isKnown(skills.get(id)!, said);
    const goes = new Map<ItemId, Attempt[]>(this.catalogue.flatMap(({ id }) => (knows(id) ? [[id, []]] : [])));
    for (const go of this.attempts) goes.get(go.item)?.push(go);
    const easier = new Map<ItemId, Easier>();
    for (const [id, some] of goes) {
      const one = easierThan(id, chosen[id], some);
      if (one) easier.set(id, one);
    }
    return pathOf('pll', { catalogue: this.catalogue, skills, said, easier });
  });
  /** The algorithms they use for the cases they know. */
  private readonly theirs = signal<Preferred>({});
  private readonly shown = computed<Preferred>(() => ({ ...this.theirs.value, ...this.chosen.value }));
  private readonly planned = signal<readonly SessionPart[]>([]);
  private readonly weekly = signal<WeekFocus | null>(null);
  private readonly weekLooked = signal(false);
  /** What was chosen last, so that a week keeps what it began with. */
  private keptWeek: WeekChoice | null = null;
  /** The skills it was planned by, and the solves those are from. */
  private readonly plannedBy = signal<unknown>(null);
  private readonly basis = signal<unknown>(null);
  private readonly upToDate = computed(() => {
    const { ready, reviewed } = this.options.progress;
    return ready.value && this.basis.value === reviewed.value && this.plannedBy.value === this.known.value;
  });
  private readonly today = signal(dayOf(Date.now()));
  private readonly reloads = signal(0);
  private readonly latest = signal<Practice | null>(null);
  private readonly isBusy = computed(() => !['no-cube', 'finished'].includes(this.latest.value?.phase.value ?? 'no-cube'));
  private readonly running = signal<Session | null>(null);
  /** What's waiting for a quiet moment. */
  private due: (() => void) | null = null;
  private reports: SolveReport[] = [];
  private fromSolves: Attempt[] = [];
  /** What each solve says. Only the new ones are worked out, or there'd be thousands to do again after every solve. */
  private readonly told = new WeakMap<Solve, { steps: Reviewed['steps']; report: SolveReport; goes: Attempt[] }>();

  /** Reads every go so far. The latest solves say what to work on, so it waits for those. */
  static async open(options: TrainingOptions): Promise<Training> {
    const [catalogue, log] = await Promise.all([options.catalogue ?? options.ask('catalogue'), PracticeLog.open(options.notes)]);
    const training = new Training(options, catalogue, log);
    await training.readNotes();
    await comesTrue(options.progress.ready);
    training.begin();
    return training;
  }

  private constructor(private readonly options: TrainingOptions, readonly catalogue: readonly CatalogueItem[], private log: PracticeLog) {}

  /** From now on it's worked out again after every change. */
  private begin(): void {
    const { options } = this;
    const after = (ms: number, work: () => void) => {
      const timer = setTimeout(work, ms);
      return () => clearTimeout(timer);
    };
    effect(() => {
      const reviewed = options.progress.reviewed.value;
      const said = new Set(this.said.value);
      this.reloads.value; this.goal; options.progress.settled.value;
      if (!options.progress.ready.value) return;
      const work = this.due = () => {
        this.due = null;
        const told = reviewed.map((one) => this.tellOf(one));
        this.reports = told.map(({ report }) => report);
        this.fromSolves = told.flatMap(({ goes }) => goes);
        const { attempts } = this;
        const skills = skillsOf(this.catalogue, attempts, this.goal, Date.now(), said);
        const goes = new Map<ItemId, Attempt[]>();
        for (const go of attempts) {
          if (!isLastLayer(go.item) || !isKnown(skills.get(go.item)!, said)) continue;
          if (goes.has(go.item)) goes.get(go.item)!.push(go);
          else goes.set(go.item, [go]);
        }
        this.theirs.value = Object.fromEntries([...goes].flatMap(([item, some]) => {
          const { theirs } = waysOf(item, some);
          return theirs && !lacksMiddle(caseOf(caseIn(item)), theirs) ? [[item, theirs]] : [];
        }));
        this.known.value = skills;
        this.basis.value = reviewed;
        this.lookAtWeek();
      };
      // No page can do without it the first time.
      if (!this.known.peek().size) return untracked(work);
      return after(QUIET_MS, () => { if (this.due === work) work(); });
    });
    effect(() => {
      options.settings.minutes.value; this.said.value; this.today.value;
      if (!this.known.value.size || this.isBusy.value) return;
      const known = this.known.value;
      return after(known === this.plannedBy.peek() ? QUIET_MS : 0, () => batch(() => { this.planned.value = this.partsAfter(0, []); this.plannedBy.value = known; }));
    });
  }

  /** Call it when the app comes back: another day needs another plan. */
  wake(): void {
    this.today.value = dayOf(Date.now());
    if (this.known.peek().size) this.lookAtWeek();
  }

  /** Goes may have come from a backup. */
  async reload(): Promise<void> {
    this.log = await PracticeLog.open(this.options.notes);
    await this.readNotes();
    this.reloads.value++;
  }

  /** From now on, teach this algorithm for a case. */
  async prefer(item: ItemId, algorithm: string): Promise<void> {
    this.chosen.value = { ...this.chosen.peek(), [item]: algorithm };
    await this.options.notes.saveNote(PREFERRED, this.chosen.peek(), PREFERRED);
    this.options.saved?.();
  }

  /** They say they know a case, or that they don't. */
  async know(item: ItemId, isKnown: boolean): Promise<void> {
    this.said.value = [...this.said.peek().filter((id) => id !== item), ...(isKnown ? [item] : [])];
    this.lookAt(item);
    await this.options.notes.saveNote(KNOWN, this.said.peek(), KNOWN);
    this.options.saved?.();
  }

  private async readNotes(): Promise<void> {
    const { notes } = this.options;
    const [chosen, said, weeks] = await Promise.all([notes.notes<Preferred>(PREFERRED), notes.notes<readonly ItemId[]>(KNOWN), notes.notes<WeekChoice>(WEEK)]);
    this.keptWeek = weeks.map(({ data }) => data).reduce<WeekChoice | null>((last, one) => (!last || one.week > last.week ? one : last), null);
    this.chosen.value = chosen.at(-1)?.data ?? {};
    this.said.value = said.at(-1)?.data ?? TWO_LOOK_OLL.map((id) => itemOf('oll', id));
  }

  /** Every go so far, those in solves included, oldest first. */
  get attempts(): Attempt[] {
    return [...this.log.attempts, ...this.fromSolves].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  /** The solve time they want, in milliseconds. */
  get goal(): number { return this.options.progress.goal.time.value; }

  /** Practice on the cube: hand it to `useCube`. */
  practise({ part = 'free', spot, preferred, ...wish }: PracticeWish): Coached {
    const { ask, path, cues, asAsked, link } = this.options;
    const save = this.saver(part, spot);
    const coached = new Coached({ ...wish, ask, path, cues, asAsked, link, save, preferred: { ...this.shown.peek(), ...preferred }, earlier: (item) => this.goesAt(item) });
    this.latest.value = coached.practice;
    return coached;
  }

  /**
   * The few cases of a step that cost the most against the target, one after the other, each with why and an easier way
   * where there is one. Null if nothing's over the target, or nothing is known yet.
   */
  run(step: 'f2l' | 'oll' | 'pll'): Run | null {
    this.due?.();
    // Pairs that take long to find aren't practised one at a time: that's what looking ahead is for.
    const aims = this.aimsOf(forOneRun(this.focus(step).filter(({ trouble }) => step !== 'f2l' || trouble !== 'seeing')));
    return aims.length ? { aims, coached: this.practise({ next: focusRun(aims, Math.random, this.knows.peek()), preferred: easierOf(aims) }) } : null;
  }

  /** What there is to say about each. */
  aimsOf(focuses: readonly Focus[]): Aim[] {
    return focuses.map((focus) => aimOf(focus, this.catalogue.find(({ id }) => id === focus.item)!, this.preferred.peek()[focus.item], this.goesAt(focus.item)));
  }

  /** Finding the pairs takes them longer than it may. */
  get isFindingSlow(): boolean {
    this.due?.();
    return weakSpots(this.reports, this.goal).some(({ spot, over }) => spot === 'finding' && over > 0);
  }

  /** Whether there's a solve to go by. */
  get hasSolves(): boolean { return this.reports.length > 0; }

  /** What a step costs against the target, case by case, the worst first. */
  focus(step: 'f2l' | 'oll' | 'pll'): Focus[] {
    return focusOn(step, {
      catalogue: this.catalogue, attempts: this.attempts, reports: this.reports, skills: this.skills.peek(), records: this.records.peek(), knows: new Set(this.said.peek()), goalMs: this.goal, held: this.waits(),
    });
  }

  /** The cases nothing begins: the perms that wait on the path, and every OLL beyond two looks until solves are fast enough for those. */
  private waits(): Set<ItemId> {
    return waiting({ catalogue: this.catalogue, reports: this.reports, path: this.way.peek() });
  }

  /** One case until it's gone right three times in a row. With `alg`, by another algorithm than the one that's taught. */
  learn(item: ItemId, alg?: string): Coached {
    return this.practise({ next: this.tasksFor({ part: 'new', items: [item], goes: NEW_GOES, seconds: 0, why: '' }), ...(alg && { preferred: { [item]: alg } }) });
  }

  /**
   * The perm that's next on the path, the way it's due: an easier algorithm is the one that's taught from here on, a
   * check is one go from memory, and anything else is learned until it's gone right three times in a row.
   */
  learnOn(step: PathStep): Coached {
    const { item, phase, easier, due } = step;
    this.take(step);
    if (phase === 'easier' && easier) return this.learn(item, easier.alg);
    if (phase === 'check' && due !== undefined && due <= dayOf(Date.now())) return this.practise({ next: this.tasksFor({ part: 'review', items: [item], goes: 2, seconds: 0, why: '' }) });
    return this.learn(item);
  }

  /** An easier algorithm on the path is the one that's shown and taught from here on. */
  take({ item, phase, easier }: PathStep): void {
    if (phase === 'easier' && easier && this.chosen.peek()[item] !== easier.alg) void this.prefer(item, easier.alg);
  }

  /** They'd rather keep their own algorithm for a case than change to an easier one. It isn't offered again. */
  keep(item: ItemId): void {
    const { theirs } = choicesFor(item, undefined, this.goesAt(item));
    if (theirs) void this.prefer(item, theirs);
  }

  /**
   * Pair after pair with the eyes on the next one, for an `Ahead`: all four at a pace that suits them, as often as they like.
   * With `start`, from there and only up to that pair, without a pace.
   */
  ahead({ start, ...wish }: Partial<PracticeWish> & { start?: AheadStart } = {}): Coached {
    const next: NextTask = start ? () => ({ item: LOOK_AHEAD, mode: 'test', start: start.state }) : toTheBeat(LOOK_AHEAD, Infinity, this.tempo(), this.attempts);
    return this.practise({ next, ...wish, coach: aheadCoach(this.options.ask, start) });
  }

  /** Today's session: the one that's under way, also after a visit to another page, or else a new one. */
  session(): Session {
    this.due?.();
    if (!this.running.peek() || this.running.peek()!.isOver) this.running.value = new Session(this);
    return this.running.peek()!;
  }

  /** Whether something was done in today's session and there's more to come. */
  get isUnderWay(): boolean { return !!this.running.value?.isBegun && !this.running.value.isOver; }

  /** What comes next in a session that's under way. It leads with what the week is about, until that's within the target. */
  partsAfter(spent: number, done: readonly SessionPart['part'][]): SessionPart[] {
    const { log } = this;
    const week = this.weekly.peek();
    return planSession({
      minutes: this.options.settings.minutes.peek(), now: Date.now(), catalogue: this.catalogue, attempts: this.attempts, reports: this.reports, goalMs: this.goal,
      knows: new Set(this.said.peek()), spots: log.spots, secondsPerGo: (what) => log.secondsPerGo(what), spent, done, path: this.way.peek(),
      ...(week && !week.isMet && { week: { spot: week.spot, ...(week.item && { item: week.item }) } }),
    });
  }

  /**
   * Works out what this week is about. Once chosen it's kept as a note, and nothing else is chosen until Monday,
   * whatever the solves say by then. Only that is stored: which week, and what.
   */
  private lookAtWeek(): void {
    const now = Date.now();
    const kept = this.keptWeek?.week === weekOf(now) ? this.keptWeek : null;
    // A week isn't decided on half of the solves: older ones may still be on their way, after a backup came back.
    if (!kept && !this.options.progress.settled.peek()) { batch(() => { this.weekly.value = null; this.weekLooked.value = false; }); return; }
    // The cases only matter while one may be chosen, or is.
    const cases = !kept || kept.item ? (['oll', 'pll'] as const).flatMap((step) => this.focus(step)) : [];
    const choice = chooseWeek(this.reports, this.goal, now, kept, cases);
    if (choice && choice !== kept) {
      this.keptWeek = choice;
      this.options.notes.saveNote(WEEK, choice, `${WEEK}-${choice.week}`).then(this.options.saved, console.error);
    }
    batch(() => { this.weekly.value = choice && weekFocus(choice, this.reports, this.goal, cases); this.weekLooked.value = true; });
  }

  /** The goes for one part of a session. */
  tasksFor(part: SessionPart): NextTask {
    return tasksFor(part, { now: Date.now(), skills: this.skills.peek(), knows: new Set(this.knows.peek()), attempts: this.attempts, bpm: this.tempo() });
  }

  /** When something was practised, for the calendar. */
  get practised(): string[] { return this.log.attempts.map(({ at }) => at); }

  /** Every go at one thing, oldest first. */
  goesAt(item: ItemId): Attempt[] { return this.attempts.filter((go) => go.item === item); }

  private saver(part: Part, spot?: Spot): (attempt: Attempt) => void {
    const save = this.log.begin(part, spot);
    return (attempt) => {
      save(attempt).then(this.options.saved, console.error);
      this.lookAt(attempt.item);
    };
  }

  private tellOf(one: Reviewed) {
    let told = this.told.get(one.solve);
    if (told?.steps !== one.steps) {
      const report = reportOf(one);
      this.told.set(one.solve, told = { steps: one.steps, report, goes: fromSolves([report]) });
    }
    return told;
  }

  /** Works out again at once how well one thing is known. */
  private lookAt(item: ItemId): void {
    const info = this.catalogue.find(({ id }) => id === item);
    // Until all of them have been worked out, that's still to come.
    if (info && this.known.peek().size) this.known.value = new Map(this.known.peek()).set(item, skillOf(info, this.goesAt(item), this.goal, this.said.peek().includes(item)));
  }

  /** Beats a minute that suit how fast the pairs go in solves. Where the pace starts. */
  tempo(): number {
    const pairs = this.reports.slice(-RECENT).flatMap(({ steps }) => steps.filter(({ step }) => step === 'pair'));
    const [turns, ms] = [sum(pairs.map((pair) => pair.turns)), sum(pairs.map(({ seeing, turning }) => seeing + turning))];
    return ms ? firstTempo(turns, ms) : firstTempo(USUAL_PAIR_TURNS, sum(FIRST_PACE.slice(1, 5)) / 4);
  }
}

/** The easier algorithms among them, to practise those. */
const easierOf = (aims: readonly Aim[]): Preferred => Object.fromEntries(aims.flatMap(({ item, choice }) => (choice ? [[item, choice.alg]] : [])));

const comesTrue = (condition: ReadonlySignal<boolean>) => new Promise<void>((done) => {
  if (condition.peek()) return done();
  const stop = condition.subscribe((is) => { if (is) { done(); stop(); } });
});

const USUAL_PAIR_TURNS = 8;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** A session, part by part. What comes next is worked out again each time, because it depends on how the last one went. */
export class Session {
  /** What's being done. Null once it's all over. */
  readonly part = signal<SessionPart | null>(null);
  /** While it's null it's time for real solves. */
  readonly coached = signal<Coached | null>(null);
  /** The cases a part is about, if it's about some that cost a lot of time. */
  aims: readonly Aim[] | undefined;

  private readonly began = Date.now();
  private readonly done: SessionPart['part'][] = [];
  private ended = false;

  constructor(private readonly training: Training) { this.next(); }

  get isBegun(): boolean { return this.part.value !== null && (this.done.length > 0 || !!this.coached.value?.practice.goes.value); }
  get isOver(): boolean { return this.ended || Date.now() - this.began > LEFT_MS; }

  /** On to the next part. Call it when one is finished, or to leave it out. After each real solve, too: there may be time for another. */
  next(): void {
    const before = this.part.peek();
    if (before) this.done.push(before.part);
    const [part = null] = this.training.partsAfter((Date.now() - this.began) / 60_000, this.done);
    this.ended = !part;
    const aims = this.aims = part?.focus && this.training.aimsOf(part.focus);
    this.coached.value = !part || part.part === 'solves' ? null : this.practise(part, part.part === 'crosses' ? 'weak' : part.part, aims);
    this.part.value = part;
  }

  private practise(part: SessionPart, kept: Part, aims?: readonly Aim[]): Coached {
    const { training } = this;
    const wish: PracticeWish = { next: training.tasksFor(aims ? { ...part, focus: aims } : part), part: kept, spot: part.spot };
    // Another algorithm for a case they know is the one that's taught while it's the new thing.
    const preferred = { ...(aims && easierOf(aims)), ...(part.alg && { [part.items[0]]: part.alg }) };
    return part.items[0] === LOOK_AHEAD ? training.ahead(wish) : training.practise({ ...wish, preferred });
  }
}

/** Whoever does one of these and then needs another look is doing the edges first. */
const EDGES_FIRST: ReadonlySet<string> = new Set([LINE_MOVE, L_MOVE, DOT_MOVE]);

/** A solve as the training engine wants it. */
export function reportOf({ solve, steps }: Reviewed): SolveReport {
  const names = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'] as const;
  let end = 0;
  return {
    id: solve.id, at: solve.at, time: solve.time,
    steps: [steps.cross, ...steps.pairs, steps.oll, steps.pll].map(({ thinking, turning, turns, rotations }, i): StepReport => {
      end += thinking + turning;
      const step = names[i];
      const met = steps.cases.filter((one) => one.step === i);
      const edges = met.findIndex(({ id, ok }) => step === 'oll' && ok && EDGES_FIRST.has(id));
      const cases = met.map((one, at) => ({
        item: itemOf(step === 'oll' || step === 'pll' ? step : 'f2l', one.id), ok: one.ok, seeing: one.thinking, turning: one.turning, turns: one.turns,
        // Only the case the step began with was done edges first: one that was met after them is a case of its own.
        ...(one.alg && { alg: one.alg }), ...(!one.ok && !one.slip && edges >= 0 && at > edges && (!one.other || one.extra !== undefined) && { split: true }), ...(one.slip && { slip: true }),
        ...(one.other && { other: true }), ...(one.extra !== undefined && { extra: one.extra }),
        // Turns that were shown say nothing about knowing them.
        ...(solve.helped?.some((helped) => helped === step) && { helped: true }),
      }));
      return { step, end, seeing: thinking, turning, turns, ...(rotations !== undefined && { rotations }), ...(cases.length && { cases }) };
    }),
  };
}
