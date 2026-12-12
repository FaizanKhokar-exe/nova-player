import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: '@raag/domain',
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
