import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// Chrome: the system install when there is one (cloud sessions, Macs with
// Chrome), else Playwright's own Chromium (`npx playwright install chromium`).
const systemChrome = [
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 15 * 60_000,
  fullyParallel: false,
  // Each test seeds its own project in its own browser, so they can run side by side.
  workers: Number(process.env.E2E_WORKERS ?? 6),
  reporter: [["list"]],
  outputDir: "TestResults/playwright",
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1440, height: 950 },
    acceptDownloads: true,
    launchOptions: systemChrome ? { executablePath: systemChrome } : {},
  },
  // Reuses a server already on the port (`npm run dev -- -p 3100` or `next start -p 3100`).
  webServer: {
    command: `npx next dev -p ${port}`,
    url: `http://localhost:${port}/home`,
    // Its agent server goes on a port no page asks: one that every test shares would mix their projects.
    env: { ATELIER_UPDATES: "off", ATELIER_AGENT_PORT: "4997" },
    reuseExistingServer: true,
    timeout: 240_000,
  },
});
