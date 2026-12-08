import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'form-robot', include: ['test/**/*.test.ts'] },
});
