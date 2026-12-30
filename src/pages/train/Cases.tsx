import './Cases.css';
import { caseIn } from '../../app/coaches';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import { SOLVING_HOLD } from '../../cube/hold';
import { caseOf, readyState, telling } from '../../lastlayer';
import { type ItemId, kindOf } from '../../training';
import { Button, Icon } from '../../ui';
import type { Still } from '../../view3d';
import { StillCube } from '../StillCube';
import { standing } from './standing';

export const OllPage = () => <Cases step="oll" />;
export const PllPage = () => <Cases step="pll" />;

/** Every case of a step, the ones worth learning first at the top. */
function Cases({ step }: { step: 'oll' | 'pll' }) {
  const training = useApp().training.value;
  const router = useRouter();
  if (!training) return <Page back>{null}</Page>;
  const cases = training.catalogue.filter(({ id }) => kindOf(id) === step).map((info) => ({ ...info, stands: standing(training, info.id) }));
  const next = cases.find(({ stands }) => stands === 'learning') ?? cases.find(({ stands }) => stands === 'new');
  const open = (id: ItemId) => router.go(`train/case/${encodeURIComponent(id)}`);
  const action = cases.filter(({ stands }) => stands !== 'new').length > 1 ? <Button onPress={() => router.go(`train/practise/${step}`)}>Practice</Button>
    : next && <Button onPress={() => open(next.id)}>{`Learn ${next.name}`}</Button>;
  return (
    <Page back scroll action={action}>
      <div class="cases" data-step={step}>
        {cases.map(({ id, name, stands }) => (
          <button key={id} type="button" data-stands={stands} aria-label={`${name}, ${stands}`} onClick={() => open(id)}>
            <StillCube of={pictureOf(id, step)} />
            {stands === 'known' && <span class="cases-known"><Icon name="check" size={16} /></span>}
            {step === 'pll' && <span class="small">{name}</span>}
          </button>
        ))}
      </div>
    </Page>
  );
}

/** Close to how the cube is looked at, a little more from above. Most PLLs show best on the left. */
export const pictureOf = (id: ItemId, step: 'oll' | 'pll'): Still => {
  const state = readyState(caseOf(caseIn(id)));
  return {
    state, hold: SOLVING_HOLD,
    ...(step === 'oll' ? { look: { turn: 30, height: 55 }, size: 84, highlight: { colour: 'D' } }
      : { look: { turn: -35, height: 42 }, size: 112, highlight: { pieces: telling(state) } }),
  };
};
