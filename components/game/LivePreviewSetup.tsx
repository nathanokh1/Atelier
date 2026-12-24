"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, Play, TriangleAlert } from "lucide-react";
import { useLivePreview } from "@/state/live-preview";
import { getActiveProjectId, getProject } from "@/state/projects";
import { SECONDARY } from "./GitHubPanel";

/** Build the game and open it in the Simulator, watching for new art. */
export function LivePreviewSetup({ projectId, label = "Set it up" }: { projectId: string; label?: string }) {
  const { can, running, line, startedAt, result } = useLivePreview();
  const { look, start, stop } = useLivePreview.getState();
  const [now, setNow] = useState(0);
  useEffect(() => { void look(); }, [look]);
  useEffect(() => {
    if (running !== projectId) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running, projectId]);
  if (!can) return null;
  if (!can.ok) return <p className="text-xs text-ink-dim">{can.reason}</p>;
  const mine = result?.projectId === projectId ? result : null;
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <div className="space-y-2">
      {running === projectId ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span role="status" className="flex items-center gap-2 text-ink-dim"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> {line}…</span>
          <span className="font-mono text-xs text-ink-faint">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
          <button type="button" onClick={stop} className={SECONDARY}>Stop</button>
        </div>
      ) : (
        <button type="button" disabled={Boolean(running)} onClick={() => void start(projectId)} className={SECONDARY}><Play size={13} /> {mine ? "Run it again" : label}</button>
      )}
      {mine && <p role={mine.ok ? "status" : "alert"} className={`flex items-start gap-2 whitespace-pre-wrap break-words text-xs ${mine.ok ? "text-[#6fd39a]" : "text-amber-300"}`}>{mine.ok ? <Check size={14} className="shrink-0" /> : <TriangleAlert size={14} className="shrink-0" />}<span className="min-w-0">{mine.message}</span></p>}
    </div>
  );
}

/** The same button inside the help article, for the game that was open last. */
export function LivePreviewInHelp() {
  const [project, setProject] = useState<{ id: string; name: string } | null | undefined>(undefined);
  useEffect(() => {
    const found = getProject(getActiveProjectId() ?? "");
    setProject(found?.game?.connected ? { id: found.id, name: found.name } : null);
  }, []);
  if (project === undefined) return null;
  return (
    <section aria-label="Set up live preview" className="mt-6 rounded-xl border border-panel-border bg-panel p-4">
      <h2 className="mb-2 font-semibold">{project ? `Let Atelier set it up for ${project.name}` : "Let Atelier set it up"}</h2>
      {project ? <LivePreviewSetup projectId={project.id} /> : <p className="text-sm text-ink-dim">Connect a game first. Then this page can start it for you.</p>}
      <p className="mt-2 text-xs text-ink-faint">Atelier says what it will run and asks first. It never needs an administrator password. To do it yourself, follow the steps below.</p>
    </section>
  );
}
