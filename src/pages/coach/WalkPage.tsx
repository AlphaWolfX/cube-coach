import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { usePicture } from '../../app/hooks';
import { Page } from '../../app/Pages';
import { Player } from '../../app/player';
import type { Walk } from '../../app/walks';
import { plural } from '../../app/words';
import { Button, CubeStage, IconButton, Segmented, SpeedControl, readSpeed } from '../../ui';
import { Line, WalkTurns } from './parts';

export interface WalkPageProps {
  /** What to show, one after another. */
  walks: readonly Walk[];
  /** What they did from the same cube, to compare. It can be one of `walks`, too. */
  own?: { walk: Walk; used: number; best: number };
  /** It's played as a whole, and goes back to its beginning. For a case to be recognised. */
  waits?: boolean;
  /** Above the sentence, if there's nothing to compare. */
  headline?: ComponentChildren;
  corner?: ComponentChildren;
  /** The one button, beside the one that plays. Until everything was shown, it's "Next". */
  action: ComponentChildren;
  /** Below the turns. */
  children?: ComponentChildren;
}

/** Something to learn, an idea at a time: one sentence, the pieces it's about, and an arrow for its first turn. "Next" plays it. */
export function WalkPage({ walks, own, waits, headline, corner, action, children }: WalkPageProps) {
  const { cues, settings } = useApp();
  const speed = settings.of('lessonSpeed', 1, readSpeed);
  const player = useMemo(() => new Player((text) => cues.cue('explain', text), () => speed.peek()), [cues, speed]);
  usePicture((cube) => {
    player.on(cube);
    if (!walks.length) return;
    if (waits) player.open(walks[0]);
    else player.guide(walks);
    return () => player.stop();
  }, [player, walks, waits]);
  const walk = player.walk.value;
  const playing = player.playing.value;
  const toggle = () => player.toggle();
  const side = own && walk === own.walk ? 'own' : 'better';
  const show = (which: 'own' | 'better') => (which === 'own' ? player.play([own!.walk]) : player.guide(walks.filter((one) => one !== own?.walk)));
  const next = player.more.value ? <Button onPress={() => player.forward()}>Next</Button>
    : side === 'own' ? <Button onPress={() => show('better')}>Show better</Button> : action;
  return (
    <Page back corner={corner} action={(
      walks.length > 0 ? (
        <>
          <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={toggle} />
          <SpeedControl speed={speed} onTick={() => cues.cue('tap')}>{next}</SpeedControl>
        </>
      ) : action
    )}>
      <CubeStage label={player.text.value || 'The cube'} onPress={walks.length ? toggle : undefined} />
      <div class="coach">
        {own ? (
          <div class="coach-sides">
            <Segmented label="Whose turns" value={side} onChange={show}
              options={[{ value: 'own', text: `Yours: ${plural(own.used, 'turn')}` }, { value: 'better', text: `Better: ${plural(own.best, 'turn')}` }]} />
          </div>
        ) : headline}
        <Line>{player.text.value}</Line>
        {walk && <WalkTurns walk={walk} at={player.at.value} onTurn={(at) => player.look(at)} />}
        {children}
      </div>
    </Page>
  );
}
