/**
 * Updates this Atelier folder and starts it again. The Update button runs it
 * apart from the web server, because the server has to stop for it.
 *
 *   node scripts/update.mjs '{"id","from","to","port","host","dev","pids"}'
 *
 * Your own changes stay: git only moves forward when it doesn't touch them. If
 * anything fails, the version that was here comes back. Log: .atelier-agent/update.log
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { id, from, to, port, host, dev, pids } = JSON.parse(process.argv[2]);
const own = path.join(root, ".atelier-agent");
const log = path.join(own, "update.log");
const built = path.join(root, ".next");
const kept = path.join(own, "previous-build");
const url = `http://${host || "localhost"}:${port}`;
const agent = `http://127.0.0.1:${process.env.ATELIER_AGENT_PORT ?? 4319}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The web server's own settings: with them npm would skip packages the build needs.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NODE_ENV|NODE_OPTIONS|PORT|TURBOPACK|__?NEXT_|NEXT_|npm_)/i.test(k)));

mkdirSync(own, { recursive: true });
writeFileSync(log, `${new Date().toISOString()} ${from} -> ${to}\n`);

function say(state, message) {
  const file = path.join(own, "update.json");
  writeFileSync(`${file}.new`, JSON.stringify({ id, state, message, pid: process.pid }));
  renameSync(`${file}.new`, file);
  appendFileSync(log, `[${state}] ${message}\n`);
}

function run(file, args, shell = false) {
  const out = openSync(log, "a");
  const { status, error } = spawnSync(file, args, { cwd: root, env, shell, windowsHide: true, stdio: ["ignore", out, out] });
  closeSync(out);
  if (error || status !== 0) throw new Error(`${file} ${args.join(" ")} failed (${error?.message ?? status})`);
}
const git = (...args) => run("git", args);
// npm is a .cmd file on Windows, which only starts through a shell.
const packages = () => run("npm", ["ci", "--no-audit", "--no-fund", "--prefer-offline"], process.platform === "win32");
const next = (...args) => [path.join(root, "node_modules/next/dist/bin/next"), ...args];

/** Windows keeps files locked for a moment after a program ends. */
async function patiently(job) {
  for (let i = 0; ; i++) {
    try {
      return job();
    } catch (error) {
      if (i === 20) throw error;
      await sleep(500);
    }
  }
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function stop(pid) {
  if (!pid || !alive(pid)) return;
  process.kill(pid, "SIGTERM");
  for (let i = 0; i < 40 && alive(pid); i++) await sleep(250);
  if (alive(pid)) process.kill(pid, "SIGKILL");
}

async function answers(at, tries) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(at, { signal: AbortSignal.timeout(20_000) });
      if (res.status < 500) return res;
    } catch {
      /* Not up yet. */
    }
    await sleep(500);
  }
  return null;
}

async function start() {
  const out = openSync(path.join(own, "server.log"), "a");
  const child = spawn(process.execPath, next(dev ? "dev" : "start", "-p", String(port), ...(host ? ["-H", host] : [])), { cwd: root, env, detached: true, windowsHide: true, stdio: ["ignore", out, out] });
  child.on("error", () => {});
  child.unref();
  closeSync(out);
  // So `scripts/mac.sh stop` finds the new one.
  const pidFile = path.join(homedir(), "Library/Logs/Atelier/atelier.pid");
  if (existsSync(pidFile)) writeFileSync(pidFile, String(child.pid));
  if (!(await answers(`${url}/api/update`, 120))) {
    await stop(child.pid);
    throw new Error("The server did not start.");
  }
}

const lockChanged = spawnSync("git", ["diff", "--quiet", from, to, "--", "package-lock.json"], { cwd: root, windowsHide: true }).status !== 0;
let agentPid = 0;
let moved = false;
let stopped = false;
let keptBuild = false;
try {
  say("running", "Getting the new version");
  git("merge", "--ff-only", to);
  moved = true;

  const health = await fetch(`${agent}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null);
  agentPid = Number(health?.pid) || 0;
  say("running", "Installing it");
  stopped = true;
  for (const pid of [...pids, agentPid]) await stop(pid);

  if (lockChanged) await patiently(packages);
  if (!dev) {
    rmSync(kept, { recursive: true, force: true });
    if (existsSync(built)) {
      await patiently(() => renameSync(built, kept));
      keptBuild = true;
      if (existsSync(path.join(kept, "cache"))) cpSync(path.join(kept, "cache"), path.join(built, "cache"), { recursive: true });
    }
    run(process.execPath, next("build"));
  }
  await start();
  if (agentPid) await fetch(`${url}/api/agent-server`, { method: "POST" }).catch(() => null);
  say("done", "Atelier is up to date.");
} catch (error) {
  appendFileSync(log, `${error?.stack ?? error}\n`);
  let back = true;
  try {
    // --keep leaves your own changes alone, and stops rather than lose one.
    if (moved) git("reset", "--keep", from);
    if (stopped) {
      if (lockChanged) await patiently(packages);
      if (keptBuild) {
        await patiently(() => rmSync(built, { recursive: true, force: true }));
        await patiently(() => renameSync(kept, built));
      }
      await start();
      if (agentPid) await fetch(`${url}/api/agent-server`, { method: "POST" }).catch(() => null);
    }
  } catch (again) {
    back = false;
    appendFileSync(log, `${again?.stack ?? again}\n`);
  }
  say("failed", back ? "The update didn't work, so you're still on the version you had. Your work is safe." : "The update didn't work and Atelier couldn't start again. Your work is safe.");
}
