#!/usr/bin/env node
// Stands in for gh and Apple's tools: which one depends on the name it was linked as.
const { existsSync, mkdirSync, writeFileSync, appendFileSync } = require("node:fs");
const path = require("node:path");
const me = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const dir = process.env.FAKE_TOOLS;
appendFileSync(path.join(dir, "calls.log"), `${me} ${args.join(" ")}${process.env.SIMCTL_CHILD_ATELIER_ART_PATH ? ` ART=${process.env.SIMCTL_CHILD_ATELIER_ART_PATH}` : ""}\n`);
const signedIn = path.join(dir, "signed-in");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  if (me === "gh") {
    if (args[0] === "auth" && args[1] === "status") {
      if (!existsSync(signedIn)) process.exit(1);
      console.log("  ✓ Logged in to github.com account tester (keyring)");
    } else if (args[1] === "login") {
      console.error("! First copy your one-time code: AB12-CD34");
      await wait(2500);
      writeFileSync(signedIn, "");
    } else if (args[0] === "api") {
      console.log(JSON.stringify([{ full_name: "tester/brick-pop", private: true, language: "Swift", pushed_at: "2026-01-01T00:00:00Z" }]));
    }
  } else if (me === "xcodebuild") {
    if (args[0] === "-list") console.log(JSON.stringify({ project: { schemes: ["App", "AppTests"] } }));
    else if (args.includes("build")) {
      if (existsSync(path.join(dir, "broken"))) { console.log("/x/Game.swift:3:1: error: cannot find 'ball' in scope"); process.exit(65); }
      mkdirSync(path.join(args[args.indexOf("-derivedDataPath") + 1], "Build/Products/Debug-iphonesimulator/App.app"), { recursive: true });
      await wait(1500);
    }
  } else if (me === "xcrun" && args.includes("devices")) {
    console.log(JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-26-1": [{ udid: "PHONE", name: "iPhone 17", state: "Shutdown" }] } }));
  } else if (me === "plutil") console.log("com.example.app");
})();
