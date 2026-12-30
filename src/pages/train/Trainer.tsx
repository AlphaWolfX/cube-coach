import './Trainer.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { useCube, useHeld, useHighlight, useImmersive, useNextTurn, usePicture } from '../../app/hooks';
import { Page } from '../../app/Pages';
import type { Story, Walk } from '../../app/walks';
import { open } from '../../app/coaches';
import { heldText } from '../../cube/hold';
import { SLOTS } from '../../f2l';
import { type Attempt, wasTooFast } from '../../training';
import { Button, CubeStage, IconButton, TurnRow, TurnStrip, nextSpoken, turnSpoken, turnText } from '../../ui';
import type { Coached } from './coached';
import { Player, showPieces } from './player';

/** After a result, the cube on screen stays as it is for this long before it shows how the next one is set up. */
const NEXT_AFTER_MS = 2_000;

export interface TrainerProps {
  coached: Coached;
  /** At the bottom while the next one is set up: what it should be like. */
  choice: ComponentChildren;
  /** Something of it works without a cube, too. */
  always?: boolean;
  /** In the top right corner at the same time. */
  corner?: ComponentChildren;
  /** What to do, for someone who hasn't done it before. */
  brief?: string;
}

/** One go after another with a coach: set it up, look, do it, and see how it went. */
export function Trainer({ coached, choice, always, corner, brief }: TrainerProps) {
  const { link, picture } = useApp();
  const { practice } = coached;
  const phase = practice.phase.value;
  const story = coached.story.value;
  const isOver = story !== null && practice.stays.value;
  const pieces = practice.hidden.value ? [] : coached.hint.value?.pieces ?? coached.pieces.value;
  useCube(coached);
  useNextTurn(() => ({ turn: practice.next.value, wait: phase === 'setup' && coached.story.value ? NEXT_AFTER_MS : 0 }));
  useHighlight(useMemo(() => (pieces.length || practice.hidden.value ? { pieces } : null), [pieces.join()]));
  useImmersive(phase === 'turning');
  const hinted = coached.hint.value?.pieces;
  useEffect(() => { if (hinted) void showPieces(picture.live, hinted); }, [hinted]);

  if (isOver) return <LookBack coached={coached} story={story} />;
  if (link.status.value !== 'on') {
    return (
      <Page back action={<ConnectButton />}>
        <CubeStage label="Your cube" />
        <div class="trainer">
          <Line quiet>{link.problem.value}</Line>
          {always && <div class="trainer-choice">{choice}</div>}
        </div>
      </Page>
    );
  }

  const nextOne = <IconButton icon="next" label="Next one" onPress={() => practice.skip()} />;
  const isRunning = phase === 'ready' || phase === 'turning';
  const { nextHint } = coached;
  // It has just been done, and what there is to say about it is on its way.
  const isWaiting = phase === 'done' && !story;
  return (
    <Page back
      corner={phase === 'ready' || practice.problem.value ? nextOne
        : phase === 'turning' ? <IconButton icon="again" label="Start over" onPress={() => practice.again()} /> : !isWaiting && corner}
      action={!isRunning ? !isWaiting && choice : !practice.hidden.value && nextHint.value
        && <Button kind="quiet" onPress={() => void coached.giveHint()}>{nextHint.value}</Button>}>
      <CubeStage label="Your cube" />
      <div class="trainer">
        {isRunning ? <Running coached={coached} brief={brief} /> : <Setup coached={coached} story={story} />}
      </div>
    </Page>
  );
}

function ConnectButton() {
  const { link } = useApp();
  const isBusy = link.status.value === 'connecting';
  if (link.status.value === 'unsupported') return null;
  return <Button busy={isBusy} onPress={() => void link.connect()}>{isBusy ? 'Connecting' : 'Connect cube'}</Button>;
}

/** The one sentence. "white-blue" stays in one piece. */
export function Line({ children = '', quiet }: { children?: string; quiet?: boolean }) {
  return <p class={`trainer-line body centre${quiet ? ' second' : ''}`} role="status">{children.replaceAll('-', '\u2011')}</p>;
}

/** How the last one went, and the way to the next. */
function Setup({ coached, story }: { coached: Coached; story: Story | null }) {
  const { link } = useApp();
  const { practice } = coached;
  const held = useHeld();
  const last = coached.last.value;
  const turns = practice.setup.value.map((turn) => ({ ...turn, text: held(turn.text) }));
  return (
    <>
      {story ? <Counts story={story} shown={null} onShow={(walk) => coached.look(walk)} />
        : last?.bpm ? <Stops go={last} />
        : <Line>{practice.problem.value || (turns.length && !link.hold.value ? 'Yellow up, green facing you' : '')}</Line>}
      <TurnStrip turns={turns} />
      {turns.length > 0 && <p class="sr" role="status">{nextSpoken(turns)}</p>}
    </>
  );
}

/** Looking and turning. */
function Running({ coached, brief }: { coached: Coached; brief?: string }) {
  const { practice } = coached;
  const held = useHeld();
  const bpm = practice.task.value?.bpm;
  const hint = practice.hint.value.map((turn) => ({ ...turn, text: held(turn.text) }));
  const text = hint.length ? coached.reason.value : coached.hint.value?.text ?? (practice.phase.value === 'ready' ? brief : '');
  return (
    <>
      <Line>{text}</Line>
      {hint.length ? <TurnStrip turns={hint} /> : bpm ? <Beat bpm={bpm} /> : <Made turns={coached.made.value} needed={coached.needed.value} />}
    </>
  );
}

/** A place for every turn it takes, filled as they're made. */
function Made({ turns, needed }: { turns: readonly string[]; needed: number }) {
  const count = Math.max(needed, turns.length);
  return (
    <div class="made number" role="img" data-many={count > 5 || undefined} style={{ '--count': Math.min(count, 8) }}
      aria-label={`${needed} turns.${turns.length ? ` You made ${turns.map(turnSpoken).join(', ')}` : ''}`}>
      {Array.from({ length: count }, (_, i) => <span key={i} data-made={i < turns.length || undefined}>{turnText(turns[i] ?? '')}</span>)}
    </div>
  );
}

/** The four pairs, filled as they go in. If the sound is off, the one that's due shows the beat. */
function Beat({ bpm }: { bpm: number }) {
  const { link, settings } = useApp();
  const done = SLOTS.length - open(link.state.value).length;
  return (
    <div class="beat" role="img" aria-label={`${done} of ${SLOTS.length} pairs`} data-silent={!settings.cues.value.sound || undefined} style={{ '--beat': `${60 / bpm}s` }}>
      {SLOTS.map((_, i) => <span key={i} data-state={i < done ? 'done' : i === done ? 'due' : undefined} />)}
    </div>
  );
}

/** How a go to the beat went. */
function Stops({ go }: { go: Attempt }) {
  const { ok, missed = 0 } = go;
  return (
    <p class="counts result centre">
      {!ok ? 'Not finished.' : missed ? `${missed} ${missed === 1 ? 'stop' : 'stops'}.` : 'No stops.'}{' '}
      <span class="second">{wasTooFast(go) ? 'Slower next.' : 'Faster next.'}</span>
    </p>
  );
}

/** The last go against a better one, played on the cube. */
function LookBack({ coached, story }: { coached: Coached; story: Story }) {
  const { cues, link } = useApp();
  const { practice } = coached;
  const player = useMemo(() => new Player((text) => cues.cue('explain', text)), [cues]);
  const walks = coached.walks.value;
  const isHelped = coached.last.value?.helped;
  usePicture((cube) => {
    cube.highlight({ pieces: coached.pieces.peek() });
    void player.play(walks, cube);
    return () => player.stop();
  }, [player, walks]);
  const walk = player.walk.value;
  return (
    <Page back corner={<IconButton icon="next" label="Next one" onPress={() => practice.skip()} />}
      action={link.status.value === 'on' ? <Button onPress={() => practice.again()}>{isHelped ? 'Try it alone' : 'Try it again'}</Button> : <ConnectButton />}>
      <CubeStage label="Your cube" />
      <div class="trainer">
        <Counts story={story} helped={isHelped} shown={walk} onShow={(one) => void player.play([one])} />
        <Line>{player.text.value}</Line>
        {walk && (
          <TurnRow turns={walk.turns.map((turn, i) => heldText(holdAt(walk, i), turn))} current={player.at.value}
            chunks={chunks(walk)} onTurn={(at) => player.look(walk, at)} />
        )}
      </div>
    </Page>
  );
}

/** Where the ideas begin, unless most of them are only a turn or so. */
const chunks = ({ turns, from, ideas }: Walk) => (turns.length - from < ideas.length * 2 ? [] : ideas.flatMap((idea) => idea.turns[0]?.at ?? []));
const holdAt = (walk: Walk, at: number) => walk.ideas.find(({ turns }) => turns.some((turn) => turn.at === at))?.hold ?? walk.hold;

/** How many turns it takes and how many it took. Tapping either plays it. The one that's playing is brighter. */
function Counts({ story, helped, shown, onShow }: { story: Story; helped?: boolean; shown: Walk | null; onShow: (walk: Walk) => void }) {
  const { best, used, left, yours, better } = story;
  const part = (text: string, walk: Walk | null, isBright: boolean) => text && (
    <button type="button" class={isBright ? '' : 'second'} disabled={!walk} onClick={() => onShow(walk!)}>{text}</button>
  );
  const isYours = shown !== null && shown === yours;
  return (
    <p class="counts result centre">
      {part(`${best} ${best === 1 ? 'turn' : 'turns'}.`, better, !isYours)}{' '}
      {part(left ? `${left} to go.` : used > best ? `You used ${used}.` : helped ? '' : 'Spot on.', yours, isYours)}
    </p>
  );
}
