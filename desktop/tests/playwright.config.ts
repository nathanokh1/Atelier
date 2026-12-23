import { defineConfig } from "@playwright/test";

// One at a time: the app uses fixed ports, as it does for real.
export default defineConfig({ testDir: ".", workers: 1, timeout: 90_000, reporter: [["list"]], outputDir: "../../TestResults/desktop" });
