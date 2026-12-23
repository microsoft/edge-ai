import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3001/edge-ai/';
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  timeout: 90000,
  expect: {
    timeout: 15000,
  },
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: isCI,
  // One CI retry absorbs transient navigation resets; a second failure blocks.
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : 4,
  reporter: isCI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    // Video needs Playwright's bundled ffmpeg, which system-Chrome runners do not install.
    trace: isCI ? 'on-first-retry' : 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: {
    // CI builds in its own step and only serves here; local runs build first.
    command: isCI ? 'npm run serve:ci' : 'npm run build && npm run serve:ci',
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 600000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
