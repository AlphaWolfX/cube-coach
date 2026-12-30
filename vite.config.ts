import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the same build works on GitHub Pages and inside the iPhone app.
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    // The second page compares the cubes being built side by side.
    rolldownOptions: { input: ['index.html', 'lab/index.html'] },
  },
  // Generous, so that a busy machine can't fail a test that is right.
  test: { include: ['test/**/*.test.{ts,tsx}'], testTimeout: 30_000 },
});
