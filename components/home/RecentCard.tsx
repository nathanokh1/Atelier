"use client";

import { useEffect, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { loadDocThumb, type SessionDoc } from "@/state/persistence";
import type { SpriteProject } from "@/state/projects";

/** "Bap · Tile · 16×8" for a sprite, "Photo · 1280×720" for a photo. */
export function recentLine(doc: SessionDoc, projects: SpriteProject[]): string {
  const project = projects.find((p) => p.id === doc.projectId);
  const slot = project?.slots.find((s) => s.name === doc.slot);
  const size = doc.width && doc.height ? `${doc.width}×${doc.height}` : "";
  const what = doc.kind === "sprite" ? [project?.name ?? "Sprite", slot?.category] : doc.kind ? ["Photo"] : ["Saved in this browser"];
  return [...what, size].filter(Boolean).join(" · ");
}

/** One Recent item on Home: thumbnail, name, then project, category and size (NOK-397). */
export function RecentCard({ doc, projects, onOpen }: { doc: SessionDoc; projects: SpriteProject[]; onOpen: () => void }) {
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void loadDocThumb(doc.id).then((url) => live && setThumb(url ?? null));
    return () => {
      live = false;
    };
  }, [doc.id]);
  return (
    <button type="button" onClick={onOpen} className="min-w-0 rounded-xl border border-panel-border bg-panel p-2.5 text-left hover:border-accent">
      <span className="flex h-28 items-center justify-center rounded-lg bg-[repeating-conic-gradient(#1c1c1c_0%_25%,#262626_0%_50%)] bg-[length:16px_16px] p-3">
        {thumb ? (
          <span
            role="img"
            aria-label={`${doc.name} thumbnail`}
            className="h-full w-full bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `url("${thumb}")`, imageRendering: doc.kind === "sprite" ? "pixelated" : undefined }}
          />
        ) : (
          <ImageIcon size={22} className="text-ink-faint" />
        )}
      </span>
      <span className="mt-2 block truncate text-sm font-semibold">{doc.name}</span>
      <span className="mt-0.5 block truncate text-xs text-ink-faint">{recentLine(doc, projects)}</span>
    </button>
  );
}
