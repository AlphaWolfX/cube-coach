import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { catalogue } from './src/app/coaches';

/**
 * What the web part needs from the app around it. Raise it, together with `shell` of WebPart in
 * ios/App/App/MainViewController.swift, whenever the web part can't do without something new there. An installed app
 * that offers less keeps the web part it has, until the app itself is installed anew.
 */
const SHELL = 1;

/**
 * When this version was made: its last change, not the moment of the build. The site and the installed app are built
 * at different times from the same change, and this way they agree that neither is newer.
 */
const made = (() => {
  try {
    return Number(execSync('git log -1 --format=%ct', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()) * 1000 || Date.now();
  } catch {
    return Date.now();
  }
})();

/** Writes update.json beside index.html: every file with its size and SHA-256. The installed app updates itself by it, see src/updates. */
const updateList = (): Plugin => {
  let out = '';
  const filesIn = (folder: string): string[] => readdirSync(join(out, folder), { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesIn(join(folder, entry.name)) : [join(folder, entry.name).replaceAll('\\', '/')]));
  return {
    name: 'update-list',
    apply: 'build',
    configResolved(config) { out = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const files = filesIn('').filter((path) => path !== 'update.json').sort().map((path) => {
        const bytes = readFileSync(join(out, path));
        return { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
      });
      writeFileSync(join(out, 'update.json'), JSON.stringify({ made, shell: SHELL, files }));
    },
  };
};

export default defineConfig({
  // Relative paths, so the same build works on GitHub Pages and inside the iPhone app.
  base: './',
  // Everything there is to learn takes a while to list, and is the same for as long as the code is. Worked out here, practice opens without waiting for it.
  define: { __MADE__: JSON.stringify(made), __CATALOGUE__: JSON.stringify(catalogue()) },
  plugins: [updateList()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  // Generous, so that a busy machine can't fail a test that is right.
  test: { include: ['test/**/*.test.{ts,tsx}'], testTimeout: 30_000 },
});
