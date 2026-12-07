import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['packages/*', 'apps/api', 'apps/engine', 'apps/dispatcher', 'apps/inbound', 'apps/web'],
  },
});
