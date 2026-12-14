import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { globalSetup: ['test/global-setup.ts'], setupFiles: ['test/setup-offline.ts'], include: ['test/**/*.test.ts'], testTimeout: 60000, hookTimeout: 60000 },
});
