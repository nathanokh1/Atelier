"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PROVIDER_NAMES, activeProviders, type AiProvider } from "@/components/home/ai-settings";
import { SetupAi } from "@/components/home/SetupAi";
import { withPending, type Handshake, type SlotFrames } from "@/core/game";
import type { SpriteSlot } from "@/state/projects";
import { guessCents, planFor, redraw, type RedrawAsk } from "@/state/redraw";
import { keepInLibrary, loadInbox, onInboxChange, removeFromInbox, type InboxItem } from "@/state/review-inbox";
import { studioPath } from "@/state/studio";
import { PlayingSprite } from "./Frames";

export const FIELD = "w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink";
export const PRIMARY = "rounded-lg bg-[#ffb38a] px-3 py-2 text-sm font-semibold text-black disabled:opacity-40";

export function dollars(cents: number): string {
  return cents < 1 ? "under $0.01" : `about $${(cents / 100).toFixed(2)}`;
}

interface Drawn {
  provider: AiProvider;
  item?: InboxItem;
  error?: string;
}

/**
 * The button that draws, and what came back. Each AI provider that is on draws
 * one. Results are on Review from the moment they arrive; Keep and Discard here
 * do the same as there.
 */
export function RedrawForm({ ask, button, ready = true, onKept }: { ask: RedrawAsk; button: string; ready?: boolean; onKept: (name: string) => void }) {
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(false);
  const [kept, setKept] = useState("");
  // Prices depend on settings saved in this browser, so they wait for the page.
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const round = useRef(0);
  useEffect(() => { setProviders(activeProviders()); }, [gate]);
  // Results belong to the sprite they were made for.
  useEffect(() => {
    round.current++;
    setDrawn([]);
    setBusy(false);
    setKept("");
  }, [ask.projectId, ask.slot.id]);
  // Kept or discarded on Review in another tab: gone here too.
  useEffect(() => onInboxChange(() => {
    const ids = new Set(loadInbox().map((i) => i.id));
    setDrawn((list) => list.filter((d) => !d.item || ids.has(d.item.id)));
  }), []);

  const plan = planFor(ask);
  const run = async () => {
    const using = activeProviders();
    if (!using.length) {
      setGate(true);
      return;
    }
    const mine = ++round.current;
    setKept("");
    setBusy(true);
    setDrawn(using.map((provider) => ({ provider })));
    await Promise.all(using.map(async (provider) => {
      const result = await redraw(ask, provider);
      if (round.current === mine) setDrawn((list) => list.map((d) => (d.provider === provider ? { provider, item: result.item, error: result.error } : d)));
    }));
    if (round.current === mine) setBusy(false);
  };
  const keep = (item: InboxItem) => {
    const result = keepInLibrary(item);
    if (result.error) {
      setDrawn((list) => list.map((d) => (d.item?.id === item.id ? { ...d, error: result.error } : d)));
      return;
    }
    // One was chosen, so the other provider's version goes too.
    for (const d of drawn) if (d.item) removeFromInbox(d.item.id);
    setDrawn([]);
    setKept(result.name!);
    onKept(result.name!);
  };
  const cents = providers.reduce((n, p) => n + guessCents(ask, p), 0);

  return (
    <div className="space-y-2">
      {plan.problem ? <p className="text-xs text-[#ffd36b]">{plan.problem}</p> : plan.note && <p className="text-xs text-ink-dim">{plan.note}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={PRIMARY} disabled={busy || !ready || Boolean(plan.problem)} onClick={() => void run()}>{busy ? "Drawing…" : button}</button>
        <span className="text-[11px] text-ink-faint">
          {plan.width}×{plan.height}{plan.frames > 1 ? ` · ${plan.frames} frames` : ""}{providers.length > 0 && ` · ${dollars(cents)}${providers.length > 1 ? " for two versions" : ""}`}
        </span>
      </div>
      {drawn.length > 0 && (
        <div className={drawn.length > 1 ? "grid grid-cols-2 gap-2" : ""}>
          {drawn.map((d) => (
            <div key={d.provider} role="group" aria-label={drawn.length > 1 ? `Result from ${PROVIDER_NAMES[d.provider]}` : "Result"} className="space-y-2 rounded-lg border border-panel-border p-2">
              {drawn.length > 1 && <p className="text-xs font-semibold">{PROVIDER_NAMES[d.provider]}</p>}
              {d.item ? <PlayingSprite art={resultArt(ask.art, d.item)} label={`New ${d.item.name}`} maxW={drawn.length > 1 ? 110 : 220} maxH={120} /> : !d.error && (
                <div className="flex h-24 items-center justify-center" role="status" aria-label="Drawing"><span className="h-6 w-6 animate-spin rounded-full border-2 border-panel-border border-t-[#ffb38a]" /></div>
              )}
              {d.error && <p role="alert" className="text-xs text-red-300">{d.error}</p>}
              {d.item && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => keep(d.item!)} className="rounded bg-[#ffb38a] px-2 py-1 text-xs font-semibold text-black">Keep</button>
                  <button type="button" onClick={() => removeFromInbox(d.item!.id)} className="rounded border border-panel-border px-2 py-1 text-xs">Discard</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {drawn.some((d) => d.item) && <p className="text-[11px] text-ink-faint">Also waiting on <Link href={studioPath(ask.projectId, "review")} className="text-accent underline">Review</Link> until you decide.</p>}
      {kept && <p role="status" className="text-xs text-emerald-300">Kept.</p>}
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => { setGate(false); void run(); }} />}
    </div>
  );
}

/** A result as the sprite would look with it kept: new frames play after the ones it has. */
export function resultArt(art: SlotFrames | null, item: InboxItem): SlotFrames {
  const { width, height, palette } = item;
  return withPending(item.mode === "append" ? art : null, { pendingFrames: [{ mode: item.mode ?? "replace", width, height, palette, durations: item.durations, frames: item.frames ?? [item.grid] }] })!;
}

/** Animator: AI draws the frames that come next. Used in the editor and in a sprite's details. */
export function AnimatorForm({ projectId, slot, art, handshake, onKept }: { projectId: string; slot: SpriteSlot; art: SlotFrames | null; handshake: Handshake | null; onKept: (name: string) => void }) {
  const [text, setText] = useState("");
  const [count, setCount] = useState("3");
  const now = art?.images.length ?? 0;
  if (!art) return <p className="text-xs text-ink-dim">Draw the first frame, then Animator can continue from it.</p>;
  const prompt = slot.prompt?.trim() || `${slot.name.replace(/[._-]+/g, " ")}, a ${slot.category.toLowerCase()} in a game`;
  return (
    <div className="space-y-2">
      <label className="block text-xs text-ink-faint">What should it do?
        <textarea aria-label="What should it do?" value={text} onChange={(e) => setText(e.target.value)} placeholder="Spin once to the right. Blink. Bounce and squash when it lands." className={`${FIELD} mt-1 h-16`} />
      </label>
      <label className="flex items-center gap-2 text-xs text-ink-faint">New frames
        <input aria-label="New frames" type="number" min={1} max={32} value={count} onChange={(e) => setCount(e.target.value)} className="w-16 rounded-lg border border-panel-border bg-panel-sunken px-2 py-1 text-sm text-ink" />
        <span>after the {now === 1 ? "one it has" : `${now} it has`}</span>
      </label>
      <RedrawForm ask={{ projectId, slot, art, handshake, prompt, note: text, frames: Number(count) || 1, append: true, source: "Animator" }} button="Make frames" ready={Boolean(text.trim())} onKept={onKept} />
    </div>
  );
}
