/** Running the developer tools on this computer: git, gh, xcodebuild. */
import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const WINDOWS = process.platform === "win32";

/** Where Windows installers put git and gh, then everywhere the computer itself looks. */
function windowsDirs(): string[] {
  const { ProgramFiles = "C:\\Program Files", LOCALAPPDATA = path.join(homedir(), "AppData", "Local") } = process.env;
  return [
    path.join(ProgramFiles, "Git", "cmd"), path.join(ProgramFiles, "GitHub CLI"),
    path.join(LOCALAPPDATA, "Programs", "Git", "cmd"), path.join(LOCALAPPDATA, "Programs", "GitHub CLI"),
    path.join(LOCALAPPDATA, "Microsoft", "WinGet", "Links"), path.join(homedir(), "scoop", "shims"), path.join(homedir(), ".local", "bin"),
    ...(process.env.PATH ?? "").split(path.delimiter).filter((d) => path.isAbsolute(d)),
  ];
}

/** Apps opened from Finder get a bare PATH, without the places developer tools live. */
export const TOOL_DIRS = WINDOWS ? windowsDirs() : [path.join(homedir(), ".local/bin"), path.join(homedir(), ".claude/local"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

export function findTool(name: string, override?: string): string | null {
  const places = override ? [override] : TOOL_DIRS.map((d) => path.join(d, WINDOWS ? `${name}.exe` : name));
  return places.find((p) => {
    try {
      accessSync(p, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }) ?? null;
}

/** Apple's own git on a Mac; wherever it was installed on Windows. */
export const gitTool = (): string => (WINDOWS ? findTool("git", process.env.ATELIER_GIT) ?? "git.exe" : "/usr/bin/git");

export function toolEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Windows calls it "Path". Two spellings side by side would leave it to chance which one counts.
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PATH") delete env[key];
  return { ...env, PATH: [...new Set([...TOOL_DIRS, ...(process.env.PATH ?? "").split(path.delimiter)])].join(path.delimiter), ...extra };
}

export interface Ran {
  code: number;
  out: string;
  err: string;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  /** Each line as it arrives, from both streams. */
  onLine?: (line: string) => void;
  /** The process, so it can be stopped. */
  started?: (child: ChildProcess) => void;
}

/** Never throws: a program that can't start comes back with a code and its error. */
export function runTool(file: string, args: string[], o: RunOptions = {}): Promise<Ran> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd: o.cwd, env: toolEnv(o.env), detached: !WINDOWS, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    o.started?.(child);
    const timer = o.timeoutMs ? setTimeout(() => stopTool(child), o.timeoutMs) : undefined;
    const got = { out: "", err: "" };
    for (const [stream, key] of [[child.stdout, "out"], [child.stderr, "err"]] as const) {
      let rest = "";
      stream.setEncoding("utf8").on("data", (chunk: string) => {
        got[key] = (got[key] + chunk).slice(-4_000_000);
        if (!o.onLine) return;
        // Progress lines end in a carriage return.
        const lines = (rest + chunk).split(/[\r\n]+/);
        rest = lines.pop()!;
        lines.filter(Boolean).forEach(o.onLine);
      });
      stream.once("end", () => { if (rest) o.onLine?.(rest); });
    }
    let done = false;
    const end = (code: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, out: got.out, err: got.err });
    };
    child.once("error", (e) => { got.err += e.message; end(127); });
    child.once("close", (code) => end(code ?? 1));
  });
}

/** It and everything it started. */
export function stopTool(child: ChildProcess | null): void {
  if (!child?.pid || child.exitCode !== null) return;
  if (WINDOWS) {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }).once("error", () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill();
  }
}
