import '../Pages.css';
import './Gallery.css';
import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { parseTurn } from '../../cube/state';
import { Averages, timeChart } from '../../progress';
import { formatTime } from '../../solve/stats';
import {
  Battery, Button, CubeLayer, CubeStage, Facts, Field, ICONS, Icon, IconButton, List, NumberDisplay, PageContext, RingTimes, Row, Segmented, Sheet,
  SpeedSlider, SplitChart, type SolveSteps, Stages, StagesContext, StepBar, StepRing, StepTabs, type StripTurn, TabBar, Toasts, Toggle, TrendChart,
  PatternRow, Patterns, TurnRow, TurnStrip, stepAt, toast,
} from '../../ui';
import { createPicture } from '../cube';
import { repeatable } from '../pretend';
import { Playback, type Story, stepsAt, withMistake } from './playback';

/** Every component in every state. Only while developing, at ?gallery. */
export function Gallery() {
  return (
    <div class="gallery">
      <Solves />
      <RingStates />
      <Ends />
      <Scrubber />
      <Turns />
      <Numbers />
      <Charts />
      <Controls />
      <Rows />
      <Sheets />
      <Icons />
      <Toasts />
    </div>
  );
}

const Section = ({ name, wide, children }: { name: string; wide?: boolean; children: ComponentChildren }) => (
  <section id={name} class={wide ? 'gallery-wide' : ''}><h2 class="small second">{name}</h2>{children}</section>
);

/** One pretend solve, as the ring fills. */
function Solves() {
  const playback = useMemo(() => new Playback(), []);
  const { story, speed, playing, steps } = playback;
  useEffect(() => {
    Object.assign(window, { playback });
    return () => playback.pause();
  }, []);
  return (
    <Section name="solve" wide>
      <div class="gallery-phones">
        <Phone playback={playback} />
      </div>
      <div class="gallery-controls">
        <Segmented<Story> label="Story" value={story.value} onChange={(value) => { story.value = value; }}
          options={[{ value: 'usual', text: 'Usual' }, { value: 'ahead', text: 'Ahead' }, { value: 'behind', text: 'Behind' }, { value: 'skip', text: 'Skip' }, { value: 'dnf', text: 'DNF' }]} />
        <Segmented label="Speed" value={String(speed.value)} onChange={(value) => { speed.value = Number(value); }}
          options={[{ value: '1', text: '1×' }, { value: '4', text: '4×' }, { value: '12', text: '12×' }]} />
        <Button onPress={() => playback.play()}>{playing.value ? 'Pause' : steps.value.status === 'ready' ? 'Solve' : 'Go on'}</Button>
      </div>
    </Section>
  );
}

function Phone({ playback }: { playback: Playback }) {
  const stages = useMemo(() => new Stages(), []);
  const picture = useMemo(() => createPicture(), []);
  const { steps } = playback;
  useEffect(() => {
    const [turned, restarted] = [playback.turned, playback.restarted];
    playback.turned = (turn) => { turned(turn); picture.live.turn(parseTurn(turn)); };
    playback.restarted = (start) => { restarted(start); picture.live.show(start); };
    picture.live.show(playback.solve.peek().start);
    stages.show('phone', 'phone', 1);
  }, []);
  const running = steps.value.status === 'solving';
  return (
    <StagesContext.Provider value={stages}>
      <PageContext.Provider value="phone">
        <div class="gallery-phone" data-page>
          <CubeStage ring={<StepRing data={steps} onStep={(step) => toast(`Step ${step + 1}`)} />} />
          <CubeLayer cube={picture} />
          <div>
            <NumberDisplay running={running} read={() => (running ? formatTime(playback.at).slice(0, -1) : formatTime(playback.at))} />
          </div>
        </div>
      </PageContext.Provider>
    </StagesContext.Provider>
  );
}

const ENDS = [6_800, 14_600, 21_500, 27_900, 34_100, 41_800, 50_300];
const STATES: [string, SolveSteps][] = [
  ['before', stepsAt({ status: 'ready', ends: [], at: 0 })],
  ['first turn', stepsAt({ status: 'solving', ends: [], at: 0 })],
  ['pair 2, on pace', stepsAt({ status: 'solving', ends: ENDS.slice(0, 2), at: 18_000 })],
  ['pair 3, ahead', stepsAt({ status: 'solving', ends: [4_500, 10_000, 14_800], at: 17_500 })],
  ['OLL, behind', stepsAt({ status: 'solving', ends: [9_800, 20_900, 28_900, 37_000, 43_800], at: 48_500 })],
  ['cross too slow', stepsAt({ status: 'solving', ends: [], at: 13_000 })],
  ['done, usual', stepsAt({ status: 'done', ends: ENDS, at: 50_300 })],
  ['done, fast', stepsAt({ status: 'done', ends: ENDS.map((ms) => ms * 0.82), at: 41_246 })],
  ['done, slow', stepsAt({ status: 'done', ends: ENDS.map((ms) => ms * 1.2), at: 60_360 })],
  ['OLL skipped, free pair', stepsAt({ status: 'done', ends: [6_800, 14_600, 14_600, 24_000, 31_000, 31_000, 39_900], at: 39_900 })],
  ['DNF in pair 3', stepsAt({ status: 'stopped', ends: ENDS.slice(0, 3), at: 24_000 })],
];

const RingStates = () => (
  <Section name="ring" wide>
    <div class="gallery-rings">
      {STATES.map(([name, data]) => <figure key={name}><div><StepRing data={data} /></div><figcaption class="small second">{name}</figcaption></figure>)}
    </div>
  </Section>
);

/** The size of the stage on an iPhone 18 Pro, and on the smallest one with a home button. */
const SIZES = [{ width: 402, height: 640, stage: 386, top: 8 }, { width: 375, height: 430, stage: 282, top: 20 }] as const;
const SPLITS: [string, SolveSteps][] = [
  ...STATES.slice(6),
  ['PLL skipped, tiny cross', stepsAt({ status: 'done', ends: [2_100, 9_600, 16_500, 22_900, 29_100, 33_800, 33_800], at: 33_800 })],
  ['two minutes, mostly F2L', stepsAt({ status: 'done', ends: [6_800, 40_600, 66_500, 97_900, 118_100, 121_800, 124_900], at: 124_900 })],
  ['long cross', stepsAt({ status: 'done', ends: [19_800, 25_600, 31_500, 37_900, 42_100, 44_800, 47_300], at: 47_300 })],
  ['both last steps skipped', stepsAt({ status: 'done', ends: [7_800, 15_600, 21_500, 27_900, 32_100, 32_100, 32_100], at: 32_100 })],
  ['a mistake in PLL', withMistake({ status: 'done', ends: [6_800, 14_600, 21_500, 27_900, 34_100, 39_800, 58_200, 66_900], at: 66_900 }, 6)],
  ['given up after a mistake in F2L', withMistake({ status: 'stopped', ends: [6_800, 14_600, 21_500], at: 38_000 }, 3)],
  ['quick last layer', stepsAt({ status: 'done', ends: [9_800, 25_600, 41_500, 57_900, 72_100, 73_400, 75_000], at: 75_000 })],
];
/** Nothing in it, because only the places matter here. */
const NO_CUBE = { attach() {}, reach: 1 };

/** The end of a solve in every kind of split. */
function RingEnds({ data, name, width, height, stage, top }: { data: SolveSteps; name: string } & typeof SIZES[number]) {
  const stages = useMemo(() => new Stages(), []);
  useEffect(() => stages.show('phone', 'phone', 1), []);
  return (
    <StagesContext.Provider value={stages}>
      <PageContext.Provider value="phone">
        <div class="gallery-phone" data-page style={{ '--stage': `${stage}px`, width: `${width}px`, height: `${height}px`, flex: 'none', padding: `${top}px 24px 0`, outline: '1px solid var(--line)', outlineOffset: '-1px' }}>
          <CubeStage ring={<StepRing data={data} />} around={(room) => <RingTimes data={data} compare room={room} onStep={(step) => toast(String(step))} />} />
          <CubeLayer cube={NO_CUBE} />
          <div class="solve"><NumberDisplay read={() => formatTime(data.elapsed())} /><p class="small second centre">{name}</p></div>
        </div>
      </PageContext.Provider>
    </StagesContext.Provider>
  );
}

const Ends = () => SIZES.map((size) => (
  <Section key={size.width} name={`ends-${size.width}`} wide>
    <div class="gallery-phones">{SPLITS.map(([name, data]) => <RingEnds key={name} name={name} data={data} {...size} />)}</div>
  </Section>
));

/** The bar of a review, with what stands below it. */
function Scrubber() {
  const position = useSignal(23_000);
  const speed = useSignal(1);
  const [selected, setSelected] = useState<readonly number[] | null>([3]);
  const review = useMemo(() => {
    const data = stepsAt({ status: 'done', ends: ENDS, at: 50_300 });
    const thinking = [0, 3_600, 2_900, 2_400, 1_200, 2_800, 2_100];
    return { ...data, steps: data.steps.map((step, i) => ({ ...step, thinking: thinking[i] })) };
  }, []);
  return (
    <Section name="bar">
      <div class="gallery-bar">
        <StepBar data={review} position={position} selected={selected}
          onStep={(step) => setSelected([step])} onScrub={(ms) => { position.value = ms; setSelected([stepAt(review, ms)]); }} />
        <StepTabs data={review} selected={selected} onStep={(step) => setSelected([step])} />
        <div class="page-action"><IconButton icon="play" label="Play" filled onPress={() => {}} /><Button onPress={() => {}}>Next step</Button></div></div>
      <Facts facts={[{ name: 'Best', value: '38.42' }, { name: 'Average of 5', value: '46.69' }, { name: 'Average of 12', value: '47.38' }]} />
    </Section>
  );
}

const T_PERM = ["R U R' U'", "R' F", "R2 U' R' U'", "R U R' F'"].map((text) => text.split(' '));
const SCRAMBLE = "R U' F2 D L' B2 R' U2 F D'".split(' ').map((text, id): StripTurn => ({ id, text }));

function Turns() {
  const [turns, setTurns] = useState<readonly StripTurn[]>(SCRAMBLE);
  const [current, setCurrent] = useState(1);
  return (
    <Section name="turns">
      <TurnStrip turns={turns} />
      <div class="gallery-line">
        <Button kind="quiet" onPress={() => setTurns(turns.length > 1 ? turns.slice(1) : SCRAMBLE)}>Right turn</Button>
        <Button kind="quiet" danger onPress={() => setTurns([{ id: `undo ${turns.length}`, text: "F'", wrong: true }, ...turns])}>Wrong turn</Button>
      </div>
      <TurnStrip turns={[{ id: 'undo', text: 'B2', wrong: true }, ...SCRAMBLE.slice(4)]} />
      <TurnRow chunks={[['U'], ["L'", 'B']]} current={current} onTurn={setCurrent} />
      <TurnRow chunks={T_PERM} current={5} />
      <PatternRow turns={T_PERM[0]} done={1} />
      <Patterns groups={T_PERM} size={24} at={5} />
      <Patterns groups={T_PERM} size={17} marks={T_PERM.flat().map((_, i) => ({ mark: i === 6 ? 'wrong' : i > 6 ? 'wasted' : undefined, dot: i % 4 === 3 ? 'var(--cube-red, #e33)' : undefined }))} />
    </Section>
  );
}

const Numbers = () => (
  <Section name="numbers">
    <NumberDisplay read={() => '9.41'} />
    <NumberDisplay read={() => '48.21'} note="+2" />
    <NumberDisplay read={() => '1:02.34'} note="+2" />
    <NumberDisplay read={() => 'DNF'} />
    <NumberDisplay running read={() => formatTime(performance.now() % 100_000).slice(0, -1)} />
    <NumberDisplay size="result" read={() => '3 turns.'} />
    <NumberDisplay size="number" read={() => '46.80'} />
  </Section>
);

/** Made-up solves, slowly getting faster. */
function manySolves(count: number): Averages {
  const random = repeatable(3);
  return new Averages(Array.from({ length: count }, (_, i) => ({
    id: String(i), at: new Date(Date.UTC(2026, 2, 1) + i * 5 * 3_600_000).toISOString(), penalty: '' as const,
    time: (60 - (i / count) * 14 + (random() + random() - 1) * 11) * 1_000, scramble: '', turns: 60, thinking: 0, complete: true, updatedAt: 0, deletedAt: null,
  })));
}

function Charts() {
  const [many, few] = useMemo(() => [timeChart(manySolves(1_200), { goal: 40_000 })!, timeChart(manySolves(9))!], []);
  const describe = ({ y }: { y: number }) => formatTime(y);
  return (
    <Section name="charts">
      <TrendChart data={many} goal={{ at: 40_000, text: '40 in 8 to 20 weeks', onPress: () => toast('Goal') }} describe={describe} label="Solves" />
      <TrendChart data={few} describe={describe} label="Solves" height={160} />
      <SplitChart onRow={(row) => toast(`Row ${row + 1}`)} rows={[
        { kind: 'cross', name: 'Cross', thinking: 900, turning: 6_500 }, { kind: 'f2l', name: 'F2L', thinking: 11_900, turning: 17_000 },
        { kind: 'oll', name: 'OLL', thinking: 2_800, turning: 4_300 }, { kind: 'pll', name: 'PLL', thinking: 2_600, turning: 5_600 }]} />
    </Section>
  );
}

function Controls() {
  const [on, setOn] = useState(true);
  const [choice, setChoice] = useState('5');
  const [text, setText] = useState('AB:12');
  const [tab, setTab] = useState('solve');
  return (
    <Section name="controls">
      <Button onPress={() => {}}>Review</Button>
      <Button busy onPress={() => {}}>Connecting</Button>
      <Button disabled onPress={() => {}}>Not now</Button>
      <div class="gallery-line">
        <Button kind="quiet" onPress={() => {}}>New scramble</Button>
        <Button kind="quiet" danger onPress={() => toast('Deleted', () => toast('Brought back'))}>Delete</Button>
        <IconButton icon="back" label="Back" onPress={() => {}} />
        <IconButton icon="back" label="Back" filled onPress={() => {}} />
        <IconButton icon={<Battery percent={86} />} label="Cube at 86%" onPress={() => {}} />
        <IconButton icon={<Battery percent={9} />} label="Cube at 9%" onPress={() => {}} />
      </div>
      <div class="gallery-line">
        <Toggle on={on} onChange={setOn} label="On" /><Toggle on={!on} onChange={(off) => setOn(!off)} label="Off" />
        <Toggle on disabled onChange={() => {}} label="Disabled" />
        <Segmented label="Minutes" value={choice} onChange={setChoice} options={['5', '10', '20'].map((value) => ({ value, text: value }))} />
      </div>
      <Field value={text} onInput={setText} label="Address" problem="It’s 12 letters and digits, like AB:12:34:56:78:9A." />
      <Field value="" onInput={() => {}} label="Key" hint="github_pat_…" secret />
      <div class="gallery-tabs">
        <TabBar current={tab} onChange={setTab} tabs={[{ id: 'solve', name: 'Solve' }, { id: 'train', name: 'Train' }, { id: 'progress', name: 'Progress' }]} />
      </div>
    </Section>
  );
}

function Rows() {
  const [times, setTimes] = useState(['47.32', '51.08', '49.90+', 'DNF (31.00)']);
  return (
    <Section name="rows">
      <List>
        {times.map((time) => (
          <Row key={time} detail="Today, 9:41" chevron onPress={() => toast(time)} onDelete={() => {
            setTimes((old) => old.filter((other) => other !== time));
            toast('Deleted', () => setTimes(times));
          }}><span class="strong">{time}</span></Row>
        ))}
        <Row before={<Icon name="sound" />} after={<Toggle on onChange={() => {}} label="Sound" />}>Sound</Row>
        <Row before={<Icon name="goal" />} after="45" chevron onPress={() => {}}>Goal</Row>
        <Row danger onPress={() => {}}>Turn off</Row>
      </List>
    </Section>
  );
}

function Sheets() {
  const [open, setOpen] = useState<'short' | 'long' | null>(null);
  return (
    <Section name="sheet">
      <Button kind="quiet" onPress={() => setOpen('short')}>Short sheet</Button>
      <Button kind="quiet" onPress={() => setOpen('long')}>Long sheet</Button>
      <Sheet open={open === 'short'} onClose={() => setOpen(null)} label="Change this solve">
        <div class="stack">
          <p class="result centre">47.32</p>
          <Segmented label="Penalty" value="" onChange={() => {}} options={[{ value: '', text: 'OK' }, { value: '+2', text: '+2' }, { value: 'DNF', text: 'DNF' }]} />
          <div class="centre"><Button kind="quiet" danger onPress={() => setOpen(null)}>Delete</Button></div>
        </div>
      </Sheet>
      <Sheet open={open === 'long'} onClose={() => setOpen(null)} label="Many rows">
        <List>{Array.from({ length: 30 }, (_, i) => <Row key={i} onPress={() => {}}>Row {i + 1}</Row>)}</List>
      </Sheet>
    </Section>
  );
}

const Icons = () => (
  <Section name="icons">
    <div class="gallery-icons">{ICONS.map((name) => <figure key={name}><Icon name={name} /><figcaption>{name}</figcaption></figure>)}</div>
  </Section>
);
