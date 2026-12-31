import './Cases.css';
import './Path.css';
import { useState } from 'preact/hooks';
import type { Coached } from '../../app/coached';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import { type ItemId, type PathStep, dayOf, howOften, isMastered, nowOn } from '../../training';
import { Button } from '../../ui';
import { Trainer } from '../coach/Trainer';
import { StillCube } from '../StillCube';
import { pictureOf } from './Cases';
import { Dots } from './Dots';
import { standing } from './standing';

const called = ({ name }: Pick<PathStep, 'name'>) => `${name} perm`;

/** Whether there's something to do about it today. A perm that went right waits for another day to show that it stuck. */
const isDue = ({ phase, due }: PathStep, today: number) => phase !== 'check' || (due !== undefined && due <= today);

/** What there is to say about the one to learn, in a few words. */
function about({ phase, share, due, easier }: PathStep, today: number): string {
  if (phase === 'easier') return easier?.why ? `Easier than yours: ${easier.why[0].toLowerCase()}${easier.why.slice(1).split(', ')[0]}.` : 'The one you chose, until it sticks.';
  if (phase !== 'check' || due === undefined) return `Comes up ${howOften(share)}.`;
  const days = due - today;
  return days <= 0 ? 'Once from memory.' : days === 1 ? 'Again tomorrow.' : `Again in ${days} days.`;
}

/**
 * Full PLL, one perm at a time: the one to learn now, large and first, then what's known, then those that wait, in the
 * order they'll come. Nothing new opens until the last one has stuck.
 */
export function PllPage() {
  const { training: loaded, link } = useApp();
  const training = loaded.value;
  const router = useRouter();
  const [coached, setCoached] = useState<Coached | null>(null);
  if (!training) return <Page back>{null}</Page>;
  if (coached) return <Trainer coached={coached} corner={<Dots practice={coached.practice} item={coached.practice.task.value?.item ?? 'pll:T'} />} onOver={() => setCoached(null)} />;
  const path = training.path.value;
  const today = dayOf(Date.now());
  const now = nowOn(path);
  const [known, later] = [path.filter(({ is }) => is === 'known'), path.filter(({ is }) => is === 'later')];
  const open = (id: ItemId) => router.go(`train/case/${encodeURIComponent(id)}`);
  const learn = (step: PathStep) => {
    training.take(step);
    open(step.item);
  };
  // A check is from memory: straight to the cube, without its turns in view first.
  const check = (step: PathStep) => {
    setCoached(training.learnOn(step));
    if (link.status.peek() === 'off') void link.connect();
  };
  // The known ones in any order, once there's more than one.
  const hasMixed = training.focus('pll').length > 0 || known.length > 1;
  const mixed = () => router.go('train/practise/pll');
  const due = now && isDue(now, today) ? now : null;
  // The app's own offer of an easier one can be turned down.
  const offered = due?.phase === 'easier' && !!due.easier?.why;
  const action = due ? (
    <>
      {due.phase === 'check' ? <Button onPress={() => check(due)}>{`Check ${called(due)}`}</Button>
        : <Button onPress={() => learn(due)}>{offered ? `Learn the easier ${called(due)}` : `Learn ${called(due)}`}</Button>}
      {offered ? <Button kind="quiet" onPress={() => training.keep(due.item)}>Keep mine</Button> : hasMixed && <Button kind="quiet" onPress={mixed}>Practice</Button>}
    </>
  ) : hasMixed ? <Button onPress={mixed}>Practice</Button> : undefined;
  return (
    <Page back scroll action={action}>
      <div class="cases-page path" data-step="pll" data-two={(due && (offered || hasMixed)) || undefined}>
        {now && (
          <section aria-label="Next" class="cases path-now">
            <button type="button" data-phase={now.phase} aria-label={`Next: ${called(now)}. ${about(now, today)}`} onClick={() => learn(now)}>
              <StillCube of={{ ...pictureOf(now.item, 'pll'), size: 220 }} />
              <span class="result">{called(now)}</span>
              <span class="body second">{about(now, today)}</span>
            </button>
          </section>
        )}
        {known.length > 0 && (
          <section aria-label="Known">
            <h2 class="body strong">Known<span class="second path-count">{`${known.length} of ${path.length}`}</span></h2>
            <div class="cases path-rest">
              {known.map(({ item, name, easier }) => {
                const stands = standing(training, item);
                // One they're changing the algorithm of comes after the perm that's begun.
                const changing = easier?.taken;
                // Ten times in solves without a mistake: nothing left to do, so it steps back.
                const record = training.records.value.get(item);
                const isDone = !changing && !!record && isMastered(record);
                return (
                  <button key={item} type="button" data-stands={changing ? 'learning' : undefined} data-done={isDone || undefined}
                    aria-label={`${called({ name })}, ${stands === 'wrong' ? 'goes wrong' : changing ? 'new algorithm next' : isDone ? 'mastered' : 'known'}`} onClick={() => open(item)}>
                    <StillCube of={pictureOf(item, 'pll')} />
                    {stands === 'wrong' && <span class="cases-wrong" />}
                    <span class="small">{name}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
        {later.length > 0 && (
          <section aria-label="Later">
            <h2 class="body strong second">Later</h2>
            <div class="cases path-rest path-later">
              {later.map(({ item, name }) => (
                <button key={item} type="button" disabled aria-label={`${called({ name })}, later`}>
                  <StillCube of={pictureOf(item, 'pll')} />
                  <span class="small">{name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </Page>
  );
}
