// When the Update button may move this folder forward, and when it must leave it alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fetchLatest, lastRun, localUpdate, runFile, whatBlocks } from "../server/update/check";
import { newer } from "../desktop/src/update";

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "pipe" }).toString();
const put = (dir: string, files: Record<string, string>) => Object.entries(files).forEach(([f, text]) => writeFileSync(path.join(dir, f), text));

/** `there` is GitHub, `here` is this computer's folder, one version behind. */
function behind(job: (here: string, there: string) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "atelier-update-"));
    const there = path.join(dir, "there");
    const here = path.join(dir, "here");
    try {
      mkdirSync(there);
      git(there, "init", "-q", "-b", "main");
      put(there, { "package.json": '{"version":"0.1.0"}', "notes.md": "a", ".gitignore": "mine.json\n" });
      git(there, "add", ".");
      git(there, "commit", "-qm", "one");
      execFileSync("git", ["clone", "-q", there, here]);
      assert.equal((await localUpdate(here)).available, false);
      put(there, { "package.json": '{"version":"0.2.0"}', "new file.md": "n", "mine.json": "theirs" });
      git(there, "add", "-f", ".");
      git(there, "commit", "-qm", "two");
      assert.equal(await fetchLatest(here), true);
      await job(here, there);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test("a newer version is found, and changes it doesn't touch don't stop it", behind(async (here) => {
  put(here, { "notes.md": "my notes", "other.md": "mine" });
  const found = await localUpdate(here);
  assert.equal(found.available, true);
  assert.equal(found.version, "0.2.0");
  assert.equal(await whatBlocks(here), null);
}));

test("it stops for a file changed on both sides, and for new files that are already here", behind(async (here) => {
  put(here, { "package.json": "{}", "new file.md": "mine", "mine.json": "ignored by git, still mine" });
  const why = await whatBlocks(here);
  for (const name of ["package.json", "new file.md", "mine.json"]) assert.ok(why?.includes(name), name);
}));

test("it stops for commits that aren't on GitHub", behind(async (here) => {
  put(here, { "notes.md": "b" });
  git(here, "commit", "-qam", "mine");
  assert.match((await whatBlocks(here)) ?? "", /commits/);
}));

test("another branch is never offered an update", behind(async (here) => {
  git(here, "checkout", "-qb", "work");
  assert.equal((await localUpdate(here)).available, false);
}));

test("an update whose program is gone counts as failed", behind(async (here) => {
  assert.equal(lastRun(here), null);
  mkdirSync(path.dirname(runFile(here)));
  const save = (pid: number) => writeFileSync(runFile(here), JSON.stringify({ id: "1", state: "running", message: "m", pid }));
  save(process.pid);
  assert.equal(lastRun(here)?.state, "running");
  save(2 ** 30);
  assert.equal(lastRun(here)?.state, "failed");
}));

test("the Mac app offers main when main has something it doesn't", () => {
  assert.equal(newer({ status: "ahead" }), true);
  assert.equal(newer({ status: "diverged" }), true);
  assert.equal(newer({ status: "identical" }), false);
  assert.equal(newer({ status: "behind" }), false);
  assert.equal(newer({}), false);
});
