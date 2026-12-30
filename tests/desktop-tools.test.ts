// The Mac app's rules for folders, GitHub and Xcode, without starting the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Games, gameFiles } from "../desktop/src/games";
import { GitHub, repoOf, validRepo } from "../desktop/src/github";
import { findTool, toolEnv } from "../desktop/src/tools";
import { mayAsk } from "../server/agent/local";
import { readToken } from "../server/agent/store";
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
  symlinkSync(dir, path.join(game, "out"), "junction");
  gameFiles.mkdir(game, "Art/Atelier");
  gameFiles.write(game, "Art/Atelier/a.json", "{}");
  assert.equal(readFileSync(path.join(game, "Art/Atelier/a.json"), "utf8"), "{}");
  assert.equal(gameFiles.kind(game, "Art"), "folder");
  assert.equal(gameFiles.kind(game, "nope"), null);
  for (const at of ["../secret", "out/secret", "Art/../../secret", "Art\\..\\x"]) assert.throws(() => gameFiles.read(game, at), at);
  assert.throws(() => gameFiles.write(game, "out/new", "x"));
  for (const at of [".git/hooks/pre-commit", ".GIT/config", "sub/.git/config", ""]) assert.throws(() => gameFiles.write(game, at, "x"), at);
  // Other names Windows accepts for .git, and for a place outside.
  if (process.platform === "win32") for (const at of [".git./config", ".git /config", "GIT~1/config", "C:/x", "a.json:hidden"]) assert.throws(() => gameFiles.write(game, at, "x"), at);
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

test("a game comes from GitHub, gets the latest, and its art goes back on its own branch", inTemp(async (dir) => {
  // GitHub is a folder here: git is told to look there for this one address.
  const remote = path.join(dir, "remote/tester/brick-pop.git"), work = path.join(dir, "work"), parent = path.join(dir, "my games"), config = path.join(dir, "gitconfig");
  for (const d of [remote, work, parent]) mkdirSync(d, { recursive: true });
  const slashed = path.join(dir, "remote").split(path.sep).join("/");
  writeFileSync(config, `[url "file://${slashed.startsWith("/") ? "" : "/"}${slashed}/"]\n\tinsteadOf = https://github.com/\n[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n`);
  const before = { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL, ATELIER_GH: process.env.ATELIER_GH };
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: config, ATELIER_GH: path.join(dir, "no-gh") });
  try {
    const git = (at: string, ...args: string[]) => execFileSync("git", ["-C", at, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    git(remote, "init", "-q", "--bare");
    git(work, "clone", "-q", "https://github.com/tester/brick-pop.git", ".");
    const push = (text: string) => { writeFileSync(path.join(work, "Game.swift"), text); git(work, "add", "-A"); git(work, "commit", "-qm", "x"); git(work, "push", "-q", "origin", "main"); };
    push("one");
    const github = new GitHub();
    const got = await github.download("tester/brick-pop", parent, () => undefined);
    const root = path.join(parent, "brick-pop");
    assert.deepEqual(got, { ok: true, root, message: "" });
    assert.match((await github.download("tester/brick-pop", parent, () => undefined)).message, /already there/);
    assert.equal((await github.download("other/brick-pop", parent, () => undefined)).ok, false);
    push("two");
    assert.equal((await github.check(root)).behind, 1);
    assert.equal((await github.getLatest(root)).ok, true);
    assert.equal(readFileSync(path.join(root, "Game.swift"), "utf8"), "two");
    const art = path.join(root, "Art", "Atelier");
    mkdirSync(art, { recursive: true });
    writeFileSync(path.join(art, "a.json"), "{}");
    assert.equal((await github.send({ root, art }, async () => false)).cancelled, true);
    assert.equal((await github.send({ root, art }, async () => true)).ok, true);
    assert.equal(git(remote, "diff", "--name-only", "main", "atelier-art"), "Art/Atelier/a.json");
  } finally {
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}));

test("tools are found where this computer keeps them", () => {
  assert.ok(findTool("git"));
  assert.equal(findTool("no-such-tool-here"), null);
  assert.equal(Object.keys(toolEnv()).filter((k) => k.toUpperCase() === "PATH").length, 1);
});

test("the helper answers only Atelier on this computer, with the token", inTemp((dir) => {
  const url = new URL("http://127.0.0.1/local/github/status");
  const at = (host: string, origin?: string, authorization?: string) => mayAsk({ headers: { host, origin, authorization } }, url);
  const token = `Bearer ${readToken()}`;
  assert.ok(existsSync(dir));
  assert.equal(at("127.0.0.1:4319", "http://localhost:3000", token), true);
  assert.equal(at("127.0.0.1:4319", "http://localhost:3000", "Bearer wrong"), false);
  assert.equal(at("127.0.0.1:4319", "http://localhost:3000"), false);
  assert.equal(at("127.0.0.1:4319", "https://localhost.example.com", token), false);
  assert.equal(at("127.0.0.1:4319", undefined, token), false);
  assert.equal(at("example.com", "http://localhost:3000", token), false);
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
