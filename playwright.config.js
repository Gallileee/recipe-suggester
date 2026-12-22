import { defineConfig } from "@playwright/test";

// The specs are TypeScript, built by tsc together with the app they test.
export default defineConfig({
  testDir: "dist/test/e2e",
  testMatch: "*.spec.js",
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: {
    channel: process.env.CI ? undefined : "msedge", // on a developer's Windows machine there is nothing to download
    trace: "retain-on-failure",
  },
});
