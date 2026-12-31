import '../train/Cases.css';
import './Algorithms.css';
import type { ComponentChildren } from 'preact';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { type CaseRecord, STANDINGS, type Standing, isLastLayer, kindOf } from '../../training';
import { List, Row, Segmented } from '../../ui';
import { tenths } from '../numbers';
import { StillCube } from '../StillCube';
import { pictureOf } from '../train/Cases';

const HEADINGS: Record<Standing, string> = { messy: 'Mess up', slow: 'Slow', learning: 'Learning', known: 'Known', good: 'Good', never: 'Not learned yet' };

/** How many of these cases they know. */
const knownText = ({ catalogue, knows }: Training, of: (kind: string) => boolean = () => true): string => {
  const cases = catalogue.filter(({ id }) => isLastLayer(id) && of(kindOf(id)));
  return `${cases.filter(({ id }) => knows.value.includes(id)).length} of ${cases.length} known`;
};

/** The way in, on Progress. */
export function AlgorithmsRow({ children }: { /** Rows above it, in the same list. */ children?: ComponentChildren }) {
  const training = useApp().training.value;
  const router = useRouter();
  return <List>{children}<Row chevron after={training && knownText(training)} onPress={() => router.go('progress/algorithms')}>Algorithms</Row></List>;
}

/** Every OLL and PLL, by how it goes in solves, the worst first. */
export function AlgorithmsPage() {
  const { training: { value: training }, settings } = useApp();
  const chosen = settings.of<'pll' | 'oll'>('algorithms', 'pll');
  if (!training) return <Page back>{null}</Page>;
  const step = chosen.value;
  const records = training.records.value;
  const cases = training.catalogue.flatMap(({ id, name }) => (kindOf(id) === step && records.has(id) ? [{ name, record: records.get(id)! }] : []));
  return (
    <Page back scroll>
      <div class="algorithms" data-step={step}>
        <Segmented label="Step" value={step} onChange={(value) => { chosen.value = value; }} options={[{ value: 'pll', text: 'PLL' }, { value: 'oll', text: 'OLL' }]} />
        <p class="body centre second">{knownText(training, (kind) => kind === step)}</p>
        {STANDINGS.map((standing) => {
          const some = cases.filter(({ record }) => record.standing === standing);
          // The slowest first, where there's a time.
          if (standing === 'slow' || standing === 'good') some.sort((a, b) => b.record.against! - a.record.against!);
          return some.length > 0 && <Group key={`${step} ${standing}`} standing={standing} cases={some} step={step} />;
        })}
      </div>
    </Page>
  );
}

function Group({ standing, cases, step }: { standing: Standing; cases: readonly { name: string; record: CaseRecord }[]; step: 'oll' | 'pll' }) {
  const router = useRouter();
  return (
    <section data-standing={standing} aria-label={HEADINGS[standing]}>
      <h2 class="body"><span class="strong">{HEADINGS[standing]}</span> <span class="second">{cases.length}</span></h2>
      <div class="cases" data-step={step}>
        {cases.map(({ name, record: { item, times, averageMs, lately } }) => {
          const wrong = standing === 'messy' && `${lately.wrong} of ${lately.of} wrong`;
          return (
            <button key={item} type="button" data-stands={standing === 'never' ? 'new' : undefined} onClick={() => router.go(`train/case/${encodeURIComponent(item)}`)}
              aria-label={[name, wrong && `went wrong ${lately.wrong} of the last ${lately.of} times`, times && (times === 1 ? 'done once' : `done ${times} times`), averageMs !== null && `${tenths(averageMs)} seconds on average`].filter(Boolean).join(', ')}>
              <StillCube of={pictureOf(item, step)} />
              <span class="small strong">{name}</span>
              {wrong && <span class="small red">{wrong}</span>}
              {averageMs !== null && <span class="small second algorithms-times"><span>{times}×</span> <span>{tenths(averageMs)}</span></span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
