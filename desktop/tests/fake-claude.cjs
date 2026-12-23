#!/usr/bin/env node
// Stands in for Claude Code. FAKE_CLAUDE picks how it goes: done, slow or signed-out.
const { appendFileSync, copyFileSync } = require("node:fs");
const path = require("node:path");
const say = (event) => console.log(JSON.stringify(event));
const tool = (name, input) => say({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  if (process.env.FAKE_CLAUDE === "signed-out") {
    say({ type: "result", is_error: true, result: "Not logged in · Please run /login" });
    process.exit(1);
  }
  tool("Read", { file_path: path.resolve("Art/Atelier/ATELIER.md") });
  await wait(400);
  tool("Edit", { file_path: path.resolve("Game.swift") });
  appendFileSync("Game.swift", "// uses Atelier\n");
  await wait(400);
  tool("Bash", { command: "swift test" });
  if (process.env.FAKE_CLAUDE === "slow") await wait(60_000);
  copyFileSync(path.join(__dirname, "../../public/learn/demo-game/atelier-handshake.json"), "Art/Atelier/atelier-handshake.json");
  await wait(4000); // still checking its work: Atelier must not connect yet
  say({ type: "result", is_error: false, result: "I added **AtelierKit** and the tests passed." });
})();
