"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { PROVIDER_NAMES, activeProviders, loadAi, type AiProvider } from "@/components/home/ai-settings";
import { SetupAi } from "@/components/home/SetupAi";
import type { Handshake, SlotFrames } from "@/core/game";
import type { SpriteSlot } from "@/state/projects";
import { guessCents, planFor, redraw, startingPrompt, type RedrawAsk } from "@/state/redraw";
import { studioPath } from "@/state/studio";
import { FIELD, PRIMARY, dollars } from "./RedrawForm";

/** How many draw at once. More trips the provider's limit on requests a minute. */
const AT_ONCE = 3;

/** One prompt, applied to every selected sprite. Shows the count and cost first; results wait on Review. */
export function BulkDraw({ projectId, chosen, arts, handshake, onClose }: {
  projectId: string;
  chosen: SpriteSlot[];
  arts: Record<string, { art: SlotFrames | null; drawn: boolean }>;
  handshake: Handshake | null;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [provider, setProvider] = useState<AiProvider | null>(null);
  const [left, setLeft] = useState(0);
  const [gate, setGate] = useState(false);
  const [running, setRunning] = useState(false);
  const [total, setTotal] = useState(0);
  const [done, setDone] = useState<string[]>([]);
  const [failed, setFailed] = useState<{ id: string; name: string; error: string }[]>([]);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => {
    const ai = loadAi();
    const on = activeProviders(ai);
    setProviders(on);
    setProvider((p) => (p && on.includes(p) ? p : on[0] ?? null));
    setLeft(Math.max(0, ai.monthlyCap * 100 - ai.spentCents));
  }, [gate, running]);

  const asks = useMemo(() => chosen.map((slot): RedrawAsk => {
    const art = arts[slot.id]?.art ?? null;
    return { projectId, slot, art, handshake, prompt: startingPrompt(slot, art, handshake), note, frames: art?.images.length || 1, source: "Update" };
  }), [projectId, chosen, arts, handshake, note]);
  const plans = asks.map((ask) => ({ ask, plan: planFor(ask) }));
  const able = plans.filter((p) => !p.plan.problem).map((p) => p.ask);
  const skipped = plans.filter((p) => p.plan.problem);
  const cents = provider ? able.reduce((n, ask) => n + guessCents(ask, provider), 0) : 0;
  const started = running || done.length > 0 || failed.length > 0;

  const run = async (list: RedrawAsk[]) => {
    if (!provider) {
      setGate(true);
      return;
    }
    stop.current = false;
    setRunning(true);
    setFailed([]);
    setDone([]);
    setTotal(list.length);
    const queue = [...list];
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let ask = queue.shift(); ask && !stop.current; ask = queue.shift()) {
        const { slot } = ask;
        const result = await redraw(ask, provider);
        if (result.item) setDone((d) => [...d, slot.name]);
        else setFailed((f) => [...f, { id: slot.id, name: slot.name, error: result.error ?? "Draft failed." }]);
      }
    }));
    setRunning(false);
  };

  // On the page itself, so it covers the details panel too.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 text-ink">
      <div role="dialog" aria-modal="true" aria-label="Update sprites with AI" className="max-h-[92dvh] w-full max-w-lg space-y-3 overflow-auto rounded-2xl border border-panel-border bg-panel p-5">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold">Update {chosen.length} {chosen.length === 1 ? "sprite" : "sprites"} with AI</h2>
          {!running && <button type="button" className="ml-auto text-sm text-ink-dim" onClick={onClose}>Close</button>}
        </div>
        <label className="block text-xs text-ink-faint">What should change on all of them?
          <textarea autoFocus aria-label="What should change on all of them?" value={note} disabled={running} onChange={(e) => setNote(e.target.value)} placeholder="Thick dark outline and an icy blue look" className={`${FIELD} mt-1 h-20`} />
        </label>
        <p className="text-xs text-ink-dim">Each sprite is redrawn from how it looks now, at the same size and number of frames. Results wait on Review, so nothing changes until you keep it.</p>
        {providers.length > 1 && (
          <fieldset disabled={running} className="flex gap-4 text-sm">
            <legend className="mb-1 text-xs text-ink-faint">Draw with</legend>
            {providers.map((p) => <label key={p} className="flex items-center gap-1.5"><input type="radio" name="bulk-provider" checked={provider === p} onChange={() => setProvider(p)} /> {PROVIDER_NAMES[p]}</label>)}
          </fieldset>
        )}
        {skipped.length > 0 && (
          <details className="text-xs text-ink-dim">
            <summary className="cursor-pointer">{skipped.length} can&apos;t be redrawn and will be left alone</summary>
            <ul className="mt-1 space-y-0.5">{skipped.map(({ ask, plan }) => <li key={ask.slot.id}><span className="font-mono text-ink">{ask.slot.name}</span>: {plan.problem}</li>)}</ul>
          </details>
        )}
        {!started && provider && able.length > 0 && (
          <p className="text-sm">
            {able.length} {able.length === 1 ? "draw" : "draws"}, {dollars(cents)}. <span className="text-ink-faint">That&apos;s an estimate. ${(left / 100).toFixed(2)} is left under this month&apos;s cap.</span>
          </p>
        )}
        {!started && cents > left && <p className="text-xs text-[#ffd36b]">This may reach your cap before it finishes. Drawing stops there.</p>}
        {started && (
          <div role="status" className="space-y-1 text-sm">
            <div className="h-1.5 overflow-hidden rounded bg-panel-sunken"><div className="h-full bg-[#ffb38a] transition-all" style={{ width: `${((done.length + failed.length) / Math.max(1, total)) * 100}%` }} /></div>
            <p>{running ? `Drawing… ${done.length + failed.length} of ${total}` : `${done.length} of ${total} drawn.`}</p>
            {!running && done.length > 0 && <Link href={studioPath(projectId, "review")} className="text-accent underline">See them on Review</Link>}
          </div>
        )}
        {failed.length > 0 && <ul className="space-y-0.5 text-xs text-red-300">{failed.map((f) => <li key={f.id}><span className="font-mono">{f.name}</span>: {f.error}</li>)}</ul>}
        <div className="flex justify-end gap-2">
          {running ? (
            <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" onClick={() => { stop.current = true; }}>Stop after these</button>
          ) : (
            <>
              {failed.length > 0 && <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" onClick={() => void run(able.filter((a) => failed.some((f) => f.id === a.slot.id)))}>Try the {failed.length} that failed again</button>}
              {!started && <button type="button" className={PRIMARY} disabled={!note.trim() || !able.length} onClick={() => void run(able)}>{`Update ${able.length} ${able.length === 1 ? "sprite" : "sprites"}`}</button>}
            </>
          )}
        </div>
      </div>
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => setGate(false)} />}
    </div>,
    document.body,
  );
}
