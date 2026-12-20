"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ConnectTab } from "@/components/game/GamePanel";
import { getProject, onProjectsChange, statusLabel, type SpriteProject, type SlotStatus } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

const ORDER: SlotStatus[] = ["in-game-code", "planned", "in-progress", "ready", "changed", "exported"];

/** Overview (NOK-391 shell; NOK-392 fills it in): counts, and the game connection. */
export default function StudioOverviewPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  const [project, setProject] = useState<SpriteProject | undefined>(() => getProject(id));
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    setProject(getProject(id));
    return onProjectsChange(() => setProject(getProject(id)));
  }, [id]);
  if (!project) return null;
  const counts = ORDER.map((status) => ({ status, n: project.slots.filter((s) => s.status === status).length })).filter((c) => c.n > 0);
  return (
    <div className="space-y-6 p-5">
      <div>
        <h1 className="text-2xl font-bold">{project.name}</h1>
        {project.blurb && <p className="text-sm text-ink-dim">{project.blurb}</p>}
      </div>
      <section className="flex flex-wrap gap-2">
        <Link href={studioPath(id, "library")} className="rounded-xl border border-panel-border bg-panel px-4 py-3">
          <div className="text-2xl font-bold">{project.slots.length}</div>
          <div className="text-xs text-ink-faint">sprites · open the Library</div>
        </Link>
        {counts.map((c) => (
          <Link key={c.status} href={`${studioPath(id, "library")}?status=${c.status}`} className="rounded-xl border border-panel-border bg-panel px-4 py-3">
            <div className="text-2xl font-bold">{c.n}</div>
            <div className="text-xs text-ink-faint">{statusLabel(c.status)}</div>
          </Link>
        ))}
      </section>
      {id === SANDBOX_ID ? (
        <p className="text-sm text-ink-dim">Sandbox holds sprites that belong to no game. To send sprites to a game, make a project for it on the <Link href="/studio?connect=1" className="text-accent underline">Studio page</Link>.</p>
      ) : project.game || connecting ? (
        <section className="rounded-xl border border-panel-border bg-panel">
          <h2 className="border-b border-panel-border px-5 py-3 text-sm font-semibold">Game connection</h2>
          <ConnectTab forProject={id} />
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-panel-border p-5">
          <p className="text-sm text-ink">No game linked yet.</p>
          <p className="mt-1 text-xs text-ink-dim">Link the game&apos;s folder so Atelier can read its sprites and send art back.</p>
          <button type="button" onClick={() => setConnecting(true)} className="mt-3 rounded-lg bg-[#ffb38a] px-3 py-1.5 text-sm font-medium text-black">Connect a game</button>
        </section>
      )}
    </div>
  );
}
