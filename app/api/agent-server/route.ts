import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  if (!host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
    return NextResponse.json({ error: "The agent server stays on this computer." }, { status: 403 });
  }
  try {
    const health = await fetch("http://127.0.0.1:4319/health");
    if (health.ok) return NextResponse.json({ ok: true, already: true });
  } catch {
    /* Start it below. */
  }
  const require = createRequire(import.meta.url);
  const tsx = require.resolve("tsx/cli");
  const child = spawn(process.execPath, [tsx, "server/agent/index.ts"], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return NextResponse.json({ ok: true, started: true });
}
