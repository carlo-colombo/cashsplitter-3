import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testIgnore: "unit/**",
  fullyParallel: true,
  workers: 1, // The update test mutates the served worker bundle as a fixture.
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173/cashsplitter-3/",
    viewport: { width: 390, height: 844 },
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command:
      "pnpm run build:pages && pnpm run preview --host 127.0.0.1 --base=/cashsplitter-3/",
    url: "http://127.0.0.1:4173/cashsplitter-3/",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
