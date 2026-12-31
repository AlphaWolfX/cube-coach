import { registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { Around, Shelf, Site } from './updates';

/** The app's own published site. Nothing is ever taken from anywhere else. */
export const SITE = 'https://alphawolfx.github.io/cube-coach/';
/** Under the app's Library, where the phone neither clears it nor backs it up. WebPart in MainViewController.swift looks in the same place. */
const FOLDER = 'NoCloud/updates';

/** A web part at this address: the published one, or with './' the one that runs. */
export const siteAt = (base: string): Site => {
  // A site hands out what it kept for a while. A question it hasn't seen gets what's there now.
  const fresh = () => `?${Date.now().toString(36)}`;
  const get = async (path: string) => {
    // Not from a cache, and not from wherever the address might send it on to.
    const answer = await fetch(`${base}${path}`, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (!answer.ok) throw new Error(`${answer.status} for ${path}`);
    return answer;
  };
  return {
    listing: async () => (await get(`update.json${fresh()}`)).json() as Promise<unknown>,
    file: async (path) => (await get(`${path}${fresh()}`)).arrayBuffer(),
  };
};

const base64 = (bytes: ArrayBuffer): string => {
  const all = new Uint8Array(bytes);
  let text = '';
  for (let at = 0; at < all.length; at += 0x8000) text += String.fromCharCode(...all.subarray(at, at + 0x8000));
  return btoa(text);
};

export const phoneShelf = (): Shelf => {
  const directory = Directory.Library;
  return {
    names: async () => (await Filesystem.readdir({ path: FOLDER, directory }).catch(() => ({ files: [] as { name: string }[] }))).files.map(({ name }) => name),
    // Without an encoding, the data is taken as base64 and written as the bytes themselves.
    write: async (name, path, bytes) => { await Filesystem.writeFile({ path: `${FOLDER}/${name}/${path}`, directory, data: base64(bytes), recursive: true }); },
    rename: async (from, to) => { await Filesystem.rename({ from: `${FOLDER}/${from}`, to: `${FOLDER}/${to}`, directory, toDirectory: directory }); },
    remove: async (name) => { await Filesystem.rmdir({ path: `${FOLDER}/${name}`, directory, recursive: true }).catch(() => {}); },
  };
};

export const phoneAround = (): Around => registerPlugin<Around>('Updates');
