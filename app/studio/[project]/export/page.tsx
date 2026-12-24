"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ExportView } from "@/components/studio/ExportView";
import { Loading } from "@/components/ui/Loading";
import { getProject } from "@/state/projects";
import { useGame } from "@/state/game-store";
import { studioPath } from "@/state/studio";

/** Export (NOK-391 shell; NOK-393 builds the full page). */
export default function StudioExportPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  const ready = useGame((s) => s.project?.id === id && Boolean(s.handshake));
  const linked = useGame((s) => s.project?.id === id);
  // The layout is still reading this project's game.
  if (!linked && getProject(id)?.game) return <Loading label="Opening your game…" className="min-h-[50vh]" />;
  if (!ready) {
    return (
      <div className="p-5">
        <h1 className="text-xl font-bold">Export</h1>
        <p className="mt-2 text-sm text-ink-dim">
          {linked ? "The game is linked but Atelier hasn't read its sprite list yet." : "Export sends sprites to a linked game."}{" "}
          <Link href={studioPath(id)} className="text-accent underline">{linked ? "Check the connection on Overview" : "Connect the game on Overview first"}</Link>.
        </p>
      </div>
    );
  }
  return <ExportView />;
}
