import './Pages.css';
import { useMemo } from 'preact/hooks';
import { CubeLayer, Stages, StagesContext, TabBar, type Tab, Toasts } from '../ui';
import { AddressSheet } from './AddressSheet';
import { Pages } from './Pages';
import type { App } from './app';
import { AppContext, RouterContext } from './context';
import type { Router } from './router';
import { SimulatorPad } from './SimulatorPad';

const TABS: readonly Tab[] = [
  { id: 'solve', icon: 'cube', label: 'Solve' },
  { id: 'train', icon: 'train', label: 'Train' },
  { id: 'progress', icon: 'progress', label: 'Progress' },
];

/** Everything around the pages: the one cube, the tabs, and messages. */
export function Shell({ app, router }: { app: App; router: Router }) {
  const stages = useMemo(() => new Stages(), []);
  const { route, path } = router.current.value;
  const tabs = !!route.tab && !router.immersive.value;
  return (
    <AppContext.Provider value={app}>
      <RouterContext.Provider value={router}>
        <StagesContext.Provider value={stages}>
          <div class="app" style={{ '--toast-lift': tabs ? 'var(--tabs)' : '0px' }}>
            <Pages />
            <CubeLayer cube={app.picture} />
            <TabBar tabs={TABS} current={path} hidden={!tabs} onChange={(id) => router.tab(id)} />
            {app.simulator && <SimulatorPad simulator={app.simulator} />}
            <Toasts />
            <AddressSheet />
          </div>
        </StagesContext.Provider>
      </RouterContext.Provider>
    </AppContext.Provider>
  );
}
