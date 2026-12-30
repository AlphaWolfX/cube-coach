import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { usePicture } from '../../app/hooks';
import { Page } from '../../app/Pages';
import { Player } from '../../app/player';
import type { Walk } from '../../app/walks';
import { CubeStage, IconButton, SpeedControl, readSpeed } from '../../ui';
import { Line, WalkTurns } from './parts';

export interface WalkPageProps {
  /** What to play, one after another. */
  walks: readonly Walk[];
  /** It waits to be asked, and goes back to its beginning after it was played. For a case to be recognised. */
  waits?: boolean;
  /** Above the sentence, given the walk that's playing and a way to play another. */
  headline?: (shown: Walk | null, play: (walk: Walk) => void) => ComponentChildren;
  corner?: ComponentChildren;
  /** The one button, beside the one that plays. */
  action: ComponentChildren;
  /** Below the turns. */
  children?: ComponentChildren;
}

/** Something to learn, played on the cube an idea at a time, each with one sentence and its turns. */
export function WalkPage({ walks, waits, headline, corner, action, children }: WalkPageProps) {
  const { cues, settings } = useApp();
  const speed = settings.of('lessonSpeed', 1, readSpeed);
  const player = useMemo(() => new Player((text) => cues.cue('explain', text), () => speed.peek()), [cues, speed]);
  usePicture((cube) => {
    player.on(cube);
    if (!walks.length) return;
    if (waits) player.open(walks[0]);
    else player.play(walks);
    return () => player.stop();
  }, [player, walks, waits]);
  const walk = player.walk.value;
  const playing = player.playing.value;
  const toggle = () => player.toggle();
  return (
    <Page back corner={corner} action={(
      walks.length > 0 ? (
        <>
          <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={toggle} />
          <SpeedControl speed={speed} onTick={() => cues.cue('tap')}>{action}</SpeedControl>
        </>
      ) : action
    )}>
      <CubeStage label={player.text.value || 'The cube'} onPress={walks.length ? toggle : undefined} />
      <div class="coach">
        {headline?.(walk, (one) => player.play([one]))}
        <Line>{player.text.value}</Line>
        {walk && <WalkTurns walk={walk} at={player.at.value} onTurn={(at) => player.look(at)} />}
        {children}
      </div>
    </Page>
  );
}
