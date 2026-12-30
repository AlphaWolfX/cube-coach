import './Cases.css';
import { caseIn, exampleOf, itemOf } from '../../app/coaches';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import { decidingLight, lastLayerLight, pairPieces } from '../../app/walks';
import { SOLVING_HOLD } from '../../cube/hold';
import { type EdgeShape, TWO_LOOK_OLL, caseOf, edgeShape, readyState } from '../../lastlayer';
import { type ItemId, isMastered, kindOf } from '../../training';
import { Button, Icon } from '../../ui';
import type { Still } from '../../view3d';
import { StillCube } from '../StillCube';
import { standing } from './standing';

export const OllPage = () => <Cases step="oll" />;
export const PllPage = () => <Cases step="pll" />;

/** An OLL is found by the edges on top, and the ones that make it in two looks come first. */
const SHAPES = { line: 'Line', L: 'L', dot: 'Dot' } as const satisfies Record<EdgeShape, string>;
/** A PLL is found by what's seen first, side by side with the ones that look like it. */
const PLL_GROUPS: Record<string, string> = {
  'Headlights all around': 'Ua Ub Z H', 'Headlights on one side': 'T Ra Rb Ga Gd Gb Gc Aa Ab', Bar: 'Ja Jb F', 'No headlights': 'V Y E Na Nb',
};

interface Group { heading: string; items: readonly ItemId[]; named: boolean }
const groupsOf = (step: 'oll' | 'pll', items: readonly ItemId[]): Group[] => {
  if (step === 'pll') return Object.entries(PLL_GROUPS).map(([heading, ids]) => ({ heading, items: ids.split(' ').map((id) => itemOf(step, id)), named: true }));
  const isTwo = (id: ItemId) => TWO_LOOK_OLL.includes(caseIn(id));
  return [
    { heading: 'Two looks', items: items.filter(isTwo), named: true },
    ...(Object.keys(SHAPES) as EdgeShape[]).map((shape) => ({ heading: SHAPES[shape], items: items.filter((id) => !isTwo(id) && edgeShape(readyState(caseOf(caseIn(id)))) === shape), named: false })),
  ];
};

/** Every case of a step. What's done right every time steps back, so that the rest stands out. */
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
  return (
    <Page back scroll action={action}>
      <div class="cases-page">
        {groupsOf(step, cases.map(({ id }) => id)).map(({ heading, items, named }) => (
          <section key={heading} aria-label={heading}>
            <h2 class="body strong">{heading}</h2>
            <div class="cases" data-step={step}>
              {items.map((item) => cases.find(({ id }) => id === item)!).map(({ id, name, stands, isDone }) => (
                <button key={id} type="button" data-stands={stands} data-done={isDone || undefined} aria-label={`${name}, ${isDone ? 'mastered' : stands === 'wrong' ? 'goes wrong' : stands}`} onClick={() => open(id)}>
                  <StillCube of={pictureOf(id, step)} />
                  {stands === 'known' && !isDone && <span class="cases-known"><Icon name="check" size={14} /></span>}
                  {stands === 'wrong' && <span class="cases-wrong" />}
                  {named && <span class="small">{name}</span>}
                </button>
              ))}
            </div>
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
    ...(step === 'oll' ? { look: { turn: 16, height: 62 }, size: 96, highlight: lastLayerLight(id, state) ?? { colour: 'D' }, plate: true }
      : { look: { turn: -35, height: 42 }, size: 112, highlight: decidingLight(state, SOLVING_HOLD) }),
  };
};
