import { defineConfig } from '@playwright/test';

/** The real extension in real Chromium, beside made-up maintenance pages. Needs no sign-in or server. */
export default defineConfig({
  testDir: './extension-tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 60_000,
});
