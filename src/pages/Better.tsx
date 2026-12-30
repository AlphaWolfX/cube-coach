import './Better.css';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { useCube, useHeld, useHighlight, useNextTurn, usePicture } from '../app/hooks';
import type { Better, Idea } from '../app/lessons';
import { Page } from '../app/Pages';
import type { BorrowedPicture } from '../app/picture';
import type { PageProps } from '../app/router';
import type { Training } from '../app/training';
import { plural } from '../app/words';
import { type AlgStep, type Hold, SOLVING_HOLD } from '../cube/hold';
import { applyTurn } from '../cube/state';
import { Button, CubeStage, IconButton, TurnRow, TurnStrip, nextSpoken } from '../ui';
import { useReviewed } from './review/reviewed';

/** Slow enough to follow, and a little time to see where things are before the first turn. */
const TURN_MS = 420;
const GAP_MS = 180;
const LOOK_MS = 700;

/** One step of a solve done better, from the cube as it was, one idea at a time. Then on the real cube. */
export function BetterPage({ params }: PageProps) {
  const [id, step] = params.step.split(':');
  const { lessons } = useReviewed(id);
  const training = useApp().training.value;
  const [trying, setTrying] = useState(false);
  const better = lessons?.[Number(step)]?.better;
  if (!better || !training) return <Page back><CubeStage label="A better way" /></Page>;
  return trying ? <Try better={better} training={training} /> : <Show better={better} onDone={() => setTrying(true)} />;
}

/** The cube before each idea, and how it's held then. */
function scenes({ state, hold, ideas }: Better): (Idea & { state: string; hold: Hold })[] {
  return ideas.map((idea) => {
    const scene = { ...idea, state, hold };
    state = idea.turns.flatMap(({ turns }) => turns).reduce(applyTurn, state);
    hold = idea.turns.at(-1)?.hold ?? hold;
    return scene;
  });
}

function Show({ better, onDone }: { better: Better; onDone: () => void }) {
  const { cues } = useApp();
  const all = useMemo(() => scenes(better), [better]);
  const [at, setAt] = useState(0);
  /** The turn being shown, and when it was asked for: asking again shows it again. */
  const [from, setFrom] = useState({ turn: 0 });
  const [current, setCurrent] = useState(-1);
  const { text, turns, pieces, faint, state, hold } = all[at];

  usePicture((picture) => {
    picture.highlight(faint ? { ...better.lit, others: 'ghost' } : better.lit);
    // From the side where most of it happens. The last layer looks the same from both.
    picture.lookAt(pieces.length ? [...new Set([...pieces, ...turns.flatMap((one) => one.turns).map(({ face }) => face)])] : null);
    picture.show(turns.slice(0, from.turn).flatMap((one) => one.turns).reduce(applyTurn, state));
    picture.setHold(turns[from.turn - 1]?.hold ?? hold);
    return play(picture, turns, from.turn, setCurrent);
  }, [at, from]);

  useEffect(() => { if (text) cues.cue('explain', text); }, [at]);

  const [now, before] = better.headline;
  const next = () => {
    setFrom({ turn: 0 });
    setAt(at + 1);
  };
  return (
    <Page back action={(
      <>
        <IconButton icon="again" label="Show it again" filled onPress={() => setFrom({ turn: 0 })} />
        {at < all.length - 1 ? <Button onPress={next}>Next</Button> : <Button onPress={onDone}>Try it</Button>}
      </>
    )}>
      <CubeStage label="A better way" onPress={() => setFrom({ turn: 0 })} />
      <div class="better">
        <p class="result better-headline">{now} <span class="second">{before}</span></p>
        <p key={at} class="body better-line" role="status">{text}</p>
        {turns.some((one) => one.turns.length) && <TurnRow turns={turns.map((one) => one.text)} current={current} onTurn={(turn) => setFrom({ turn })} />}
      </div>
    </Page>
  );
}

/** Makes these turns one after the other, from one of them on. Returns what stops it. */
function play(picture: BorrowedPicture, turns: readonly AlgStep[], from: number, show: (turn: number) => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const make = (i: number) => {
    if (i >= turns.length) return show(-1);
    show(i);
    for (const turn of turns[i].turns) picture.turn(turn, TURN_MS);
    picture.setHold(turns[i].hold);
    timer = setTimeout(() => make(i + 1), TURN_MS + GAP_MS);
  };
  show(turns.length ? from : -1);
  timer = setTimeout(() => make(from), LOOK_MS);
  return () => clearTimeout(timer);
}

/** A few turns bring the real cube to where it was. Then it's their turn. */
function Try({ better, training }: { better: Better; training: Training }) {
  const { link, ask } = useApp();
  const router = useRouter();
  const held = useHeld();
  const { lit, practice: { items, state, slot } } = better;
  const practice = useMemo(() => training.practise({
    next: (done) => (done.length < items.length ? { item: items[done.length], mode: 'help' } : null),
    coach: slot ? {
      setups: async (_, from) => {
        const { setup } = await ask('practicePair', from, { slot, like: state }, SOLVING_HOLD);
        return setup ? [setup.turns] : [];
      },
      start: () => state,
    } : items[0].startsWith('cross:') ? { setups: async (_, from) => [(await ask('crossAgain', from, state, SOLVING_HOLD)).text], start: () => state } : undefined,
  }), [better]);
  useCube(practice);
  useNextTurn(() => ({ turn: practice.next.value }));
  useHighlight(lit);

  const phase = practice.phase.value;
  const last = practice.last.value;
  const status = link.status.value;
  const setup = practice.setup.value.map((turn) => ({ ...turn, text: held(turn.text) }));
  const connect = <Button busy={status === 'connecting'} onPress={() => void link.connect()}>{status === 'connecting' ? 'Connecting' : 'Connect cube'}</Button>;
  const over = phase === 'finished' && last;
  return (
    <Page back action={status !== 'on' ? status !== 'unsupported' && connect : over && (
      <>
        <IconButton icon="again" label="Once more" filled onPress={() => practice.again()} />
        <Button onPress={() => router.back()}>Done</Button>
      </>
    )}>
      <CubeStage label="Your cube" />
      <div class="better">
        {setup.length > 0 && !link.hold.value && <p class="body better-hold">Yellow up, green facing you</p>}
        {setup.length > 0 ? <TurnStrip turns={setup} />
          : phase === 'ready' || phase === 'turning' ? <p class="result better-line">Your turn.</p>
            : over && <p class="result">{last.ok ? <>{plural(last.turns, 'turn')}. {items.length === 1 && <span class="second">{better.headline[1]}</span>}</> : 'Not yet.'}</p>}
        <p class="body better-line" role="status">{status !== 'on' ? link.problem.value : practice.problem.value || (over ? practice.remark.value : '')}</p>
      </div>
      <p class="sr" role="status">{setup.length > 0 ? nextSpoken(setup) : ''}</p>
    </Page>
  );
}
