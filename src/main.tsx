import './ui/tokens.css';
import './ui/base.css';
import { render } from 'preact';
import { Shell } from './app/Shell';
import { createApp } from './app/app';
import { Router } from './app/router';
import { placeToReturnTo } from './app/updating';
import { HOME, ROUTES } from './pages';

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;
// iPhone only shows buttons as pressed if something listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

if (import.meta.env.DEV && params.has('gallery')) {
  void import('./app/gallery/Gallery').then(({ Gallery }) => render(<Gallery />, root));
} else {
  // A page that started anew for a newer version is back on the tab it left.
  const place = placeToReturnTo();
  if (place) history.replaceState(null, '', place || '#/');
  const app = createApp({ simulate: params.has('simulate') });
  if (app.simulator) Object.assign(window, { simulate: app.simulator });
  render(<Shell app={app} router={new Router(ROUTES, HOME)} />, root);
}
