"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PROVIDER_NAMES, activeProviders, type AiProvider } from "@/components/home/ai-settings";
import { SetupAi } from "@/components/home/SetupAi";
import { PixelPreview } from "@/components/game/PixelPreview";
import { cn } from "@/components/ui/cn";
import { SHIFTS, addOn, flatten, gridImage, nearestColor, rowLabel, shiftColors, tierLabel, type FlatFrames, type SlotFrames, type UpgradeLine } from "@/core/game";
import { loadGuide } from "@/state/guides";
import { guessCents, planFor, redrawAll } from "@/state/redraw";
import { loadSlotFrames } from "@/state/slot-frames";
import { studioPath } from "@/state/studio";
import { copyLooks, lookAsks, lookJobs, sendLooks, type UpgradeView } from "@/state/upgrades";
import { PlayingSprite, boxScale } from "../Frames";
import { FIELD, PRIMARY, dollars } from "../RedrawForm";

const METHODS = [
  { id: "recolor", label: "Recolor", hint: "New colors. Free." },
  { id: "add-on", label: "Add-on", hint: "Put another sprite on it. Free." },
  { id: "ai", label: "Redraw with AI", hint: "New drawings. Price shown first." },
  { id: "hand", label: "Draw by hand", hint: "Start from a copy. Free." },
] as const;
type Method = (typeof METHODS)[number]["id"];

const toFrames = (f: FlatFrames): SlotFrames => ({ images: f.frames.map((g) => gridImage(g, f.palette)), durations: f.durations });

/** Fill a tier (or a skin on it) from the look before it. Nothing is made until a button is pressed. */
export function MakeTier({ projectId, view, line, tier, skin }: { projectId: string; view: UpgradeView; line: UpgradeLine; tier: string; skin?: string }) {
  const router = useRouter();
  const [method, setMethod] = useState<Method>("recolor");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [swaps, setSwaps] = useState<Record<string, string>>({});
  const [stuck, setStuck] = useState<string | null>(null);
  const [extraId, setExtraId] = useState("");
  const [extra, setExtra] = useState<SlotFrames | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0, behind: false });
  const [note, setNote] = useState("");
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [provider, setProvider] = useState<AiProvider | null>(null);
  const [gate, setGate] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean; review?: boolean } | null>(null);
  useEffect(() => { const on = activeProviders(); setProviders(on); setProvider(on[0] ?? null); }, [gate]);
  useEffect(() => { setSwaps({}); setStuck(null); setMessage(null); setOff(new Set()); }, [tier, skin]);

  const all = useMemo(() => lookJobs(view, line, { tier, skin }, line.rows), [view, line, tier, skin]);
  const jobs = all.filter((j) => !off.has(rowLabel(j.row)));
  const flat = useMemo(() => jobs.map((job) => ({ job, art: flatten(job.art) })), [all, off]); // eslint-disable-line react-hooks/exhaustive-deps
  const colors = useMemo(() => [...new Set(flat.flatMap((f) => f.art.palette))], [flat]);
  const palette = view.handshake?.palette.colors ?? view.project.palette;
  const extraSlot = view.project.slots.find((s) => s.id === extraId);
  useEffect(() => {
    let live = true;
    setExtra(null);
    if (extraSlot) void loadSlotFrames(projectId, extraSlot, view.handshake?.sprites ?? [], palette).then(({ art }) => { if (live) setExtra(art); });
    return () => { live = false; };
  }, [extraId, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = `${tierLabel(line, tier)}${skin ? ` ${line.skins.find((s) => s.id === skin)?.name}` : ""}`;
  if (!all.length) return <p className="text-xs text-ink-dim">There is no art to start from yet. Draw {tierLabel(line, line.tiers[0].id)} first.</p>;

  const recolored = (a: FlatFrames): FlatFrames => ({ ...a, palette: a.palette.map((c) => swaps[c] ?? c) });
  const result = (): { job: (typeof jobs)[number]; art: FlatFrames }[] =>
    method === "recolor" ? flat.map(({ job, art }) => ({ job, art: recolored(art) })) : extra ? jobs.map((job) => ({ job, art: flatten(addOn(job.art, extra, at)) })) : [];
  const changed = method === "recolor" ? colors.some((c) => (swaps[c] ?? c) !== c) : Boolean(extra);
  const preview = (method === "recolor" || method === "add-on") && jobs.length ? result()[0] : undefined;

  const asks = method === "ai" ? lookAsks(projectId, view, line, jobs, note, false) : [];
  const problem = asks.map((a) => planFor(a).problem).find(Boolean);
  const frames = asks.reduce((n, a) => n + planFor(a).frames, 0);
  const cents = provider ? asks.reduce((n, a) => n + guessCents(a, provider), 0) : 0;

  const send = () => {
    const { count, error } = sendLooks(projectId, line, result(), method as "recolor" | "add-on");
    setMessage(error ? { text: error, bad: true } : { text: `${count} ${count === 1 ? "drawing is" : "drawings are"} waiting on Review.`, review: true });
  };
  const draw = async () => {
    const using = activeProviders();
    if (!using.length || !provider) return setGate(true);
    const real = lookAsks(projectId, view, line, jobs, note, true);
    let done = 0, good = 0;
    const errors: string[] = [];
    setMessage(null);
    setProgress(`Drawing 1 of ${real.length}…`);
    await redrawAll(real, provider, (_, r) => {
      done++;
      if (r.error) errors.push(r.error);
      else good++;
      setProgress(`Drawing ${Math.min(done + 1, real.length)} of ${real.length}…`);
    }, () => false);
    setProgress(null);
    setMessage({ text: [good ? `${good} ${good === 1 ? "drawing is" : "drawings are"} waiting on Review.` : "", ...new Set(errors)].filter(Boolean).join(" "), bad: !good, review: good > 0 });
  };
  const rules = loadGuide(projectId).sections.upgrades?.text.trim();

  return (
    <div className="space-y-3 text-sm">
      <div role="radiogroup" aria-label="How to make it" className="grid grid-cols-2 gap-1.5">
        {METHODS.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={method === m.id} onClick={() => { setMethod(m.id); setMessage(null); }} className={cn("rounded-lg border p-2 text-left", method === m.id ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border hover:border-ink-faint")}>
            <span className="block text-xs font-semibold">{m.label}</span><span className="text-[11px] text-ink-faint">{m.hint}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-dim">Starts from {[...new Set(jobs.map((j) => `${tierLabel(line, j.source.tier)}${skin && !j.source.skin ? ", default skin" : ""}`))].join(" and ") || "nothing"}.</p>
      {all.length > 1 && (
        <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-xs"><legend className="mb-1 text-ink-faint">For</legend>
          {all.map((j) => { const r = rowLabel(j.row); return <label key={r} className="flex items-center gap-1"><input type="checkbox" checked={!off.has(r)} onChange={() => setOff((o) => { const n = new Set(o); if (!n.delete(r)) n.add(r); return n; })} className="accent-[#ffb38a]" />{r}</label>; })}
        </fieldset>
      )}
      {method === "recolor" && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            {(Object.keys(SHIFTS) as (keyof typeof SHIFTS)[]).map((s) => <button key={s} type="button" onClick={() => { const now = colors.map((c) => swaps[c] ?? c); const next = shiftColors(now, s, palette); setStuck(next.every((c, i) => c === now[i]) ? s : null); setSwaps(Object.fromEntries(colors.map((c, i) => [c, next[i]]))); }} className="rounded border border-panel-border px-2 py-0.5 text-xs capitalize text-ink-dim hover:text-ink">{s}</button>)}
            <button type="button" onClick={() => { setSwaps({}); setStuck(null); }} className="rounded px-2 py-0.5 text-xs text-ink-faint hover:text-ink">Reset</button>
          </div>
          <ul className="grid grid-cols-2 gap-1 text-[11px]">
            {colors.slice(0, 16).map((c) => (
              <li key={c} className="flex items-center gap-1.5">
                <span className="h-4 w-4 rounded border border-panel-border" style={{ background: c }} /> →
                <input type="color" aria-label={`New color for ${c}`} value={(swaps[c] ?? c).slice(0, 7)} onChange={(e) => { const next = nearestColor(e.target.value, palette) + c.slice(7); setSwaps((s) => ({ ...s, [c]: next })); }} className="h-5 w-8 cursor-pointer rounded border border-panel-border bg-transparent" />
              </li>
            ))}
          </ul>
          {stuck && <p role="status" className="text-xs text-[#ffd36b]">The palette has nothing {stuck} for these colors. Pick new ones above.</p>}
          {palette.length > 0 && <p className="text-[11px] text-ink-faint">A color you pick becomes the closest one in {view.project.name}&apos;s palette.</p>}
        </div>
      )}
      {method === "add-on" && (
        <div className="space-y-2">
          <label className="block text-xs text-ink-faint">Sprite to put on it
            <select aria-label="Sprite to put on it" value={extraId} onChange={(e) => setExtraId(e.target.value)} className={`${FIELD} mt-1`}>
              <option value="">Choose…</option>
              {view.project.slots.filter((s) => !s.archived && s.width > 0).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {extraSlot && !extra && <p className="text-xs text-ink-faint">That sprite has no pixels yet.</p>}
          <div className="flex items-center gap-2 text-xs text-ink-faint">
            {(["x", "y"] as const).map((k) => <label key={k}>{k === "x" ? "Across" : "Down"} <input type="number" aria-label={k === "x" ? "Pixels across" : "Pixels down"} value={at[k]} onChange={(e) => setAt({ ...at, [k]: Math.round(Number(e.target.value)) || 0 })} className="w-14 rounded border border-panel-border bg-panel-sunken px-1.5 py-1 text-ink" /></label>)}
            <label className="flex items-center gap-1"><input type="checkbox" checked={at.behind} onChange={(e) => setAt({ ...at, behind: e.target.checked })} className="accent-[#ffb38a]" /> Behind</label>
          </div>
        </div>
      )}
      {preview && (
        <div className="flex items-center gap-2" role="group" aria-label="Before and after">
          <PixelPreview image={preview.job.art.images[0]} scale={boxScale(preview.job.art.images[0], 90, 90)} /> →
          <PlayingSprite art={toFrames(preview.art)} label={`${label} preview`} maxW={110} maxH={110} />
        </div>
      )}
      {method === "ai" && (
        <div className="space-y-2">
          <label className="block text-xs text-ink-faint">What changes at this tier (optional)
            <textarea aria-label="What changes at this tier" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Longer flame with a white-hot core" className={`${FIELD} mt-1 h-16`} />
          </label>
          {rules && <details className="text-xs text-ink-dim"><summary className="cursor-pointer">Your upgrade rules go with it</summary><p className="mt-1 whitespace-pre-line">{rules}</p></details>}
          {providers.length > 1 && <label className="block text-xs text-ink-faint">Draw with <select aria-label="Draw with" value={provider ?? ""} onChange={(e) => setProvider(e.target.value as AiProvider)} className="ml-1 rounded border border-panel-border bg-panel-sunken px-1.5 py-1 text-ink">{providers.map((p) => <option key={p} value={p}>{PROVIDER_NAMES[p]}</option>)}</select></label>}
          <p aria-label="Cost" className="rounded-lg bg-panel-sunken p-2 text-xs">{asks.length} {asks.length === 1 ? "drawing" : "drawings"}, {frames} {frames === 1 ? "frame" : "frames"}{provider ? `, ${dollars(cents)}` : ". Set up AI to see the price"}.</p>
          {problem && <p className="text-xs text-[#ffd36b]">{problem}</p>}
        </div>
      )}
      <div>
        {method === "ai" ? <button type="button" disabled={Boolean(progress) || !jobs.length || Boolean(problem)} onClick={() => void draw()} className={PRIMARY}>{progress ?? `Draw ${label}`}</button>
          : method === "hand" ? <button type="button" disabled={!jobs.length} onClick={() => { const [first] = copyLooks(projectId, line, jobs); if (first) router.push(studioPath(projectId, "sprite", first)); }} className={PRIMARY}>Copy and open {label}</button>
            : <button type="button" disabled={!jobs.length || !changed} onClick={send} className={PRIMARY}>Send {label} to Review</button>}
      </div>
      {message && <p role={message.bad ? "alert" : "status"} className={cn("text-xs", message.bad ? "text-red-300" : "text-emerald-300")}>{message.text} {message.review && <Link href={studioPath(projectId, "review")} className="underline">Open Review</Link>}</p>}
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => setGate(false)} />}
    </div>
  );
}
