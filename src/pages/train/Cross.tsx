import './Cross.css';
import { type Signal, signal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { CROSS_PIECES } from '../../app/walks';
import { type CrossLevel, CROSS_LEVELS, crossLevel, crossTask } from '../../training';
import { CubeStage, IconButton } from '../../ui';
import { Trainer } from '../coach/Trainer';

/** Practising the cross, with everything else black. */
export function CrossPage() {
  const training = useApp().training.value;
  return training ? <CrossTrainer training={training} /> : <Page back><CubeStage label="Your cube" /></Page>;
}

function CrossTrainer({ training }: { training: Training }) {
  /** Follows how it goes, until they choose another one themselves. */
  const level: Signal<CrossLevel> = useMemo(() => signal(crossLevel(training.attempts)), [training]);
  const coached = useMemo(() => training.practise({ next: () => crossTask(level.peek()), lit: { pieces: CROSS_PIECES } }), [training]);
  const { practice } = coached;
  const { turns, blind } = level.value;
  const choose = (next: CrossLevel) => { level.value = next; practice.skip(); };
  const goes = practice.goes.value;
  useEffect(() => { if (goes) level.value = crossLevel(training.attempts); }, [goes]);

  return (
    <Trainer coached={coached}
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
