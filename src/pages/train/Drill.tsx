import './Drill.css';
import { useMemo, useRef } from 'preact/hooks';
import { caseIn } from '../../app/coaches';
import { useApp } from '../../app/context';
import { useCube, useHeld, useHighlight, useImmersive, useNextTurn } from '../../app/hooks';
import { Page } from '../../app/Pages';
import type { Practice } from '../../app/practice';
import { SOLVING_HOLD } from '../../cube/hold';
import { type Beat, afterTop, algorithms, beats, caseOf } from '../../lastlayer';
import { type ItemId, isLastLayer, kindOf } from '../../training';
import { Button, CubeStage, IconButton, NumberDisplay, TurnStrip, nextSpoken, turnText } from '../../ui';
import type { Highlight } from '../../view3d';
import { tenths } from '../numbers';
import { Chunks } from './Chunks';
import { Dots } from './Dots';
import { onlyAbout } from './lessons';

export interface DrillPageProps {
  practice: Practice;
  /** What to know before the first go. */
  line?: string;
  /** The case that has to go right a few times in a row. */
  learning?: ItemId;
}

/** One go after another on the real cube, whatever is practised. */
export function DrillPage({ practice, line = '', learning }: DrillPageProps) {
  return (
    <Page back corner={learning && <Dots practice={practice} item={learning} />} action={<Controls practice={practice} />}>
      <CubeStage label="Your cube" />
      <Go practice={practice} line={line} />
    </Page>
  );
}

function Go({ practice, line }: { practice: Practice; line: string }) {
  const { link } = useApp();
  const held = useHeld();
  useCube(practice);
  useNextTurn(() => ({ turn: practice.next.value }));
  const phase = practice.phase.value;
  useImmersive(phase === 'turning');
  const item = practice.task.value?.item;
  const running = phase === 'ready' || phase === 'turning';
  // What it's about is known once it's set up, and stays the same while it's turned.
  const lit = useMemo(() => (running ? onlyAbout(item!, link.state.peek()) : null), [item, running, practice.goes.value]);
  useHighlight(practice.hidden.value ? HIDDEN : lit);
  const algorithm = useAlgorithm(practice);
  if (link.status.value !== 'on') return <div class="drill"><p class="body centre">{line}</p></div>;

  const hint = practice.hint.value;
  const turns = (phase === 'setup' ? practice.setup.value : hint).map((turn) => ({ ...turn, text: held(turn.text) }));
  const hold = link.hold.value;
  const heldWell = !!hold && hold.up === SOLVING_HOLD.up && hold.front === SOLVING_HOLD.front;
  const said = practice.problem.value || (hint[0]?.wrong ? `Undo with ${turnText(turns[0].text)}`
    : (phase === 'setup' || algorithm) && !heldWell ? 'Yellow up, green facing you'
      : phase === 'turning' ? '' : practice.goes.value ? !running && practice.remark.value : line);
  return (
    <div class="drill">
      <p class="body centre" data-wrong={hint[0]?.wrong || undefined} role="status">{said}</p>
      {phase === 'setup' ? <TurnStrip turns={turns} />
        : algorithm ? <Chunks {...algorithm} />
          : turns.length ? <TurnStrip turns={turns} />
            : (running || (practice.last.value && practice.last.value.mode !== 'learn')) && <Clock practice={practice} running={phase} />}
      <p class="sr" role="status">{turns.length ? nextSpoken(turns) : ''}</p>
    </div>
  );
}

/** Nothing in colour: the cube is still there, but it gives nothing away. */
const HIDDEN: Highlight = { pieces: [] };

/** The algorithm that's shown as help and how far along it is, until the next go begins. */
function useAlgorithm(practice: Practice): { beats: Beat[]; at: number } | null {
  const training = useApp().training.value;
  const latest = useRef<{ beats: Beat[]; at: number } | null>(null);
  const [phase, task, way] = [practice.phase.value, practice.task.value, practice.way.value];
  if (phase === 'done' || phase === 'preparing') return latest.current && { ...latest.current, at: latest.current.beats.length };
  if (!way || !task || !isLastLayer(task.item)) return latest.current = null;
  const alg = algorithms(caseOf(caseIn(task.item)), training!.preferred.value[task.item])[way.alg];
  const steps = beats(afterTop(alg, way.top), { up: SOLVING_HOLD.up, front: way.front });
  return latest.current = { beats: steps, at: steps.filter(({ after }) => after <= way.done).length };
}

/** How long it took to see what to do, and to turn it. */
function Clock({ practice, running }: { practice: Practice; running: string }) {
  return (
    <div class="drill-clock">
      <NumberDisplay size="result" running={running === 'ready'} read={() => tenths(practice.spent.seeing)} label="Seconds to see it" />
      <NumberDisplay size="result" running={running === 'turning'} read={() => tenths(practice.spent.turning)} label="Seconds to turn it" />
      <span class="small second">Seeing</span>
      <span class="small second">Turning</span>
    </div>
  );
}

/** Below the drill: the same go again, help, and the next one. Without a cube, the way to connect it. */
function Controls({ practice }: { practice: Practice }) {
  const { link } = useApp();
  const status = link.status.value;
  const phase = practice.phase.value;
  if (status !== 'on') {
    return <Button busy={status === 'connecting'} onPress={() => void link.connect()}>{status === 'connecting' ? 'Connecting' : 'Connect cube'}</Button>;
  }
  const running = phase === 'ready' || phase === 'turning';
  const canHelp = running && !practice.hint.value.length && kindOf(practice.task.value!.item) !== 'look';
  return (
    <div class="drill-controls" data-quiet={phase === 'turning' || undefined}>
      <IconButton icon="again" label="Again" disabled={!practice.goes.value && !running} onPress={() => practice.again()} />
      <IconButton icon="hint" label="Show the turns" disabled={!canHelp} onPress={() => void practice.show()} />
      <IconButton icon="next" label="Next" onPress={() => practice.skip()} />
    </div>
  );
}
