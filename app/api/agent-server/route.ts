import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  if (!host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
    return NextResponse.json({ error: "The agent server stays on this computer." }, { status: 403 });
  }
  try {
    const health = await fetch(`http://127.0.0.1:${process.env.ATELIER_AGENT_PORT ?? 4319}/health`);
    if (health.ok) return NextResponse.json({ ok: true, already: true });
  } catch {
    /* Start it below. */
  }
  // Found on disk at run time, not bundled: tsx and esbuild can't go through webpack.
  if (!existsSync(path.join(process.cwd(), "node_modules", "tsx"))) {
    return NextResponse.json({ error: "Run npm install first (tsx is missing)." }, { status: 500 });
  }
  // Not through tsx's own command: it starts a second node, and Windows gives that one an empty window.
  const child = spawn(process.execPath, ["--import", "tsx", "server/agent/index.ts"], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return NextResponse.json({ ok: true, started: true });
}
