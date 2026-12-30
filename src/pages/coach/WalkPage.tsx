import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { usePicture } from '../../app/hooks';
import { Page } from '../../app/Pages';
import { Player } from '../../app/player';
import type { Walk } from '../../app/walks';
import { plural } from '../../app/words';
import { CubeStage, IconButton, Segmented, SpeedSlider, readSpeed } from '../../ui';
import { Line, WalkTurns } from './parts';

export interface WalkPageProps {
  /** What to show, one after another. */
  walks: readonly Walk[];
  /** What they did and what was better, from the same cube, to compare. */
  sides?: { yours: Walk; used: number; better: Walk; best: number };
  /** For a case to be recognised: the first walk is played as a whole, and goes back to its beginning. This is what stands below the cube then. */
  lesson?: (player: Player) => ComponentChildren;
  /** Above the sentence, if there's nothing to compare. */
  headline?: ComponentChildren;
  corner?: ComponentChildren;
  /** The one button, beside the one that plays. */
  action: ComponentChildren;
  /** Below the turns. */
  children?: ComponentChildren;
}

/** Something to learn: one sentence, the pieces it's about, and an arrow for its turn. Nobody has to watch it, but it plays if they like. */
export function WalkPage({ walks, sides, lesson, headline, corner, action, children }: WalkPageProps) {
  const { cues, settings } = useApp();
  const speed = settings.of('lessonSpeed', 1, readSpeed);
  const isLesson = !!lesson;
  const player = useMemo(() => new Player(() => speed.peek()), [speed]);
  usePicture((cube) => {
    player.on(cube);
    if (!walks.length) return;
    if (isLesson) player.open(walks[0]);
    else player.guide(walks, sides?.yours);
    return () => player.stop();
  }, [player, walks, isLesson]);
  const walk = player.walk.value;
  const playing = player.playing.value;
  const toggle = () => player.toggle();
  return (
    <Page back corner={corner} action={(
      walks.length > 0 ? (
        <>
          <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={toggle} />
          {action}
        </>
      ) : action
    )}>
      <CubeStage label={player.text.value || 'The cube'} onPress={walks.length ? toggle : undefined} />
      <div class="coach">
        {sides ? (
          <div class="coach-sides">
            <Segmented label="Whose turns" value={walk === sides.yours ? 'yours' : 'better'} onChange={(which) => player.guide([sides[which]], sides.yours)}
              options={[{ value: 'yours', text: `Yours: ${plural(sides.used, 'turn')}` }, { value: 'better', text: `Better: ${plural(sides.best, 'turn')}` }]} />
          </div>
        ) : headline}
        {lesson ? lesson(player) : (
          <>
            <Line>{player.text.value}</Line>
            {walk && <WalkTurns walk={walk} at={player.at.value} onTurn={(at) => player.look(at)} />}
          </>
        )}
        {children}
        {walks.length > 0 && <SpeedSlider speed={speed} onTick={() => cues.feel('tap')} />}
      </div>
    </Page>
  );
}
