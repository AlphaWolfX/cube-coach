import './LookAhead.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo } from 'preact/hooks';
import { Ahead, type AheadStart, GOOD_MS, TARGET_MS } from '../../app/ahead';
import type { Coached } from '../../app/coached';
import { useApp } from '../../app/context';
import { useCube, useHeld, useHighlight, useImmersive, useNextTurn } from '../../app/hooks';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { SOLVING_HOLD } from '../../cube/hold';
import { SLOTS, pairName } from '../../f2l';
import { Button, CubeStage, IconButton, PatternRow, TurnStrip, nextSpoken } from '../../ui';
import { ConnectButton, Headline, Line } from '../coach/parts';
import { tenths } from '../numbers';

export interface LookAheadProps {
  training: Training;
  /** Begin with the turns before one pair of a real solve, and end with that pair. Left out, it's all four pairs after a cross, over and over. */
  start?: AheadStart;
  /** How long it took them there, in milliseconds. */
  was?: number;
  /** One part of a session, instead of as many as they like. */
  coached?: Coached;
  /** At the bottom while nothing is running. */
  choice?: ComponentChildren;
  /** What it's for, said before the first one. */
  why?: string;
  /** There's nothing left to do, or, with `start`, it went well enough. */
  onOver?: () => void;
}

/** One pair goes in slowly while the eyes are on the next one. What counts is the time between them. */
export function LookAhead({ training, start, was = 0, coached: given, choice, why = '', onOver }: LookAheadProps) {
  const { ask, link } = useApp();
  const ahead = useMemo(() => new Ahead(given ?? training.ahead({ start }), { ask, link, start }), [training, given, start]);
  const { coached, coached: { practice } } = ahead;
  const phase = practice.phase.value;
  const isRunning = phase === 'ready' || phase === 'turning';
  useCube(ahead);
  // No arrow for the turns to begin with: the eyes are on the pair.
  useNextTurn(() => (['ready', 'turning'].includes(practice.phase.value) ? { turn: ahead.left.value.find(({ wrong }) => wrong), wait: 0 } : coached.next.value));
  useHighlight(ahead.lit.value);
  useImmersive(phase === 'turning');
  useEffect(() => { if (phase === 'finished') onOver?.(); }, [phase]);

  if (link.status.value !== 'on') {
    return (
      <Page back action={<ConnectButton />}>
        <CubeStage label="Your cube" />
        <div class="coach">
          <Line quiet={!!link.problem.value}>{link.problem.value || why}</Line>
          {choice && <div class="coach-choice">{choice}</div>}
        </div>
      </Page>
    );
  }
  const isOver = phase === 'done' && !!start;
  const again = () => practice.again();
  return (
    <Page back
      corner={phase === 'turning' ? <IconButton icon="again" label="Start over" onPress={again} />
        : !start && (phase === 'ready' || practice.problem.value) && <IconButton icon="next" label="Next one" onPress={() => practice.skip()} />}
      action={isOver ? <Onward isGood={ahead.gaps.value[0] <= GOOD_MS} onAgain={again} onDone={() => onOver?.()} /> : !isRunning && choice}>
      <CubeStage label="Your cube" />
      <div class="coach">
        {isRunning || phase === 'done' ? <Going ahead={ahead} was={start && was} isDone={phase === 'done'} /> : <Setup ahead={ahead} why={why} />}
      </div>
    </Page>
  );
}

const Onward = ({ isGood, onAgain, onDone }: { isGood: boolean; onAgain: () => void; onDone: () => void }) => (isGood ? (
  <>
    <Button kind="beside" onPress={onAgain}>Once more</Button>
    <Button onPress={onDone}>Done</Button>
  </>
) : <Button onPress={onAgain}>Try it again</Button>);

const mean = (list: readonly number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;

/** From the first turn until the last pair is in. Everything has its place from the start, so nothing moves while they turn. */
function Going({ ahead, was, isDone }: { ahead: Ahead; was?: number; isDone: boolean }) {
  const held = useHeld();
  const { gaps: { value: gaps }, left: { value: [due] }, first, coached } = ahead;
  const isAverage = isDone && was === undefined;
  const time = !gaps.length || ahead.missed.value ? '' : isAverage ? `${tenths(mean(gaps))} s on average.` : `${tenths(gaps.at(-1)!)} s between them.`;
  const pairs = SLOTS.length - ahead.out.value;
  return (
    <>
      <div key={time && gaps.length}><Headline now={time} /></div>
      <p class="look-beside body centre second">{time && (was === undefined ? `Target ${tenths(TARGET_MS)}.` : `Was ${tenths(was)}.`)}</p>
      <Line wrong={due?.wrong}>{isDone ? '' : due?.wrong ? `Undo with ${held(due.text)}` : lineFor(ahead)}</Line>
      {due ? <div class="look-first"><PatternRow turns={first.map(held)} done={first.length - ahead.left.value.filter(({ wrong }) => !wrong).length} /></div>
        : was === undefined && (
          <div class="beat" role="img" aria-label={`${pairs} of ${SLOTS.length} pairs`}>
            {SLOTS.map((_, i) => <span key={i} data-state={i < pairs ? 'done' : undefined} />)}
          </div>
        )}
      {coached.practice.phase.value === 'ready' && due && <p class="sr" role="status">{nextSpoken([{ ...due, text: held(due.text) }])}</p>}
    </>
  );
}

function lineFor({ eyes, gaps, missed, stuck, left, first, coached }: Ahead): string {
  const { due, watch } = eyes.value;
  if (missed.value) return missed.value;
  if (stuck.value && coached.hint.value) return coached.hint.value.text;
  if (left.value.length) return `Keep your eyes on ${pairName(watch!)}.`;
  if (first.length) return `Now ${pairName((watch ?? due)!)}.`;
  if (!due) return '';
  if (gaps.value.length) return watch ? `Now watch ${pairName(watch)}.` : 'Last one.';
  return `Turn slowly. Put ${pairName(due)} in${watch ? `, eyes on ${pairName(watch)}` : ''}.`;
}

/** How the last one went, and the way to the next. */
function Setup({ ahead, why }: { ahead: Ahead; why: string }) {
  const { link } = useApp();
  const held = useHeld();
  const { coached: { practice, last }, gaps } = ahead;
  const turns = practice.setup.value.map((turn) => ({ ...turn, text: held(turn.text), ...(turn.whole && { whole: held(turn.whole) }) }));
  const hold = link.hold.value;
  const isHeld = !turns.length || (hold?.up === SOLVING_HOLD.up && hold.front === SOLVING_HOLD.front);
  const isResult = last.value && gaps.value.length > 0;
  return (
    <>
      {isResult && <Headline now={`${tenths(mean(gaps.value))} s.`} before={`Target ${tenths(TARGET_MS)}.`} />}
      <Line>{practice.problem.value || (isHeld ? (practice.goes.value ? '' : why) : 'Yellow up, green facing you')}</Line>
      <TurnStrip turns={turns} />
      {turns.length > 0 && <p class="sr" role="status">{nextSpoken(turns)}</p>}
    </>
  );
}
