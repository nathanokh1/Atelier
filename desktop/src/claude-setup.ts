/**
 * Runs the user's own Claude Code on a game to connect it to Atelier.
 *
 * It edits someone's code, so: a person confirms the exact folder in a native
 * dialog, the work happens on its own Git branch from a clean start, and Claude
 * can only touch that folder and run build and test commands.
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { guidePrompt } from "../../core/assist/requests";
import { inAppSetupPrompt, developerInstructions } from "../../core/game/developer-step";
import { HANDSHAKE_FILE } from "../../core/game/handshake";
import type { SetupResult, StepResult } from "../../core/desktop";
import { findTool, toolEnv } from "./tools";

const run = promisify(execFile);
const BRANCH = "atelier-setup";
const TIME_LIMIT_MS = 45 * 60_000;

const READ_ONLY = "Read,Glob,Grep";
const TOOLS = "Read,Edit,Write,Glob,Grep,Bash";
const ALLOWED = "Read,Edit,Write,Glob,Grep,Bash(swift build *),Bash(swift build),Bash(swift test *),Bash(swift test),Bash(swift run *),Bash(swift package *),Bash(xcodebuild *),Bash(xcrun simctl list *)";

export const findClaude = () => findTool("claude", process.env.ATELIER_CLAUDE);

function env(): NodeJS.ProcessEnv {
  const out = toolEnv();
  // Use the user's Claude sign-in, never a key that happens to be around, and don't look like a nested session.
  for (const k of Object.keys(out)) if (k === "ANTHROPIC_API_KEY" || k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_")) delete out[k];
  return out;
}

interface StreamEvent {
  type: string;
  is_error?: boolean;
  result?: string;
  message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] | string };
}

/** One tool call as a line a non-developer can follow. */
export function describe(name: string, input: Record<string, unknown>): string | null {
  const file = path.basename(String(input.file_path ?? ""));
  if (name === "Read") return `Reading ${file}`;
  if (name === "Edit") return `Changing ${file}`;
  if (name === "Write") return `Writing ${file}`;
  if (name === "Glob" || name === "Grep") return "Looking through your game's files";
  if (name === "Bash") {
    const command = String(input.command ?? "");
    if (/\btest\b/.test(command)) return "Running your game's tests";
    if (/simctl|-list|-showdestinations/.test(command)) return "Checking your developer tools";
    if (/\bpackage\b|resolvePackage/.test(command)) return "Adding AtelierKit";
    return "Building your game";
  }
  return null;
}

export class ClaudeSetup {
  private child: ChildProcess | null = null;
  private busy = false;
  private stopped = false;

  constructor(private confirm: (dir: string, branch: string) => Promise<boolean>) {}

  stop(): void {
    this.stopped = true;
    const pid = this.child?.pid;
    if (!pid) return;
    try {
      process.kill(-pid, "SIGTERM"); // the builds it started, too
    } catch {
      this.child?.kill();
    }
  }

  async start(dir: string, game: string, folder: string, say: (line: string) => void): Promise<SetupResult> {
    if (this.busy) return { ok: false, message: "Claude Code is already setting up a game." };
    this.busy = true;
    this.stopped = false;
    try {
      return await this.work(dir, game, folder, say);
    } catch (err) {
      return { ok: false, message: `Setup stopped: ${(err as Error).message}` };
    } finally {
      this.busy = false;
      this.child = null;
    }
  }

  /** Reads the game and answers with its guide. Its only tools are for reading, so it can't change a file. */
  async guide(dir: string, say: (line: string) => void): Promise<StepResult> {
    const claude = findClaude();
    if (!claude) return { ok: false, message: "Claude Code isn't installed on this computer." };
    if (this.busy) return { ok: false, message: "Claude Code is already working on a game." };
    this.busy = true;
    this.stopped = false;
    try {
      const { message, failed } = await this.runClaude(claude, dir, guidePrompt(path.basename(dir), null), say, READ_ONLY, READ_ONLY);
      return this.stopped ? { ok: false, message: "Stopped." } : { ok: !failed, message: message || "Claude Code stopped before it finished." };
    } finally {
      this.busy = false;
      this.child = null;
    }
  }

  private async work(dir: string, game: string, folder: string, say: (line: string) => void): Promise<SetupResult> {
    const claude = findClaude();
    if (!claude) return { ok: false, message: "Claude Code isn't installed on this computer." };
    const art = path.resolve(dir, folder);
    if (!art.startsWith(dir + path.sep)) return { ok: false, message: "The art folder has to be inside the game's folder." };
    const git = async (...args: string[]) => (await run("git", ["-C", dir, ...args], { env: env() })).stdout.trim();

    const now = await git("rev-parse", "--abbrev-ref", "HEAD").catch(() => null);
    if (!now) return { ok: false, message: "This game isn't saved in Git yet, so changes couldn't be undone. Make a first commit, then try again." };
    const again = now.startsWith(BRANCH);
    if (!again && (await git("status", "--porcelain"))) return { ok: false, message: "This game has changes that aren't committed. Commit them first, so Claude's changes stay separate from yours." };

    let branch = now;
    if (!again) {
      const taken = new Set((await git("branch", "--format=%(refname:short)")).split("\n"));
      branch = BRANCH;
      for (let n = 2; taken.has(branch); n++) branch = `${BRANCH}-${n}`;
    }
    if (!(await this.confirm(dir, branch))) return { ok: false, cancelled: true, message: "" };
    if (!again) await git("switch", "-c", branch);
    const from = again ? undefined : now;

    mkdirSync(art, { recursive: true });
    writeFileSync(path.join(art, "ATELIER.md"), developerInstructions({ game, folder }));
    say("Starting Claude Code");
    const { message, failed } = await this.runClaude(claude, dir, inAppSetupPrompt(game, folder), say, TOOLS, ALLOWED);

    // The branch began clean, so everything new is from this run.
    let saved = true;
    try {
      await git("add", "-A", "--", ".", ":(exclude,glob)**/.build/**", ":(exclude,glob)**/DerivedData/**");
      if (await git("diff", "--cached", "--name-only")) {
        say("Saving the changes to their own branch");
        await git("commit", "-m", `Connect ${game} to Atelier`);
      }
    } catch {
      saved = false;
    }
    const where = saved ? "" : ` The changes on "${branch}" aren't committed yet.`;
    if (this.stopped) return { ok: false, branch, from, message: `Stopped. Anything Claude had done is on the "${branch}" branch.${where}` };
    if (failed) return { ok: false, branch, from, message: (message || "Claude Code stopped before it finished.") + where };
    if (!existsSync(path.join(art, HANDSHAKE_FILE))) return { ok: false, branch, from, message: `Claude finished, but the game didn't write its sprite list. ${message}${where}` };
    return { ok: true, branch, from, message: message + where };
  }

  private runClaude(claude: string, cwd: string, prompt: string, say: (line: string) => void, tools: string, allowed: string): Promise<{ message: string; failed: boolean }> {
    return new Promise((resolve) => {
      const child = spawn(claude, ["-p", prompt, "--restricted", "--strict-mcp-config", "--tools", tools, "--allowedTools", allowed, "--permission-mode", "dontAsk", "--permission-prompts", "none", "--model", "sonnet", "--output-format", "stream-json", "--verbose"], { cwd, env: env(), detached: true, stdio: ["ignore", "pipe", "pipe"] });
      this.child = child;
      if (this.stopped) this.stop();
      const limit = setTimeout(() => this.stop(), TIME_LIMIT_MS);
      let buffer = "", errors = "", message = "", finished = false, failed = true;
      child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          let event: StreamEvent;
          try {
            event = JSON.parse(line) as StreamEvent;
          } catch {
            continue;
          }
          if (event.type === "assistant" && Array.isArray(event.message?.content)) {
            for (const c of event.message.content) {
              const text = c.type === "tool_use" && c.name ? describe(c.name, c.input ?? {}) : null;
              if (text) say(text);
            }
          } else if (event.type === "result") {
            finished = true;
            failed = Boolean(event.is_error);
            message = event.result ?? "";
          }
        }
      });
      child.stderr!.setEncoding("utf8").on("data", (chunk: string) => { errors = (errors + chunk).slice(-600); });
      const end = () => {
        clearTimeout(limit);
        if (/\/login|not logged in/i.test(message + errors)) message = "Claude Code isn't signed in on this computer. Open Terminal, run claude, sign in, then try again.";
        resolve({ message: message || errors.trim(), failed: failed || !finished });
      };
      child.once("error", (err) => { errors = err.message; end(); });
      child.once("close", end);
    });
  }
}
