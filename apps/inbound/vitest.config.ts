import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'inbound', include: ['test/**/*.test.ts'] },
});
