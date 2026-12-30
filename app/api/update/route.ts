import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import type { UpdateStatus } from "@/core/update";
import { fetchLatest, lastRun, localUpdate, runFile, whatBlocks } from "@/server/update/check";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHECK_MS = 10 * 60_000;
let checked = 0;
let checking: Promise<boolean> | null = null;

const here = (host: string | null) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? "");
const off = process.env.ATELIER_UPDATES === "off";

export async function GET(req: NextRequest) {
  if (!here(req.headers.get("host"))) {
    return NextResponse.json({ kind: "site", available: false, checked: true, commit: process.env.ATELIER_COMMIT || undefined } satisfies UpdateStatus);
  }
  const root = process.cwd();
  if (off) return NextResponse.json({ kind: "local", available: false } satisfies UpdateStatus);
  const run = lastRun(root);
  // While one runs, the page only needs to know how it's going.
  if (run?.state === "running") return NextResponse.json({ kind: "local", available: false, run } satisfies UpdateStatus);
  // `now`: someone pressed the version to look again.
  let reached = true;
  if (Date.now() - checked > (req.nextUrl.searchParams.has("now") ? 5_000 : CHECK_MS)) {
    checking ??= fetchLatest(root).finally(() => { checking = null; });
    reached = await checking;
    if (reached) checked = Date.now();
  }
  const { available, follows, version } = await localUpdate(root);
  return NextResponse.json({ kind: "local", available, checked: reached && follows, version, run } satisfies UpdateStatus);
}

export async function POST(req: NextRequest) {
  const host = req.headers.get("host");
  // Only Atelier's own page, on this computer: another site must not be able to press the button.
  if (!here(host) || req.headers.get("origin") !== `http://${host}`) {
    return NextResponse.json({ error: "Atelier can only be updated from its own page on this computer." }, { status: 403 });
  }
  if (off) return NextResponse.json({ error: "Updates are turned off here." }, { status: 409 });
  const root = process.cwd();
  const running = lastRun(root);
  if (running?.state === "running") return NextResponse.json({ id: running.id });
  if (!(await fetchLatest(root))) return NextResponse.json({ error: "Atelier couldn't reach GitHub. Check your connection and try again." }, { status: 502 });
  checked = Date.now();
  const update = await localUpdate(root);
  if (!update.available) return NextResponse.json({ error: "Atelier is already up to date." }, { status: 409 });
  const blocked = await whatBlocks(root);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });

  const dev = process.env.NODE_ENV !== "production";
  const flag = process.argv.findIndex((a) => a === "-H" || a === "--hostname");
  const job = {
    id: crypto.randomUUID(),
    from: update.from,
    to: update.to,
    port: Number(new URL(`http://${host}`).port || 80),
    host: flag > 0 ? process.argv[flag + 1] : "",
    dev,
    // `next dev` runs the server in a child and waits beside it.
    pids: dev ? [process.pid, process.ppid] : [process.pid],
  };
  const child = spawn(process.execPath, [path.join(root, "scripts", "update.mjs"), JSON.stringify(job)], { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  mkdirSync(path.dirname(runFile(root)), { recursive: true });
  writeFileSync(runFile(root), JSON.stringify({ id: job.id, state: "running", message: "Getting the new version", pid: child.pid }));
  return NextResponse.json({ id: job.id });
}
