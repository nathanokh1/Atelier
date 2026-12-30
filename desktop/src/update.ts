/**
 * The Mac app updating itself. It has no signed download to fetch, so it builds
 * the new version the way `npm run desktop:install` does, in a copy of its own:
 * the folder someone works in is never touched.
 */
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";
import type { StepResult } from "../../core/desktop";
import { findTool, runTool, toolEnv } from "./tools";

/** The commit this app was built from. Filled in by build.mjs. */
declare const __ATELIER_COMMIT__: string;
const REPO = "nathanokh1/Atelier";
const CHECK_MS = 15 * 60_000;

/** "ahead": main has everything in this build and more. "diverged": built from a branch, and main has moved on. */
export const newer = (compared: { status?: string }) => compared.status === "ahead" || compared.status === "diverged";

export class Updater {
  private busy = false;
  private last: { at: number; available: boolean; checked: boolean; version?: string } = { at: 0, available: false, checked: false };

  constructor(private readonly home: string, private readonly enabled: boolean, private readonly commit = __ATELIER_COMMIT__) {}

  async check(now = false): Promise<{ available: boolean; checked?: boolean; version?: string }> {
    if (!this.enabled || !this.commit) return { available: false };
    if (Date.now() - this.last.at < (now ? 5_000 : CHECK_MS)) return this.last;
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/compare/${this.commit}...main`, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return { ...this.last, checked: false };
      const available = newer((await res.json()) as { status?: string });
      const version = available ? await fetch(`https://raw.githubusercontent.com/${REPO}/main/package.json`, { signal: AbortSignal.timeout(20_000) }).then(async (r) => ((await r.json()) as { version?: string }).version).catch(() => undefined) : undefined;
      this.last = { at: Date.now(), available, checked: true, version };
      return this.last;
    } catch {
      /* Offline: ask again next time. */
    }
    return { ...this.last, checked: false };
  }

  /** On success the app is closed and opened again, so this only answers when it didn't work. */
  async install(): Promise<StepResult> {
    if (!this.enabled) return { ok: false, message: "This copy of Atelier can't update itself." };
    if (this.busy) return { ok: false, message: "Atelier is already updating." };
    if (!findTool("npm") || !findTool("git")) return { ok: false, message: "Updating needs Node and git on this Mac. Run scripts/mac.sh setup in your Atelier folder once, then try again." };
    this.busy = true;
    try {
      mkdirSync(this.home, { recursive: true });
      const source = path.join(this.home, "source");
      const env = { GIT_TERMINAL_PROMPT: "0" };
      const git = (...args: string[]) => runTool(findTool("git")!, args, { env, timeoutMs: 10 * 60_000 });
      const got = existsSync(path.join(source, ".git"))
        ? [await git("-C", source, "fetch", "--depth", "1", "origin", "main"), await git("-C", source, "reset", "--hard", "FETCH_HEAD")]
        : [await git("clone", "--depth", "1", "--branch", "main", `https://github.com/${REPO}.git`, source)];
      if (got.some((r) => r.code !== 0)) return { ok: false, message: "Atelier couldn't get the new version from GitHub. Check your connection and try again." };

      // Its own process with its own log: it outlives this app, which it closes when the new one is built.
      const log = path.join(this.home, "update.log");
      const out = openSync(log, "w");
      const child = spawn("/bin/bash", [path.join(source, "desktop/install.sh")], { detached: true, stdio: ["ignore", out, out], env: toolEnv({ ATELIER_UPDATE_PID: String(process.pid) }) });
      closeSync(out);
      const code = await new Promise<number>((resolve) => { child.once("error", () => resolve(1)); child.once("close", (c) => resolve(c ?? 1)); });
      return { ok: false, message: `The new version didn't build (code ${code}), so you still have the one you had. The details are in ${log}` };
    } finally {
      this.busy = false;
    }
  }
}
