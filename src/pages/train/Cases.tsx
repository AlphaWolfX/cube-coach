import './Cases.css';
import { caseIn, exampleOf } from '../../app/coaches';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import { decidingLight, pairPieces } from '../../app/walks';
import { SOLVING_HOLD } from '../../cube/hold';
import { type EdgeShape, caseOf, edgeShape, edgesOriented, readyState } from '../../lastlayer';
import { type ItemId, isMastered, kindOf } from '../../training';
import { Button, Icon } from '../../ui';
import type { Still } from '../../view3d';
import { StillCube } from '../StillCube';
import { standing } from './standing';

export const OllPage = () => <Cases step="oll" />;
export const PllPage = () => <Cases step="pll" />;

/** What an OLL shows on top before anything else is looked at. The cross comes first: whoever does two looks always gets there. */
const SHAPES = { cross: 'Cross', line: 'Line', L: 'L', dot: 'Dot' } as const;
type Shape = 'cross' | EdgeShape;
const shapeOf = (id: ItemId): Shape => {
  const state = readyState(caseOf(caseIn(id)));
  return edgesOriented(state) ? 'cross' : edgeShape(state);
};

/**
 * Every case of a step. An OLL is found by the shape on top, and in each part the ones worth learning first come first.
 * What's done right every time steps back, so that the rest stands out.
 */
function Cases({ step }: { step: 'oll' | 'pll' }) {
  const training = useApp().training.value;
  const router = useRouter();
  if (!training) return <Page back>{null}</Page>;
  const cases = training.catalogue.filter(({ id }) => kindOf(id) === step).map((info) => {
    const record = training.records.value.get(info.id);
    return { ...info, stands: standing(training, info.id), isDone: !!record && isMastered(record) };
  });
  const next = cases.find(({ stands }) => stands === 'learning') ?? cases.find(({ stands }) => stands === 'new');
  const open = (id: ItemId) => router.go(`train/case/${encodeURIComponent(id)}`);
  const action = training.focus(step).length || cases.filter(({ stands }) => stands !== 'new').length > 1 ? <Button onPress={() => router.go(`train/practise/${step}`)}>Practice</Button>
    : next && <Button onPress={() => open(next.id)}>{`Learn ${next.name}`}</Button>;
  const grid = (some: typeof cases) => (
    <div class="cases" data-step={step}>
      {some.map(({ id, name, stands, isDone }) => (
        <button key={id} type="button" data-stands={stands} data-done={isDone || undefined} aria-label={`${name}, ${isDone ? 'mastered' : stands}`} onClick={() => open(id)}>
          <StillCube of={pictureOf(id, step)} />
          {stands === 'known' && !isDone && <span class="cases-known"><Icon name="check" size={14} /></span>}
          {step === 'pll' && <span class="small">{name}</span>}
        </button>
      ))}
    </div>
  );
  return (
    <Page back scroll action={action}>
      <div class="cases-page">
        {step === 'pll' ? grid(cases) : (Object.keys(SHAPES) as Shape[]).map((shape) => (
          <section key={shape} aria-label={SHAPES[shape]}>
            <h2 class="body strong">{SHAPES[shape]}</h2>
            {grid(cases.filter(({ id }) => shapeOf(id) === shape))}
          </section>
        ))}
      </div>
    </Page>
  );
}

/** PLLs are close to how the cube is looked at, and most show best on the left. An OLL is mostly its top, and a pair is its two pieces and where they go. */
export const pictureOf = (id: ItemId, step = kindOf(id)): Still => {
  if (step === 'f2l') {
    const { state, slot } = exampleOf(id);
    return { state, hold: SOLVING_HOLD, look: { turn: 30, height: 34 }, size: 112, highlight: { pieces: pairPieces(slot) } };
  }
  const state = readyState(caseOf(caseIn(id)));
  return {
    state, hold: SOLVING_HOLD,
    ...(step === 'oll' ? { look: { turn: 16, height: 62 }, size: 96, highlight: { colour: 'D' }, plate: true }
      : { look: { turn: -35, height: 42 }, size: 112, highlight: decidingLight(state, SOLVING_HOLD) }),
  };
};
