"use client";

import { useState } from "react";
import Link from "next/link";
import { useEditor } from "@/state/editor-store";
import { drawSprite, rowsToGrid } from "@/components/home/ai-draw";
import { aiConnected } from "@/components/home/ai-settings";
import { SetupAi } from "@/components/home/SetupAi";
import { addToInbox } from "@/state/review-inbox";
import { getProject } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

/**
 * Draft from a prompt (NOK-395). Uses the key from Settings > AI providers
 * through the one AI path; with no key it opens the "Set up AI first" gate.
 * The result waits on the project's Review page, never straight on the canvas.
 */
export function SpriteDraft() {
  const workspace = useEditor((s) => s.workspace);
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const doc = useEditor((s) => s.docs.find((d) => d.id === s.activeDocId));
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("A small round ball, 16 colors, transparent background");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(false);
  if (workspace !== "pixel" || documentKind !== "sprite" || !engine) return null;
  const size = engine.graph.getCanvasSize();
  const projectId = doc?.projectId ?? SANDBOX_ID;
  const slot = getProject(projectId)?.slots.find((s) => s.name === doc?.slot);

  const run = async () => {
    if (!aiConnected()) {
      setGate(true);
      return;
    }
    setBusy(true);
    setError("");
    setSent(false);
    const result = await drawSprite({ prompt, width: size.width, height: size.height });
    setBusy(false);
    if (result.needKey) {
      setGate(true);
      return;
    }
    if (!result.rows || !result.palette) {
      setError(result.error || "Draft failed.");
      return;
    }
    addToInbox({
      source: "Draft",
      projectId,
      slotId: slot?.id,
      name: slot?.name ?? doc?.slot ?? doc?.name ?? "sprite",
      category: slot?.category ?? "Item",
      width: size.width,
      height: size.height,
      sequence: slot?.sequence ?? "still",
      prompt,
      palette: result.palette,
      grid: rowsToGrid(result.rows),
    });
    setSent(true);
  };

  return (
    <div className="border-t border-panel-border p-3">
      <button type="button" aria-expanded={open} className="text-xs font-semibold" onClick={() => setOpen((v) => !v)}>
        Draft from a prompt
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <textarea aria-label="Sprite prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="h-16 w-full rounded border border-panel-border bg-panel-sunken p-2 text-xs" />
          <p className="text-[10px] text-ink-faint">Uses the key and model from Settings › AI providers. The draft waits on Review until you keep it.</p>
          {error && <p className="text-[11px] text-red-300">{error}</p>}
          {sent && (
            <p className="text-[11px] text-emerald-300">
              Sent to <Link href={studioPath(projectId, "review")} className="underline">Review</Link>. Keep it there to put it on this sprite.
            </p>
          )}
          <button type="button" disabled={busy} onClick={() => void run()} className="rounded bg-accent px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">
            {busy ? "Drawing…" : "Draft this sprite"}
          </button>
        </div>
      )}
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => { setGate(false); void run(); }} />}
    </div>
  );
}
