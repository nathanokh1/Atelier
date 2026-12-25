"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Circle, CircleDot, Loader2, Minus, TriangleAlert } from "lucide-react";
import { SetupAi } from "@/components/home/SetupAi";
import { cn } from "@/components/ui/cn";
import { builtOn, editTier, findLook, isDone, isFree, isPaused, nearestColor, nextFree, nextStep, rowLabel, seenUnfinished, tierLabel, tierOf, totals, type GuidedRun, type GuidedStep, type UpgradeLine } from "@/core/game";
import { changeRun, peekRun, removeRun, syncRun } from "@/state/guided";
import { fixStep, keepStep, makeStep, monthLeft, skipStep, stepColors, stepPrice, type Made } from "@/state/guided-draw";
import { hasPixels } from "@/state/guided-plan";
import { guidedItem, onInboxChange, type InboxItem } from "@/state/review-inbox";
import { studioPath } from "@/state/studio";
import { readUpgrades, type UpgradeView } from "@/state/upgrades";
import { PlayingSprite } from "../Frames";
import { FIELD, PRIMARY, dollars, resultArt } from "../RedrawForm";
import { BesideParent } from "../upgrades/BesideParent";
import { Stops, money, nameOf, overLimit, useOnline } from "./Stops";

export const METHOD_LABEL = { recolor: "Recolor", "add-on": "Add-on", ai: "Redraw with AI", hand: "By hand" } as const;
const BTN = "rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink hover:bg-panel-raised disabled:opacity-50";
const price = (cents: number) => (cents ? dollars(cents) : "free");

const stateText = (s: GuidedStep, now: boolean): string => {
  if (s.state === "kept") return s.notes.length ? `kept after ${s.notes.length} ${s.notes.length === 1 ? "redo" : "redos"}` : "kept";
  if (s.state === "fixed") return "fixed by hand";
  if (s.state === "skipped") return "skipped";
  if (s.optional) return "Redraw?";
  if (s.state === "parked") return "parked";
  if (s.state === "drawing") return "drawing";
  return now ? "now" : METHOD_LABEL[s.method];
};

/** Step 3: each new look beside the one it grew from. Nothing moves on until the user keeps, fixes or skips it. */
export function Steps({ projectId, run }: { projectId: string; run: GuidedRun }) {
  const router = useRouter();
  const [view, setView] = useState<UpgradeView | null>(null);
  const [item, setItem] = useState<InboxItem | undefined>();
  const [note, setNote] = useState("");
  const [costs, setCosts] = useState({ now: 0, redo: 0, next: 0 });
  const [stop, setStop] = useState<Exclude<Made, { ok: true }> | null>(null);
  const [gate, setGate] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  const online = useOnline();
  // Shown once: the note is marked as seen as soon as this screen has it.
  const [cut] = useState(() => run.steps.find((s) => s.unfinished)?.id);
  useEffect(() => { if (cut) changeRun(projectId, seenUnfinished); }, [projectId, cut]);
  const [cutDone, setCutDone] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  // With the month used up, the user can go through the free steps first.
  const main = nextStep(run), spare = freeOnly ? nextFree(run) : null;
  const step = spare && overLimit(main, main?.cents ?? 0) ? spare : main;
  const id = step?.id;
  const sum = totals(run);
  const after = step ? run.steps.slice(run.steps.indexOf(step) + 1).find((s) => !isDone(s) && s.state !== "parked" && !s.optional) : undefined;
  const line = view?.project.upgrades?.find((l) => l.id === step?.line);
  const drawing = step?.state === "drawing";

  // The art behind the list changes when something is kept or drawn on.
  useEffect(() => {
    let live = true;
    void readUpgrades(projectId).then((v) => { if (live) setView(v); });
    void syncRun(projectId);
    return () => { live = false; };
  }, [projectId, run]);
  useEffect(() => {
    const read = () => setItem(id ? guidedItem(projectId, id) : undefined);
    read();
    return onInboxChange(read);
  }, [projectId, id]);
  useEffect(() => { setNote(""); setError(""); setStop(null); }, [id]);
  const nextId = after?.id;
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      if (!id) return;
      const [now, redo, next] = await Promise.all([stepPrice(projectId, id), stepPrice(projectId, id, note), nextId ? stepPrice(projectId, nextId) : 0]);
      if (live) setCosts({ now, redo, next });
    }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [projectId, id, nextId, note, run]);

  const make = useCallback(async (which: string, words = "") => {
    if (busy.current) return;
    busy.current = true;
    setStop(null);
    setCutDone(true);
    const made = await makeStep(projectId, which, words);
    busy.current = false;
    if (made.ok) return setNote("");
    if (made.why === "key") setGate(true);
    if (made.why !== "busy") setStop(made);
  }, [projectId]);

  // Free steps make themselves. Anything that costs waits for a press. Keep and Skip start the next one.
  const free = step?.state === "waiting" && isFree(run, step);
  useEffect(() => { if (id && free) void make(id); }, [id, free, make]);
  // Asked for while offline and never sent, so it goes as soon as it can.
  const held = stop?.why === "offline";
  useEffect(() => { if (id && online && held) void make(id); }, [id, online, held, make]);
  const goOn = () => {
    const now = peekRun(projectId) ?? run, next = nextStep(now);
    if (isPaused(now)) return;
    if (next?.state === "waiting" && next.method !== "hand") void make(next.id);
  };

  const keep = () => {
    const bad = keepStep(projectId, id!);
    if (bad) return setError(bad);
    goOn();
  };
  const skip = async () => { await skipStep(projectId, id!); goOn(); };
  const fix = async () => {
    const got = await fixStep(projectId, id!);
    if (got.sprite) router.push(studioPath(projectId, "sprite", got.sprite));
    else setError(got.error ?? "");
  };

  const barred = Boolean(step && (step.state === "failed" && step.error || overLimit(step, costs.now) || (cut === step.id && !cutDone)));
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p role="status"><b>{sum.done} of {sum.steps} done</b> <span className="text-ink-dim">· spent {money(sum.spent)} of about {money(sum.estimated)}</span></p>
        <Link href={studioPath(projectId, "upgrades")} className={cn(BTN, "ml-auto")}>{step ? "Pause and come back" : "Back to Upgrades"}</Link>
      </div>
      <Stops projectId={projectId} project={view?.project.name ?? "your game"} run={run} cut={cutDone ? undefined : cut} act={{ price: step === main ? costs.now : main?.cents ?? 0, retry: (which) => void make(which), skip: () => { setCutDone(true); void skip(); }, freeSteps: spare ? undefined : () => setFreeOnly(true) }} />
      <div className="grid gap-5 lg:grid-cols-[15rem_1fr] xl:grid-cols-[15rem_1fr_17rem]">
        <List run={run} now={id} />
        {!step ? <Done run={run} projectId={projectId} /> : (
          <>
            <section aria-label="This step" className="min-w-0 space-y-3">
              <div>
                <h2 className="text-lg font-bold">{nameOf(run, step)}{line && rowLabel(step.row) !== "default" ? ` · ${rowLabel(step.row)}` : ""}</h2>
                <p className="text-sm text-ink-dim">{step.depth === 1 ? "The first drawing" : METHOD_LABEL[step.method]}: {tierOf(run, step)?.look || "no description"}</p>
                {step.notes.length > 0 && <p className="text-xs text-ink-faint">You asked: {step.notes.join(". ")}</p>}
              </div>
              {drawing ? (
                <div role="status" className="flex items-center justify-center gap-2 rounded-xl border border-panel-border bg-panel p-12 text-sm"><Loader2 size={16} className="animate-spin text-[#ffb38a]" /> Drawing {nameOf(run, step)}…</div>
              ) : item ? (
                <div className="rounded-xl border border-panel-border bg-panel p-4 pt-2">
                  {step.builtOn ? <BesideParent key={item.id} projectId={projectId} item={item} size={200} from={step.builtOn} actions={false} /> : <PlayingSprite art={resultArt(null, item)} label={`${nameOf(run, step)}, new`} maxW={240} maxH={240} />}
                  {line && view && <Checks view={view} line={line} step={step} item={item} />}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-panel-border p-10 text-center text-sm">
                  {step.state === "failed" ? <p className="text-ink-dim">The last try didn&apos;t come back.</p> : step.state === "ready" ? <p className="text-ink-dim">This drawing is gone. Make it again.</p> : <p className="text-ink-dim">{step.method === "hand" ? "You draw this one. It starts as a copy of the tier before." : "Ready to make."}</p>}
                  {step.method !== "hand" && !barred && <button type="button" disabled={!online && !free && step.cents > 0} onClick={() => void make(step.id)} className={cn(PRIMARY, "mt-3")}>{step.state === "waiting" ? "Make it" : "Try again"} · {price(costs.now)}</button>}
                </div>
              )}
              {step.method === "recolor" && item && <Colors projectId={projectId} run={run} step={step} onChange={() => void make(step.id)} />}
              {stop?.why === "limit" && item && (
                <div role="alert" className="rounded-lg border border-[#ffd36b]/60 bg-[#3a3220]/50 p-3 text-sm">
                  <b>Paused: this drawing costs {dollars(costs.now)}, and {money(monthLeft())} is left this month.</b>
                  <p className="text-xs text-ink-dim">Skip and Fix by hand still work, and nothing is lost. <Link href="/settings" className="underline">Raise the limit in Settings</Link></p>
                </div>
              )}
              {stop?.why === "failed" && stop.error && !step.error && <p role="alert" className="text-sm text-amber-300">{stop.error}</p>}
              {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
            </section>

            <aside aria-label="What to do with it" className="space-y-3 text-sm">
              <button type="button" disabled={!item || drawing} onClick={keep} className={cn(PRIMARY, "w-full")}>{after ? "Keep and go to next" : "Keep"}</button>
              {step.method !== "recolor" && step.method !== "hand" && !(step.method === "add-on" && tierOf(run, step)?.extra) && item && (
                <div className="space-y-2 rounded-xl border border-panel-border p-3">
                  <label className="block text-xs text-ink-dim">Redo with a note
                    <textarea value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Thinner ring, leave the bottom open" className={cn(FIELD, "mt-1 h-16")} />
                  </label>
                  <button type="button" disabled={drawing || !online || !note.trim()} onClick={() => void make(step.id, note)} className={cn(BTN, "w-full")}>Redo · {dollars(costs.redo)}</button>
                </div>
              )}
              <button type="button" disabled={drawing} onClick={() => void fix()} className={cn(step.method === "hand" ? PRIMARY : BTN, "w-full")}>{step.method === "hand" ? "Draw it in the Sprite editor" : "Fix by hand in the Sprite editor"}</button>
              <button type="button" disabled={drawing} onClick={() => void skip()} className={cn(BTN, "w-full")}>Skip this tier</button>
              {line && view && step.depth > 1 && <p className="text-xs text-ink-faint">{skipText(view, line, run, step)}</p>}
              {after && (
                <div className="rounded-xl border border-panel-border p-3 text-xs">
                  <p className="uppercase tracking-wide text-ink-faint">Next up</p>
                  <p className="mt-1 font-semibold">{nameOf(run, after)}{rowLabel(after.row) !== "default" ? ` · ${rowLabel(after.row)}` : ""}</p>
                  <p className="text-ink-dim">{tierOf(run, after)?.look}</p>
                  <p className="text-ink-faint">{METHOD_LABEL[after.method]}, {price(costs.next || after.cents)}. {after.cents ? "Keep or Skip starts it." : ""}</p>
                </div>
              )}
            </aside>
          </>
        )}
      </div>
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => { setGate(false); if (id) void make(id); }} />}
    </div>
  );
}

/** What skipping means for the game and for the tier after. */
function skipText(view: UpgradeView, line: UpgradeLine, run: GuidedRun, step: GuidedStep): string {
  const on = builtOn(line, run.steps, step, hasPixels(view));
  const under = tierLabel(line, on ?? line.tiers[0].id), mine = tierLabel(line, step.tier);
  const next = run.steps.find((s) => s.line === line.id && s.depth === step.depth + 1);
  return `Skip: ${next ? `T${next.depth} will build on ${under} instead, and the` : "the"} game shows ${under} for ${mine}'s levels.`;
}

function List({ run, now }: { run: GuidedRun; now?: string }) {
  const groups: { name: string; steps: GuidedStep[] }[] = [];
  for (const s of run.steps) {
    const idea = run.ideas.find((i) => i.id === s.idea)!;
    const name = idea.group || idea.name;
    if (groups.at(-1)?.name !== name) groups.push({ name, steps: [] });
    groups.at(-1)!.steps.push(s);
  }
  return (
    <section id="list" aria-label="The list" className="max-h-[70vh] space-y-3 self-start overflow-y-auto rounded-xl border border-panel-border bg-panel p-3 text-xs">
      <h2 className="font-semibold">The list</h2>
      {groups.map((g, i) => (
        <div key={i}>
          <h3 className="text-[10px] uppercase tracking-wide text-ink-faint">{g.name}</h3>
          <ol>
            {g.steps.map((s) => (
              <li key={s.id} aria-current={s.id === now ? "step" : undefined} className={cn("flex items-start gap-1.5 rounded px-1 py-1", s.id === now ? "bg-[#3a2a20] text-[#ffb38a]" : isDone(s) ? "text-ink-dim" : "text-ink-faint")}>
                <span className="mt-0.5 shrink-0">{s.state === "kept" || s.state === "fixed" ? <Check size={12} className="text-[#6fd39a]" /> : s.state === "skipped" ? <Minus size={12} /> : s.id === now ? <CircleDot size={12} /> : <Circle size={12} />}</span>
                <span>{nameOf(run, s)}{rowLabel(s.row) !== "default" ? ` ${rowLabel(s.row)}` : ""} · {stateText(s, s.id === now)}{s.state === "kept" && s.builtOn && Number(s.builtOn.slice(1)) < s.depth - 1 ? ` (built on T${s.builtOn.slice(1)})` : ""}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

function Checks({ view, line, step, item }: { view: UpgradeView; line: UpgradeLine; step: GuidedStep; item: InboxItem }) {
  const before = view.arts.get(findLook(line, { ...step.row, tier: step.builtOn ?? "" })?.slot ?? "");
  if (!before) return null;
  const { width, height } = before.images[0], frames = before.images.length, mine = item.frames?.length ?? 1;
  const from = tierLabel(line, step.builtOn!);
  const chips = [
    { ok: item.width === width && item.height === height, good: `Same size, ${width}×${height}`, bad: `${item.width}×${item.height}, but ${from} is ${width}×${height}` },
    { ok: mine === frames, good: `${frames} ${frames === 1 ? "frame" : "frames"}, same as ${from}`, bad: `${mine} ${mine === 1 ? "frame" : "frames"}, but ${from} has ${frames}` },
  ];
  return (
    <ul aria-label="Checks" className="mt-3 flex flex-wrap justify-center gap-2 text-[11px]">
      {chips.map((c) => <li key={c.good} className={cn("flex items-center gap-1 rounded-full px-2 py-0.5", c.ok ? "bg-[#6fd39a]/15 text-[#6fd39a]" : "bg-[#ffd36b]/15 text-[#ffd36b]")}>{c.ok ? <Check size={11} /> : <TriangleAlert size={11} />}{c.ok ? c.good : c.bad}</li>)}
    </ul>
  );
}

/** Recolor: change what each color becomes. Free, and shown right away. */
function Colors({ projectId, run, step, onChange }: { projectId: string; run: GuidedRun; step: GuidedStep; onChange: () => void }) {
  const [colors, setColors] = useState<Awaited<ReturnType<typeof stepColors>>>(null);
  useEffect(() => {
    let live = true;
    void stepColors(projectId, step.id).then((c) => { if (live) setColors(c); });
    return () => { live = false; };
  }, [projectId, step.id, run]);
  if (!colors) return null;
  const set = (was: string, to: string) => {
    const next = nearestColor(to, colors.palette) + was.slice(7);
    changeRun(projectId, (r) => editTier(r, step, { colors: { ...colors.swaps, [was]: next } }));
    onChange();
  };
  const same = !Object.keys(colors.swaps).length;
  return (
    <section aria-label="Colors" className="rounded-xl border border-panel-border bg-panel p-3 text-xs">
      <h3 className="font-semibold">Colors</h3>
      <p className="text-ink-faint">{same ? "Nothing changes yet. Pick new colors, or skip this tier." : "Change any of them. A color becomes the closest one in the palette."}</p>
      <ul className="mt-2 flex flex-wrap gap-3">
        {colors.from.slice(0, 16).map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <span className="h-4 w-4 rounded border border-panel-border" style={{ background: c }} /> →
            <input type="color" aria-label={`New color for ${c}`} value={(colors.swaps[c] ?? c).slice(0, 7)} onChange={(e) => set(c, e.target.value)} className="h-5 w-8 cursor-pointer rounded border border-panel-border bg-transparent" />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Done({ run, projectId }: { run: GuidedRun; projectId: string }) {
  const sum = totals(run);
  return (
    <section aria-label="All done" className="rounded-xl border border-[#6fd39a]/50 bg-panel p-8 text-center text-sm">
      <h2 className="text-lg font-bold">All done</h2>
      <p className="mt-1 text-ink-dim">{sum.kept} kept, {sum.fixed} fixed by hand, {sum.skipped} skipped{sum.parked ? `, ${sum.parked} parked` : ""}. Spent {money(sum.spent)} of about {money(sum.estimated)}.</p>
      <p className="mt-1 text-xs text-ink-faint">Skipped tiers show the one before them in the game.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link href={studioPath(projectId, "export")} className={PRIMARY}>Go to Export</Link>
        <Link href={studioPath(projectId, "upgrades")} className={BTN}>See the lines</Link>
        <button type="button" onClick={() => { if (window.confirm(`Start a new run? Everything you kept stays.${sum.parked ? " Parked ideas are dropped." : ""}`)) removeRun(projectId); }} className={BTN}>Suggest more upgrades</button>
      </div>
    </section>
  );
}
