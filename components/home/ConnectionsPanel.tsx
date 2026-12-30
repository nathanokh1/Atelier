"use client";

import { useEffect, useState } from "react";
import { agentUrl } from "@/core/desktop";
import Link from "next/link";
import { loadProjects, type SpriteProject } from "@/state/projects";
import { studioPath } from "@/state/studio";


interface Permissions {
  createSlots: boolean;
  agentDraw: boolean;
  atelierDraw: boolean;
}

interface ReviewItem {
  id: string;
  source: string;
  projectId: string;
  projectName: string;
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: "still" | "animation" | "upgrade" | "state" | "slices";
  prompt: string;
  grid?: number[][];
  palette?: string[];
  note: string;
}

export function ConnectionsPanel() {
  const [copied, setCopied] = useState("");
  const [running, setRunning] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [token, setToken] = useState("");
  const [permissions, setPermissions] = useState<Permissions>({ createSlots: true, agentDraw: true, atelierDraw: false });
  const [inbox, setInbox] = useState<ReviewItem[]>([]);
  const [client, setClient] = useState<"grok" | "claude-code" | "claude" | "chatgpt">("grok");
  const [message, setMessage] = useState("");
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  useEffect(() => setProjects(loadProjects()), []);

  const refresh = async () => {
    try {
      const healthRes = await fetch(`${agentUrl()}/health`);
      if (!healthRes.ok) {
        setRunning(false);
        return;
      }
      const health = (await healthRes.json()) as { enabled: boolean; token: string; permissions: Permissions };
      setRunning(true);
      setEnabled(health.enabled);
      setToken(health.token);
      setPermissions(health.permissions);
      const reviewRes = await fetch(`${agentUrl()}/review`);
      const review = (await reviewRes.json()) as { inbox: ReviewItem[] };
      setInbox(review.inbox ?? []);
    } catch {
      setRunning(false);
    }
  };

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(id);
  }, []);

  const start = async () => {
    setMessage("Starting…");
    await fetch("/api/agent-server", { method: "POST" });
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        const res = await fetch(`${agentUrl()}/health`);
        if (res.ok) {
          setMessage("");
          await refresh();
          return;
        }
      } catch {
        /* still booting */
      }
    }
    setMessage("The agent server did not start. Leave the Atelier dev server running and try again.");
  };

  const control = async (patch: { enabled?: boolean; permissions?: Partial<Permissions> }) => {
    await fetch(`${agentUrl()}/control`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    await refresh();
  };

  const snippet = token ? setupSnippet(client, token) : "Start the server to get the setup snippet.";

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[1.2fr_1fr]">
      <section className="rounded-2xl border border-panel-border bg-panel p-4">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold">Agents</h1>
          <span className="text-xs text-ink-faint">{running && enabled ? "Running" : running ? "Stopped" : "Not running"}</span>
          {running ? (
            <button type="button" className="ml-auto rounded border border-panel-border px-3 py-1 text-sm" onClick={() => void control({ enabled: !enabled })}>{enabled ? "Stop" : "Start"}</button>
          ) : (
            <button type="button" className="ml-auto rounded bg-[#ffb38a] px-3 py-1 text-sm font-semibold text-black" onClick={() => void start()}>Start</button>
          )}
        </div>
        <p className="mt-2 text-sm text-ink-dim">Grok Build, Claude Code, the Claude desktop app, and the ChatGPT desktop app can ask Atelier for sprites while you work in a game. The websites for Claude and ChatGPT cannot see this computer. Atelier has to be open here so the projects stay in sync.</p>
        <p className="mt-2 text-sm text-ink-dim">The server listens on this computer only, at <span className="font-mono">{agentUrl().replace("http://", "")}</span>. It cannot export, and it cannot change a sprite marked Ready.</p>
        {message && <p className="mt-2 text-sm text-amber-200">{message}</p>}
        <fieldset className="mt-4 space-y-2 text-sm">
          <legend className="text-xs text-ink-faint">What agents may do</legend>
          <label className="flex items-center gap-2"><input type="checkbox" checked={permissions.createSlots} disabled={!running} onChange={(e) => void control({ permissions: { createSlots: e.target.checked } })} /> Create planned slots</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={permissions.agentDraw} disabled={!running} onChange={(e) => void control({ permissions: { agentDraw: e.target.checked } })} /> Draw with the agent’s own model</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={permissions.atelierDraw} disabled={!running} onChange={(e) => void control({ permissions: { atelierDraw: e.target.checked } })} /> Draw with Atelier’s key</label>
        </fieldset>
        <p className="mt-3 text-xs text-ink-faint">Drawing with Atelier’s key spends the monthly cap. The key is held in memory on this computer while that box is on, and it is not written to a file.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {([
            ["grok", "Grok Build"],
            ["claude-code", "Claude Code"],
            ["claude", "Claude"],
            ["chatgpt", "ChatGPT"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" className={`rounded-full px-3 py-1 text-xs ${client === id ? "bg-[#ffb38a] text-black" : "border border-panel-border"}`} onClick={() => setClient(id)}>{label}</button>
          ))}
        </div>
        <pre className="mt-3 overflow-auto rounded-lg bg-panel-sunken p-3 text-xs">{snippet}</pre>
        <button type="button" className="mt-3 rounded border border-panel-border px-3 py-1 text-sm" onClick={() => void navigator.clipboard.writeText(snippet).then(() => setCopied(snippet))}>{copied === snippet ? "Copied" : "Copy setup"}</button>
        <ul className="mt-4 space-y-1 text-sm text-ink-dim">
          <li>list_projects, get_library, plan_sprites, create_slots</li>
          <li>draft_sprite uses your key. write_pixels uses the agent’s own model.</li>
          <li>review_queue waits here until you keep or discard it.</li>
        </ul>
      </section>
      <section className="rounded-2xl border border-panel-border bg-panel p-4">
        <h2 className="font-semibold">Where agent drawings go</h2>
        <p className="mt-2 text-sm text-ink-dim">Agent drawings wait on each project&apos;s Review page, next to Generate and Draft results. Keep puts them in the Library.</p>
        {projects.length === 0 && <p className="mt-3 text-sm text-ink-dim">No projects yet.</p>}
        <ul className="mt-3 space-y-1 text-sm">
          {projects.map((project) => {
            const waiting = inbox.filter((item) => item.projectId === project.id).length;
            return (
              <li key={project.id}>
                <Link href={studioPath(project.id, "review")} className="text-accent underline">{project.name} › Review</Link>
                {waiting > 0 && <span className="ml-2 text-xs text-ink-faint">{waiting} from agents waiting</span>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function setupSnippet(client: "grok" | "claude-code" | "claude" | "chatgpt", token: string): string {
  const url = `${agentUrl()}/mcp`;
  if (client === "claude-code") {
    return `claude mcp add --transport http atelier ${url} --header "Authorization: Bearer ${token}"`;
  }
  if (client === "chatgpt") {
    return `In the ChatGPT desktop app, add a connector.\nURL: ${url}\nHeader: Authorization: Bearer ${token}\n\nPass source "ChatGPT · your game" on each tool call.`;
  }
  const header = client === "claude"
    ? `{\n  "mcpServers": {\n    "atelier": {\n      "type": "http",\n      "url": "${url}",\n      "headers": { "Authorization": "Bearer ${token}" }\n    }\n  }\n}`
    : `{\n  "mcpServers": {\n    "atelier": {\n      "url": "${url}",\n      "headers": { "Authorization": "Bearer ${token}" }\n    }\n  }\n}`;
  const where = client === "claude"
    ? "Claude desktop: %APPDATA%\\Claude\\claude_desktop_config.json"
    : "Grok Build: .cursor/mcp.json in the game repo, for example Bap";
  return `${where}\n\n${header}\n\nTell the agent to pass source "${client === "claude" ? "Claude" : "Grok Build"} · your game".`;
}
