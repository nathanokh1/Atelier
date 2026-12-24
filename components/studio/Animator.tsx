"use client";

import { useEffect, useMemo, useState } from "react";
import type { Handshake, SlotFrames } from "@/core/game";
import { getProject, loadHandshake, onProjectsChange } from "@/state/projects";
import { openStudioSprite } from "@/state/studio";
import { useEditor } from "@/state/editor-store";
import { usePanels } from "@/state/panel-layout";
import { useDocTick } from "./Timeline";
import { PanelSection } from "./PanelSection";
import { AnimatorForm } from "./RedrawForm";

/** Animator in the Sprite editor: Keep puts the new frames on the Timeline as one undo step. */
export function Animator() {
  const engine = useEditor((s) => s.engine);
  const documentKind = useEditor((s) => s.documentKind);
  const doc = useEditor((s) => s.docs.find((d) => d.id === s.activeDocId));
  const open = usePanels((s) => !s.layout.collapsed.includes("animator"));
  const tick = useDocTick(engine);
  const [handshake, setHandshake] = useState<Handshake | null>(null);
  const [, refresh] = useState(0);
  const projectId = doc?.projectId;
  useEffect(() => onProjectsChange(() => refresh((n) => n + 1)), []);
  useEffect(() => {
    let live = true;
    setHandshake(null);
    if (projectId) void loadHandshake(projectId).then((h) => live && setHandshake(h ?? null));
    return () => { live = false; };
  }, [projectId]);
  // Reading every frame is slow on a big sprite, so only while the section is open.
  const art = useMemo<SlotFrames | null>(() => {
    if (!engine || !open) return null;
    const frames = engine.graph.getFrames();
    const images = frames.map((f) => engine.readFramePixels(f.id));
    return images.some((i) => i.data.some((v, k) => k % 4 === 3 && v > 127)) ? { images, durations: frames.map((f) => f.durationMs) } : null;
  }, [engine, open, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (documentKind !== "sprite" || !engine || !projectId) return null;
  const slot = getProject(projectId)?.slots.find((s) => s.name === doc?.slot);
  if (!slot) return null;
  return (
    <PanelSection id="animator" title="Animator">
      <div className="p-3">
        {open && <AnimatorForm key={slot.id} projectId={projectId} slot={slot} art={art} handshake={handshake} onKept={(name) => void openStudioSprite(projectId, name)} />}
      </div>
    </PanelSection>
  );
}
