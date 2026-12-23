"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useEditor } from "@/state/editor-store";
import { drawSprite, rowsToGrid } from "@/components/home/ai-draw";
import { PROVIDER_NAMES, activeProviders, type AiProvider } from "@/components/home/ai-settings";
import { DraftChoices, type DraftChoice } from "@/components/home/DraftChoices";
import { SetupAi } from "@/components/home/SetupAi";
import { addToInbox, removeFromInbox } from "@/state/review-inbox";
import { getProject } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

/** One press of Draft: what each provider put on Review, and which one was picked. */
interface Round {
  picked: AiProvider | null;
  /** Puts this provider's draft on Review and returns its inbox id. */
  send: Partial<Record<AiProvider, () => string>>;
  inbox: Partial<Record<AiProvider, string>>;
}

/**
 * Draft from a prompt (NOK-395). Uses the keys from Settings > AI providers
 * through the one AI path; with no key it opens the "Set up AI first" gate.
 * Drafts wait on the project's Review page, never straight on the canvas.
 * With two providers on, both draw at once and you pick one (NOK-397): both
 * wait on Review until then, so a draft you paid for is never lost.
 */
export function SpriteDraft() {
  const workspace = useEditor((s) => s.workspace);
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const doc = useEditor((s) => s.docs.find((d) => d.id === s.activeDocId));
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("A small round ball, 16 colors, transparent background");
  const [choices, setChoices] = useState<DraftChoice[]>([]);
  const [picked, setPicked] = useState<AiProvider | null>(null);
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(false);
  const round = useRef<Round | null>(null);
  const docId = doc?.id;
  // Drafts belong to the sprite they were made for.
  useEffect(() => {
    round.current = null;
    setChoices([]);
    setPicked(null);
    setBusy(false);
  }, [docId]);
  if (workspace !== "pixel" || documentKind !== "sprite" || !engine) return null;
  const size = engine.graph.getCanvasSize();
  const projectId = doc?.projectId ?? SANDBOX_ID;
  const slot = getProject(projectId)?.slots.find((s) => s.name === doc?.slot);

  const run = async () => {
    const providers = activeProviders();
    if (!providers.length) {
      setGate(true);
      return;
    }
    const mine: Round = { picked: null, send: {}, inbox: {} };
    round.current = mine;
    setPicked(null);
    setChoices(providers.map((provider) => ({ provider })));
    setBusy(true);
    await Promise.all(
      providers.map(async (provider) => {
        const result = await drawSprite({ prompt, width: size.width, height: size.height }, provider);
        const { rows, palette } = result;
        if (rows && palette) {
          mine.send[provider] = () =>
            addToInbox({
              source: providers.length > 1 ? `Draft · ${PROVIDER_NAMES[provider]}` : "Draft",
              projectId,
              slotId: slot?.id,
              name: slot?.name ?? doc?.slot ?? doc?.name ?? "sprite",
              category: slot?.category ?? "Item",
              width: size.width,
              height: size.height,
              sequence: slot?.sequence ?? "still",
              prompt,
              palette,
              grid: rowsToGrid(rows),
            }).id;
          // A late draft stays off Review when the other one is already picked.
          if (!mine.picked) mine.inbox[provider] = mine.send[provider]!();
        }
        if (round.current !== mine) return;
        setChoices((list) => list.map((c) => (c.provider === provider ? { provider, rows, palette, error: rows && palette ? undefined : result.error || "Draft failed." } : c)));
      }),
    );
    if (round.current === mine) setBusy(false);
  };

  const pick = (provider: AiProvider) => {
    const mine = round.current;
    if (!mine) return;
    mine.picked = provider;
    if (!mine.inbox[provider]) mine.inbox[provider] = mine.send[provider]?.();
    for (const other of Object.keys(mine.inbox) as AiProvider[]) {
      const id = mine.inbox[other];
      if (other === provider || !id) continue;
      removeFromInbox(id);
      delete mine.inbox[other];
    }
    setPicked(provider);
  };

  const drawn = choices.filter((c) => c.rows).length;
  const review = <Link href={studioPath(projectId, "review")} className="underline">Review</Link>;
  return (
    <div className="border-t border-panel-border p-3">
      <button type="button" aria-expanded={open} className="text-xs font-semibold" onClick={() => setOpen((v) => !v)}>
        Draft from a prompt
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <textarea aria-label="Sprite prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="h-16 w-full rounded border border-panel-border bg-panel-sunken p-2 text-xs" />
          <p className="text-[10px] text-ink-faint">Uses the keys and model from Settings › AI providers. With both providers on, each draws one and you pick. The draft waits on Review until you keep it.</p>
          <DraftChoices choices={choices} picked={picked} onPick={pick} />
          {drawn > 0 && (choices.length < 2 || picked ? (
            <p className="text-[11px] text-emerald-300">Sent to {review}. Keep it there to put it on this sprite.</p>
          ) : (
            <p className="text-[11px] text-ink-dim">Pick the one you want. Until you do, {drawn > 1 ? "both wait" : "it waits"} on {review}.</p>
          ))}
          <button type="button" disabled={busy} onClick={() => void run()} className="rounded bg-accent px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">
            {busy ? "Drawing…" : "Draft this sprite"}
          </button>
        </div>
      )}
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => { setGate(false); void run(); }} />}
    </div>
  );
}
