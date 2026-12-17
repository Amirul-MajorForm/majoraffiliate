import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://app:app@localhost:5432/majoraffiliate_test',
      APIFY_TOKEN: '',
      ENABLE_SCHEDULER: 'false',
      REQUIRE_LOGIN: 'true',
      APP_URL: 'http://localhost:3000',
    },
  },
});
