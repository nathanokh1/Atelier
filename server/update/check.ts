/**
 * Is there a newer Atelier on GitHub, and can this folder take it safely?
 * Nothing here changes the folder: scripts/update.mjs does the update.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { UpdateRun } from "../../core/update";

const LATEST = "refs/remotes/origin/main";

export const runFile = (root: string) => path.join(root, ".atelier-agent", "update.json");

function git(root: string, args: string[], timeout = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", root, ...args], { timeout, windowsHide: true, maxBuffer: 64_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C" } }, (error, out) => (error ? reject(error) : resolve(out)));
  });
}
const list = (out: string) => out.split("\0").filter(Boolean);

/** Asks GitHub. False when it can't be reached. */
export async function fetchLatest(root: string): Promise<boolean> {
  return git(root, ["fetch", "--quiet", "origin", `+refs/heads/main:${LATEST}`]).then(() => true, () => false);
}

export interface LocalUpdate {
  available: boolean;
  /** On the main branch, so it can be compared at all. */
  follows: boolean;
  version?: string;
  from: string;
  to: string;
}

/** Only on the main branch: a copy on another branch is being worked on. */
export async function localUpdate(root: string): Promise<LocalUpdate> {
  const none = { available: false, follows: false, from: "", to: "" };
  try {
    if ((await git(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim() !== "main") return none;
    const [from, to, behind] = await Promise.all([
      git(root, ["rev-parse", "HEAD"]),
      git(root, ["rev-parse", LATEST]),
      git(root, ["rev-list", "--count", `HEAD..${LATEST}`]),
    ]);
    if (!Number(behind)) return { ...none, follows: true };
    const pkg = JSON.parse(await git(root, ["show", `${LATEST}:package.json`])) as { version?: string };
    return { available: true, follows: true, version: pkg.version, from: from.trim(), to: to.trim() };
  } catch {
    return none;
  }
}

/** Why the update would touch someone's own work, or null when it won't. */
export async function whatBlocks(root: string): Promise<string | null> {
  if (Number(await git(root, ["rev-list", "--count", `${LATEST}..HEAD`]))) {
    return "This Atelier folder has commits that aren't on GitHub, so nothing was changed. Send them to GitHub first, then update.";
  }
  const incoming = list(await git(root, ["diff", "--name-only", "--no-renames", "-z", "HEAD", LATEST]));
  const added = list(await git(root, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", "HEAD", LATEST]));
  const changed = new Set(list(await git(root, ["diff", "--name-only", "--no-renames", "-z", "HEAD"])));
  // A new file in the update may already be here, even one git ignores: git would write over that without a word.
  const mine = new Set([...incoming.filter((f) => changed.has(f)), ...added.filter((f) => existsSync(path.join(root, f)))]);
  if (!mine.size) return null;
  const names = [...mine];
  const shown = names.slice(0, 4).join(", ") + (names.length > 4 ? ` and ${names.length - 4} more` : "");
  return `The update changes files you've also changed, so nothing was updated: ${shown}. Save your version somewhere else or commit it, then update again.`;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The last update. One whose program is gone, such as after a restart of the computer, has failed. */
export function lastRun(root: string): UpdateRun | null {
  try {
    const { pid, ...run } = JSON.parse(readFileSync(runFile(root), "utf8")) as UpdateRun & { pid: number };
    if (run.state === "running" && !alive(pid)) return { ...run, state: "failed", message: "The update stopped before it finished. Try it again." };
    return run;
  } catch {
    return null;
  }
}
