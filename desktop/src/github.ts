/**
 * GitHub, through the tools already on this computer: `gh` keeps the sign-in
 * and `git` moves the files. Atelier never sees a password or a token.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import type { GitHubRepo, GitHubState, GitHubStatus, StepResult } from "../../core/desktop";
import type { Game } from "./games";
import { findTool, gitTool, runTool, stopTool, type Ran, type RunOptions } from "./tools";

const SEND_BRANCH = "atelier-art";
const NET_MS = 90_000;

export const validRepo = (repo: string) => /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/.test(repo) && !/\/\.{1,2}$/.test(repo);
export const repoOf = (url: string) => /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1] ?? null;

export class GitHub {
  private child: ChildProcess | null = null;
  private busy = false;

  private gh = () => findTool("gh", process.env.ATELIER_GH);

  /** git with the GitHub sign-in, for this one command. It never stops to ask for a password. */
  private git(dir: string | null, args: string[], o: RunOptions = {}): Promise<Ran> {
    const gh = this.gh();
    // Git runs this in its own shell, which reads a backslash as something else.
    const helper = gh?.replace(/\\/g, "/").replace(/'/g, "'\\''");
    const sign = helper ? ["-c", "credential.https://github.com.helper=", "-c", `credential.https://github.com.helper=!'${helper}' auth git-credential`] : [];
    return runTool(gitTool(), [...(dir ? ["-C", dir] : []), ...sign, ...args], { ...o, env: { GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes", LC_ALL: "C", ...o.env } });
  }

  private async one<T>(job: () => Promise<T>, otherwise: T): Promise<T> {
    if (this.busy) return otherwise;
    this.busy = true;
    try {
      return await job();
    } finally {
      this.busy = false;
      this.child = null;
    }
  }

  async status(): Promise<GitHubStatus> {
    const gh = this.gh();
    if (!gh) return { installed: false, signedIn: false };
    const { code, out, err } = await runTool(gh, ["auth", "status", "--hostname", "github.com"], { timeoutMs: 20_000 });
    return { installed: true, signedIn: code === 0, login: /account (\S+)/.exec(out + err)?.[1] };
  }

  /** The user signs in on github.com with a one-time code that `gh` makes. */
  signIn(onCode: (code: string) => void): Promise<StepResult> {
    return this.one(async () => {
      const gh = this.gh();
      if (!gh) return { ok: false, message: "GitHub's tool isn't installed on this computer." };
      const { code } = await runTool(gh, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--skip-ssh-key", "--web"], {
        timeoutMs: 15 * 60_000,
        env: { GH_BROWSER: process.platform === "win32" ? "cmd.exe /c rem" : "/usr/bin/true", GH_PROMPT_DISABLED: "1" },
        started: (c) => { this.child = c; },
        onLine: (line) => { const found = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(line)?.[1]; if (found) onCode(found); },
      });
      return code === 0 ? { ok: true, message: "" } : { ok: false, message: "You're not signed in yet. Try again when you're ready." };
    }, { ok: false, message: "GitHub is busy. Try again in a moment." });
  }

  stop(): void {
    stopTool(this.child);
  }

  async repos(): Promise<{ repos: GitHubRepo[]; error?: string }> {
    const gh = this.gh();
    if (!gh) return { repos: [], error: "GitHub's tool isn't installed on this computer." };
    const { code, out } = await runTool(gh, ["api", "user/repos?per_page=100&sort=pushed"], { timeoutMs: 30_000 });
    try {
      if (code !== 0) throw new Error();
      const rows = JSON.parse(out) as { full_name: string; private: boolean; language: string | null; pushed_at: string }[];
      return { repos: rows.map((r) => ({ name: r.full_name, private: r.private, language: r.language ?? "", updated: r.pushed_at })) };
    } catch {
      return { repos: [], error: "Atelier couldn't get your list from GitHub. Check your connection and try again." };
    }
  }

  /** Where games usually live on this computer. */
  static home(): string {
    return ["Projects", "Developer", "Code", "Documents"].map((d) => path.join(homedir(), d)).find((d) => existsSync(d)) ?? homedir();
  }

  async repoIn(dir: string): Promise<string | null> {
    return repoOf((await this.git(dir, ["config", "--get", "remote.origin.url"], { timeoutMs: 10_000 })).out);
  }

  /** Download a game into a folder of its own. One that is already there is used as it is. */
  download(repo: string, parent: string, say: (line: string) => void): Promise<StepResult & { root?: string }> {
    return this.one(async () => {
      const root = path.join(parent, repo.split("/")[1]);
      if (existsSync(root)) {
        if ((await this.repoIn(root))?.toLowerCase() === repo.toLowerCase()) return { ok: true, root, message: "It was already there, so Atelier is using that copy." };
        return { ok: false, message: `There's already something else called "${path.basename(root)}" in that folder. Choose another place.` };
      }
      say("Starting the download");
      const { code, err } = await this.git(null, ["clone", "--progress", `https://github.com/${repo}.git`, root], {
        timeoutMs: 30 * 60_000,
        started: (c) => { this.child = c; },
        onLine: (line) => { const m = /(Receiving objects|Updating files):\s+(\d+)%/.exec(line); if (m) say(`${m[1] === "Updating files" ? "Putting the files in place" : "Downloading"} ${m[2]}%`); },
      });
      if (code === 0) return { ok: true, root, message: "" };
      return { ok: false, message: this.why(err, "The download didn't finish. Check your connection and try again.") };
    }, { ok: false, message: "GitHub is busy. Try again in a moment." });
  }

  private why(err: string, otherwise: string): string {
    if (/could not read Username|Authentication failed|Permission denied|Repository not found|403/i.test(err)) return "GitHub didn't let Atelier in. Sign in again, or check that your account can open this game.";
    if (/Could not resolve host|unable to access|timed out/i.test(err)) return "Atelier couldn't reach GitHub. Check your connection.";
    return otherwise;
  }

  /** The branch on GitHub that this copy follows. */
  private async upstream(root: string): Promise<{ branch: string; ref: string | null }> {
    const out = async (...args: string[]) => { const r = await this.git(root, args, { timeoutMs: 10_000 }); return r.code === 0 ? r.out.trim() : ""; };
    const branch = await out("rev-parse", "--abbrev-ref", "HEAD");
    const set = await out("rev-parse", "--abbrev-ref", "@{u}");
    if (set.startsWith("origin/")) return { branch, ref: set };
    return { branch, ref: (await out("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`)) ? `origin/${branch}` : null };
  }

  /** Changes to files Git keeps, that nobody has committed. New files don't count. */
  private async unsaved(root: string): Promise<string[]> {
    const { out } = await this.git(root, ["status", "--porcelain", "--untracked-files=no"], { timeoutMs: 20_000 });
    return out.split("\n").filter(Boolean).map((l) => l.slice(3));
  }

  private async state(root: string, repo: string): Promise<GitHubState> {
    const { branch, ref } = await this.upstream(root);
    const unsaved = (await this.unsaved(root)).length;
    if (!ref) return { ok: true, repo, branch, behind: 0, ahead: 0, unsaved, message: `Your "${branch}" branch isn't on GitHub yet.` };
    const [ahead, behind] = (await this.git(root, ["rev-list", "--left-right", "--count", `HEAD...${ref}`], { timeoutMs: 20_000 })).out.trim().split(/\s+/).map(Number);
    return { ok: true, repo, branch, behind: behind || 0, ahead: ahead || 0, unsaved };
  }

  /** Ask GitHub what's new. Changes nothing in the game's files. */
  check(root: string): Promise<GitHubState> {
    const none = { ok: false, repo: "", branch: "", behind: 0, ahead: 0, unsaved: 0 };
    return this.one(async () => {
      const repo = await this.repoIn(root);
      if (!repo) return { ...none, message: "This game's folder isn't linked to GitHub. Put the game on GitHub first, then connect it here." };
      const { code, err } = await this.git(root, ["fetch", "--quiet", "origin"], { timeoutMs: NET_MS, started: (c) => { this.child = c; } });
      if (code !== 0) return { ...none, repo, message: this.why(err, "Atelier couldn't check GitHub. Try again in a moment.") };
      return this.state(root, repo);
    }, { ...none, message: "GitHub is busy. Try again in a moment." });
  }

  /** Only ever moves forward: with unsaved work, or work on both sides, it stops and says so. */
  getLatest(root: string): Promise<StepResult> {
    return this.one(async () => {
      const unsaved = await this.unsaved(root);
      if (unsaved.length) return { ok: false, message: `This game has changes that aren't committed (${unsaved.slice(0, 3).map((f) => path.basename(f)).join(", ")}${unsaved.length > 3 ? ` and ${unsaved.length - 3} more` : ""}). Commit them first, so nothing gets lost.` };
      const fetched = await this.git(root, ["fetch", "--quiet", "origin"], { timeoutMs: NET_MS });
      if (fetched.code !== 0) return { ok: false, message: this.why(fetched.err, "Atelier couldn't reach GitHub. Try again in a moment.") };
      const { ref } = await this.upstream(root);
      if (!ref) return { ok: false, message: "This branch isn't on GitHub yet, so there's nothing to get." };
      const { code } = await this.git(root, ["merge", "--ff-only", "--quiet", ref], { timeoutMs: NET_MS });
      return code === 0 ? { ok: true, message: "Your copy has the latest files." } : { ok: false, message: "Your copy and GitHub have both changed, so they need merging first. Nothing was touched. Claude Code or your Git app can merge them." };
    }, { ok: false, message: "GitHub is busy. Try again in a moment." });
  }

  /**
   * Put the art folder, and nothing else, on its own branch on GitHub. Built
   * beside the user's work: their branch, files and staged changes stay as they are.
   */
  send(game: Game, confirm: (files: number, branch: string, repo: string) => Promise<boolean>): Promise<StepResult & { cancelled?: boolean; url?: string }> {
    return this.one(async () => {
      const { root, art } = game;
      const repo = await this.repoIn(root);
      if (!repo) return { ok: false, message: "Connect this game to GitHub first." };
      if (!art) return { ok: false, message: "Atelier can't put art in this game by itself yet, so there's nothing to send." };
      const folder = path.relative(root, art).split(path.sep).join("/") || ".";
      const fetched = await this.git(root, ["fetch", "--quiet", "origin"], { timeoutMs: NET_MS });
      if (fetched.code !== 0) return { ok: false, message: this.why(fetched.err, "Atelier couldn't reach GitHub. Try again in a moment.") };
      const { ref } = await this.upstream(root);
      const base = ref ?? "origin/HEAD";
      const target = base === "origin/HEAD" ? (await this.git(root, ["rev-parse", "--abbrev-ref", "origin/HEAD"])).out.trim() : base;
      const sha = async (name: string) => { const r = await this.git(root, ["rev-parse", "--verify", "--quiet", `${name}^{commit}`]); return r.code === 0 ? r.out.trim() : ""; };
      const start = await sha(base);
      if (!start) return { ok: false, message: "This game has nothing on GitHub yet. Push it once, then send your art." };
      // Keep adding to the branch until it has been merged, then start again from the game.
      const earlier = await sha(`refs/remotes/origin/${SEND_BRANCH}`);
      const merged = !earlier || (await this.git(root, ["merge-base", "--is-ancestor", earlier, start])).code === 0;
      const parent = merged ? start : earlier;
      const tmp = mkdtempSync(path.join(tmpdir(), "atelier-send-"));
      const env = { GIT_INDEX_FILE: path.join(tmp, "index") };
      try {
        const made = await this.git(root, ["read-tree", parent], { env });
        const added = await this.git(root, ["add", "-A", "--", folder], { env });
        if (made.code !== 0 || added.code !== 0) return { ok: false, message: "Atelier couldn't gather the art files." };
        const files = (await this.git(root, ["diff", "--cached", "--name-only", parent], { env })).out.split("\n").filter(Boolean).length;
        if (!files) return { ok: false, message: merged ? "GitHub already has all of this art." : `Your art is already on the "${SEND_BRANCH}" branch.`, url: merged ? undefined : this.compare(repo, target) };
        if (!(await confirm(files, SEND_BRANCH, repo))) return { ok: false, cancelled: true, message: "" };
        const tree = (await this.git(root, ["write-tree"], { env })).out.trim();
        const commit = await this.git(root, ["commit-tree", tree, "-p", parent, "-m", "Update art from Atelier"]);
        if (commit.code !== 0) return { ok: false, message: "Git doesn't know your name yet. Set it up once in Git, then try again." };
        const pushed = await this.git(root, ["push", "--quiet", "origin", `${commit.out.trim()}:refs/heads/${SEND_BRANCH}`], { timeoutMs: NET_MS });
        if (pushed.code !== 0) return { ok: false, message: this.why(pushed.err, "GitHub didn't take the art. Get the latest, then try again.") };
        return { ok: true, message: `Sent ${files} ${files === 1 ? "file" : "files"} to the "${SEND_BRANCH}" branch. Your game doesn't change until you merge it.`, url: this.compare(repo, target) };
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }, { ok: false, message: "GitHub is busy. Try again in a moment." });
  }

  private compare(repo: string, base: string): string {
    return `https://github.com/${repo}/compare/${encodeURI(base.replace(/^origin\//, ""))}...${SEND_BRANCH}?expand=1`;
  }
}
