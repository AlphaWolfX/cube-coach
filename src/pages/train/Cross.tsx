import { type Signal, signal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { CROSS_PIECES } from '../../app/walks';
import { type CrossLevel, CROSS_LEVELS, blindItem, crossLevel, kindOf } from '../../training';
import { CubeStage, IconButton } from '../../ui';
import { Coached } from './coached';
import { Trainer } from './Trainer';

/** Practising the cross, with everything else black. */
export function CrossPage() {
  const training = useApp().training.value;
  return training ? <CrossTrainer training={training} /> : <Page back><CubeStage label="Your cube" /></Page>;
}

function CrossTrainer({ training }: { training: Training }) {
  const app = useApp();
  /** Follows how it goes, until they choose another one themselves. */
  const level: Signal<CrossLevel> = useMemo(() => signal(crossLevel(training.attempts)), [training]);
  const coached = useMemo(() => new Coached({
    app, training, before: CROSS_PIECES,
    next: () => ({ item: blindItem(level.peek().turns), mode: level.peek().blind ? 'blind' : 'test' }),
    pieces: () => CROSS_PIECES,
    plan: (_, state, hold) => app.ask('crossPlan', state, hold),
    story: (made, hold) => app.ask('crossStory', made, hold),
  }), [app, training]);
  const { practice } = coached;
  const { turns, blind } = level.value;
  const choose = (next: CrossLevel) => { level.value = next; practice.skip(); };
  const goes = practice.goes.value;
  useEffect(() => { if (goes) level.value = crossLevel(training.attempts); }, [goes]);
  const isNew = useMemo(() => !training.attempts.some(({ item, mode }) => kindOf(item) === 'cross' && (mode === 'blind') === blind), [goes, blind]);

  return (
    <Trainer coached={coached}
      brief={isNew ? (blind ? 'Plan it all. The cube goes dark at your first turn.' : 'Plan every turn before the first one.') : undefined}
      corner={<IconButton icon={blind ? 'blind' : 'look'} label="From memory" pressed={blind} onPress={() => choose({ turns, blind: !blind })} />}
      choice={(
        <div class="levels number" role="radiogroup" aria-label="Turns away">
          {CROSS_LEVELS.map((count) => (
            <button key={count} type="button" role="radio" aria-checked={count === turns} onClick={() => choose({ turns: count, blind })}>
              {count === turns ? `${count} ${blind ? 'blind' : 'turns'}` : count}
            </button>
          ))}
        </div>
      )} />
  );
}
