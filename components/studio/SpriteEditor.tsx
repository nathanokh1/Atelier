"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loading } from "@/components/ui/Loading";
import { useEditor } from "@/state/editor-store";
import { getProject } from "@/state/projects";
import { openStudioSprite, studioPath } from "@/state/studio";

const EditorShell = dynamic(() => import("@/components/editor/EditorShell").then((m) => m.EditorShell), {
  ssr: false,
  loading: () => <Loading label="Opening the Sprite editor…" className="h-full" />,
});

/**
 * The Sprite editor page inside the Studio. With a slot it opens that sprite;
 * without one it shows this project's open sprite (or ?doc=), else points at
 * the Library. The URL follows the tab on screen so the breadcrumb stays true.
 */
export function SpriteEditor({ projectId, slot }: { projectId: string; slot?: string }) {
  const router = useRouter();
  const attachCount = useEditor((s) => s.attachCount);
  const attachAtMount = useRef(useEditor.getState().attachCount);
  const [state, setState] = useState<"loading" | "open" | "empty" | "code" | "missing">("loading");
  const settled = useRef(false);

  // Once this mount's canvas is attached (session restored), pick what to show.
  useEffect(() => {
    if (attachCount <= attachAtMount.current || settled.current) return;
    settled.current = true;
    if (slot) {
      void openStudioSprite(projectId, slot).then((id) => {
        if (id) return setState("open");
        const s = getProject(projectId)?.slots.find((x) => x.name === slot);
        setState(s ? "code" : "missing");
      });
      return;
    }
    const editor = useEditor.getState();
    const wanted = new URLSearchParams(window.location.search).get("doc");
    const mine = editor.docs.filter((d) => d.kind === "sprite" && (d.projectId ?? "sandbox") === projectId);
    const pick = (wanted && editor.docs.find((d) => d.id === wanted && d.kind === "sprite")) || mine.find((d) => d.id === editor.activeDocId) || mine[0];
    if (!pick) return setState("empty");
    editor.switchTab(pick.id);
    setState("open");
  }, [attachCount, projectId, slot]);

  // Keep the URL on the sprite whose tab is active.
  const active = useEditor((s) => s.docs.find((d) => d.id === s.activeDocId));
  useEffect(() => {
    if (state !== "open" || !active || active.kind !== "sprite" || !active.projectId || !active.slot) return;
    if (active.projectId === projectId && active.slot === slot) return;
    router.replace(studioPath(active.projectId, "sprite", active.slot));
  }, [state, active, projectId, slot, router]);

  const library = studioPath(projectId, "library");
  const overlay =
    state === "empty" ? (
      <>
        <p className="text-sm text-ink">No sprite open.</p>
        <p className="text-xs text-ink-dim">Pick one in the Library and press Draw.</p>
      </>
    ) : state === "code" ? (
      <>
        <p className="text-sm text-ink"><span className="font-mono">{slot}</span> is drawn in the game&apos;s code.</p>
        <p className="text-xs text-ink-dim">There are no pixels to edit. Its type can change in the Library.</p>
      </>
    ) : state === "missing" ? (
      <>
        <p className="text-sm text-ink">This project has no sprite named <span className="font-mono">{slot}</span>.</p>
      </>
    ) : null;

  return (
    <div className="relative h-full">
      <EditorShell variant="sprite" projectId={projectId} />
      {state === "loading" && <Loading label={slot ? `Opening ${slot}…` : "Opening the Sprite editor…"} className="absolute inset-0 z-40 bg-panel-sunken" />}
      {overlay && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-panel-sunken">
          {overlay}
          <Link href={library} className="mt-2 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white">Open the Library</Link>
        </div>
      )}
    </div>
  );
}
