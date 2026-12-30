import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { App } from './app';
import type { Router } from './router';

export const AppContext = createContext<App | null>(null);
export const RouterContext = createContext<Router | null>(null);

function given<T>(value: T | null, name: string): T {
  if (!value) throw new Error(`${name} is only available inside the app.`);
  return value;
}

/** The cube, the solves, the settings: everything the app knows. */
export const useApp = (): App => given(useContext(AppContext), 'useApp');
export const useRouter = (): Router => given(useContext(RouterContext), 'useRouter');
