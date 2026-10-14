import { defineConfig } from 'vitest/config';

/**
 * Merged into every app's `ng test` — angular.json sets `"runnerConfig": true`,
 * which makes the Angular test builder look for this file.
 *
 * The @space/* libraries are linked packages: symlinks into ../space-libs/dist.
 * `ng build` is told to resolve through the link (`preserveSymlinks` in
 * angular.json), but the test builder does not pass that option on to Vitest.
 * Without it a library is resolved from its link's TARGET, inside space-libs,
 * where its sibling @space packages do not exist — every spec touching a
 * library fails to load — and where @angular/core DOES exist: a second Angular.
 *
 * It takes both settings, because a spec reaches the packages two ways:
 *   - Vite resolves what it transforms, such as the sprite a spec imports `?raw`;
 *   - Node itself loads the packages' code, as it does everything Vitest leaves
 *     in node_modules, and follows symlinks unless told not to.
 */
export default defineConfig({
  resolve: {
    preserveSymlinks: true,
  },
  test: {
    execArgv: ['--preserve-symlinks'],
  },
});
