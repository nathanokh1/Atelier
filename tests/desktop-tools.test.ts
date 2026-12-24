// The Mac app's rules for folders, GitHub and Xcode, without starting the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Games, gameFiles } from "../desktop/src/games";
import { repoOf, validRepo } from "../desktop/src/github";
import { findXcode, pickDevice, pickScheme } from "../desktop/src/preview";

function inTemp(job: (dir: string) => void | Promise<void>) {
  return async () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "atelier-tools-")));
    try {
      await job(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test("a page reaches a game's own files and nothing else", inTemp((dir) => {
  const game = path.join(dir, "game");
  mkdirSync(path.join(game, ".git/hooks"), { recursive: true });
  writeFileSync(path.join(dir, "secret"), "s");
  symlinkSync(dir, path.join(game, "out"));
  gameFiles.mkdir(game, "Art/Atelier");
  gameFiles.write(game, "Art/Atelier/a.json", "{}");
  assert.equal(readFileSync(path.join(game, "Art/Atelier/a.json"), "utf8"), "{}");
  assert.equal(gameFiles.kind(game, "Art"), "folder");
  assert.equal(gameFiles.kind(game, "nope"), null);
  for (const at of ["../secret", "out/secret", "Art/../../secret", "Art\\..\\x"]) assert.throws(() => gameFiles.read(game, at), at);
  assert.throws(() => gameFiles.write(game, "out/new", "x"));
  for (const at of [".git/hooks/pre-commit", ".GIT/config", "sub/.git/config", ""]) assert.throws(() => gameFiles.write(game, at, "x"), at);
  assert.throws(() => gameFiles.remove(game, ""));
  assert.ok(existsSync(game));
}));

test("a game is remembered by its Git folder, and forgotten when it's gone", inTemp(async (dir) => {
  const game = path.join(dir, "bap"), file = path.join(dir, "games.json");
  mkdirSync(path.join(game, "Bap/Art/Atelier"), { recursive: true });
  execFileSync("git", ["-C", game, "init", "-q"]);
  await new Games(file).remember("p1", path.join(game, "Bap"), "Art/Atelier");
  assert.deepEqual(new Games(file).get("p1"), { root: game, art: path.join(game, "Bap/Art/Atelier") });
  assert.equal(new Games(file).get("constructor"), null);
  rmSync(game, { recursive: true });
  assert.equal(new Games(file).get("p1"), null);
}));

test("GitHub names are checked before they reach a command", () => {
  assert.equal(repoOf("https://github.com/you/bap.git\n"), "you/bap");
  assert.equal(repoOf("git@github.com:you/bap.git"), "you/bap");
  assert.equal(repoOf("https://example.com/you/bap"), null);
  assert.ok(validRepo("you/bap.game"));
  for (const bad of ["--upload-pack=x/y", "you/..", "you", "you/b ap", "you/bap/x", "../x"]) assert.equal(validRepo(bad), false, bad);
});

test("live preview finds the app, not its packages or tests", inTemp((dir) => {
  mkdirSync(path.join(dir, "node_modules/x/X.xcodeproj"), { recursive: true });
  mkdirSync(path.join(dir, "Bap/Bap.xcodeproj/project.xcworkspace"), { recursive: true });
  assert.deepEqual(findXcode(dir), { file: path.join(dir, "Bap/Bap.xcodeproj"), flag: "-project" });
  assert.equal(pickScheme(["AtelierKit", "BapTests", "Bap"], "bap"), "Bap");
  assert.equal(pickScheme(["OnlyTests"], "Bap"), null);
  const d = (name: string, state = "Shutdown") => ({ udid: name, name, state });
  const list = { "com.apple.CoreSimulator.SimRuntime.iOS-9-3": [d("iPhone 6")], "com.apple.CoreSimulator.SimRuntime.iOS-26-1": [d("iPad Air"), d("iPhone 17 Pro"), d("iPhone 17")], "com.apple.CoreSimulator.SimRuntime.tvOS-26-1": [d("Apple TV", "Booted")] };
  assert.equal(pickDevice(list)?.name, "iPhone 17");
  assert.equal(pickDevice({ ...list, "com.apple.CoreSimulator.SimRuntime.iOS-18-0": [d("iPhone 15", "Booted")] })?.name, "iPhone 15");
  assert.equal(pickDevice({}), null);
}));
