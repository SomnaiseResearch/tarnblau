import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'dispatcher',
    include: ['test/**/*.test.ts'],
    // Each file starts its own in-memory Postgres (PGlite) and runs every migration, which on a busy runner (the
    // cloud deploy's own runner builds images and runs all projects at once) takes longer than the 10 s default.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
