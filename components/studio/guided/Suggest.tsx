"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Circle, Loader2, Sparkles } from "lucide-react";
import { askAi, guessAskCents } from "@/components/home/ai-ask";
import { SetupAi } from "@/components/home/SetupAi";
import { cn } from "@/components/ui/cn";
import { ideasContext, readGuide, sectionLabel, thinGuide, togglePick, type GameGuide, type GuidedIdea, type GuidedRun, type IdeaSource } from "@/core/game";
import { changeRun } from "@/state/guided";
import { ideaSource, rulesRequest, suggestIdeas } from "@/state/guided-ideas";
import { approve, dismiss, loadGuide, onGuidesChange, suggest } from "@/state/guides";
import { useGame } from "@/state/game-store";
import { onProjectsChange } from "@/state/projects";
import { FIELD, PRIMARY, dollars } from "../RedrawForm";

const BTN = "rounded-lg border border-panel-border bg-panel-sunken px-3 py-1.5 text-xs text-ink hover:bg-panel-raised disabled:opacity-50";
const FROM = "AI, for Guided upgrades";

/** Step 1: one text call reads the project and comes back with ideas to tick. Nothing is drawn. */
export function Suggest({ projectId, run, onNext }: { projectId: string; run?: GuidedRun; onNext: () => void }) {
  const [source, setSource] = useState<IdeaSource | null>(null);
  const [guide, setGuide] = useState<GameGuide | null>(null);
  const [note, setNote] = useState(run?.note ?? "");
  const [busy, setBusy] = useState<"" | "ideas" | "rules">("");
  const [error, setError] = useState("");
  const [gate, setGate] = useState<"" | "ideas" | "rules">("");
  const [anyway, setAnyway] = useState(false);
  const turn = useRef(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const folder = useGame((s) => (s.project?.id === projectId ? s.folder : null));

  const read = useCallback(async () => {
    const got = await ideaSource(projectId, folder);
    setSource(got);
    return got;
  }, [projectId, folder]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => void read(), 50); };
    const onGuide = () => { setGuide(loadGuide(projectId)); soon(); };
    onGuide();
    const offs = [onProjectsChange(soon), onGuidesChange(onGuide)];
    return () => { clearTimeout(timer); offs.forEach((off) => off()); };
  }, [projectId, read]);

  const ask = async () => {
    const mine = ++turn.current;
    setBusy("ideas");
    setError("");
    // Read again now, so the AI sees the project as it is.
    const now = await read();
    const got = now ? await suggestIdeas(projectId, now, note, () => mine === turn.current) : { error: "That project is gone." };
    if (mine !== turn.current) return;
    setBusy("");
    if (got.needKey) setGate("ideas");
    else setError(got.error ?? "");
  };
  const cancel = () => { turn.current++; setBusy(""); };

  const thin = guide ? thinGuide(guide) : null;
  const waiting = guide?.suggestions.filter((s) => s.from === FROM) ?? [];
  const draft = async () => {
    if (!source || !thin) return;
    const want = rulesRequest(thin);
    setBusy("rules");
    setError("");
    const got = await askAi("guide", ideasContext(source), want.request);
    setBusy("");
    if (got.needKey) return setGate("rules");
    if (!got.answer) return setError(got.error ?? "That didn't work.");
    const found = readGuide(JSON.stringify(got.answer));
    const offered = Object.fromEntries(want.sections.flatMap((s) => (found[s] ? [[s, found[s]]] : [])));
    if (!suggest(projectId, offered, FROM)) setError(Object.keys(offered).length ? "Those sections are locked in your Game Guide, or already say this." : "The answer had no rules in it. Try again.");
  };

  const ideas = run?.ideas ?? [];
  const picked = run?.picks.length ?? 0;
  const cents = source ? guessAskCents("upgrades", ideasContext(source).length + note.length) : 0;
  const has = source && [
    { name: "Game Guide", ok: Boolean(source.guide), text: !source.guide ? "Empty. Ideas will be generic." : thin?.rules && thin.colors ? "No Upgrades rules, no colors." : thin?.rules ? "No Upgrades rules yet." : thin?.colors ? "No colors yet." : "Style, colors and Upgrades rules" },
    { name: "Sprites", ok: source.sprites.length > 0, text: source.sprites.length ? `${source.sprites.length} ${source.sprites.length === 1 ? "sprite" : "sprites"}: sizes, animations, tiers you already have` : "No sprites yet." },
    { name: "Game stats", ok: source.stats.length > 0, text: source.stats.length ? `From the game: ${source.stats.slice(0, 4).map((s) => s.name).join(", ")}${source.stats.length > 4 ? ` and ${source.stats.length - 4} more` : ""}` : "Your game doesn't list any yet." },
    { name: "Game notes", ok: source.notes.length > 0, text: source.notes.length ? source.notes.map((n) => n.name).join(", ") : "None found. Add GAME_NOTES.md to the art folder." },
  ];

  return (
    <div className="mt-4 grid gap-5 lg:grid-cols-[17rem_1fr]">
      <section aria-label="What the AI reads" className="space-y-3 self-start rounded-xl border border-panel-border bg-panel p-4 text-sm">
        <h2 className="font-semibold">What the AI reads</h2>
        <ul className="space-y-2">
          {has ? has.map((h) => (
            <li key={h.name} className="flex gap-2">
              {h.ok ? <Check size={15} aria-label="Found" className="mt-0.5 shrink-0 text-[#6fd39a]" /> : <Circle size={13} aria-label="Missing" className="mt-1 shrink-0 text-ink-faint" />}
              <div className="min-w-0"><p className="font-semibold">{h.name}</p><p className="break-words text-xs text-ink-dim">{h.text}</p></div>
            </li>
          )) : <li className="text-xs text-ink-faint">Reading your project…</li>}
        </ul>
        <label className="block text-xs text-ink-dim">A note for the AI (optional)
          <textarea ref={box} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Power-ups only. Keep pickups the same." className={cn(FIELD, "mt-1 h-20")} />
        </label>
        <button type="button" disabled={Boolean(busy) || !source} onClick={() => void ask()} className={cn(PRIMARY, "flex w-full items-center justify-center gap-1.5")}><Sparkles size={14} /> {run ? "Suggest again" : "Suggest ideas"} · {dollars(cents)}</button>
        <p className="text-xs text-ink-faint">Suggesting is one text call. Nothing is drawn.</p>
      </section>

      <div className="min-w-0 space-y-4">
        {error && <p role="alert" className="rounded-lg border border-amber-300/40 px-3 py-2 text-sm text-amber-300">{error}</p>}
        {waiting.map((s) => (
          <section key={s.id} aria-label={`Suggested ${sectionLabel(s.section)}`} className="rounded-xl border border-[#ffb38a]/60 bg-[#3a2a20]/40 p-4 text-sm">
            <p className="text-xs text-ink-dim">For your Game Guide: <b className="text-ink">{sectionLabel(s.section)}</b></p>
            <p className="mt-1 whitespace-pre-wrap">{s.text}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" aria-label={`Approve ${sectionLabel(s.section)}`} onClick={() => approve(projectId, s.id)} className={PRIMARY}>Approve</button>
              <button type="button" aria-label={`Dismiss ${sectionLabel(s.section)}`} onClick={() => dismiss(projectId, s.id)} className={BTN}>Dismiss</button>
            </div>
          </section>
        ))}
        {thin?.thin && !waiting.length && !anyway && busy !== "ideas" && (
          <section aria-label="Thin Game Guide" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#ffd36b]/50 bg-[#3a3220]/50 p-4 text-sm">
            <div className="min-w-[16rem] flex-1"><b>Your Game Guide is thin.</b><p className="text-xs text-ink-dim">{thin.rules && thin.colors ? "No Upgrades rules and no colors" : thin.rules ? "No Upgrades rules" : "No colors"} yet, so ideas will be generic. Drafting them first takes a minute and costs a few cents. You approve what goes in.</p></div>
            <button type="button" disabled={Boolean(busy) || !source} onClick={() => void draft()} className={PRIMARY}>{thin.rules ? "Draft Upgrades rules first" : "Draft colors first"}</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => setAnyway(true)} className={BTN}>{ideas.length ? "Use these anyway" : "Go on anyway"}</button>
          </section>
        )}
        {busy ? (
          <div role="status" className="rounded-xl border border-panel-border bg-panel p-8 text-center text-sm">
            <p className="flex items-center justify-center gap-2 font-semibold"><Loader2 size={16} className="animate-spin text-[#ffb38a]" /> {busy === "rules" ? "Drafting for your Game Guide…" : "Reading your project and writing ideas…"}</p>
            {busy === "ideas" && <><p className="mt-1 text-xs text-ink-faint">If you cancel, the call may still be charged.</p><button type="button" onClick={cancel} className={cn(BTN, "mt-3")}>Cancel</button></>}
          </div>
        ) : ideas.length ? (
          <section aria-label="Ideas">
            <h2 className="font-semibold">{ideas.length} {ideas.length === 1 ? "idea" : "ideas"} for {source?.game ?? "your game"}</h2>
            <p className="text-xs text-ink-dim">Tick the ones you want. You can edit everything on the next step.</p>
            <div className="mt-3 space-y-2">
              {ideas.map((idea) => <Idea key={idea.id} idea={idea} on={Boolean(run?.picks.some((p) => p.idea === idea.id))} onToggle={() => changeRun(projectId, (r) => togglePick(r, idea.id))} />)}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <p className="text-sm text-ink-dim">{picked} of {ideas.length} picked</p>
              <button type="button" disabled={!picked} onClick={onNext} className={cn(PRIMARY, "ml-auto")}>Next: choose and see cost</button>
            </div>
          </section>
        ) : run ? (
          <div className="rounded-xl border border-panel-border bg-panel p-8 text-center text-sm">
            <p className="font-semibold">No new ideas</p>
            <p className="mt-1 text-xs text-ink-dim">Your sprites already have the upgrades the AI would pick. Tell it what you&apos;re after.</p>
            <button type="button" onClick={() => box.current?.focus()} className={cn(BTN, "mt-3")}>Suggest with a note</button>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-panel-border p-8 text-center text-sm text-ink-dim">AI reads what&apos;s on the left and suggests which sprites could get better looks, and at which levels. You pick the ones you like.</div>
        )}
      </div>
      {gate && <SetupAi onClose={() => setGate("")} onSaved={() => { const next = gate; setGate(""); void (next === "rules" ? draft() : ask()); }} />}
    </div>
  );
}

function Idea({ idea, on, onToggle }: { idea: GuidedIdea; on: boolean; onToggle: () => void }) {
  return (
    <label className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 text-sm", on ? "border-[#ffb38a] bg-[#3a2a20]/30" : "border-panel-border bg-panel hover:bg-panel-raised")}>
      <input type="checkbox" aria-label={idea.name} checked={on} onChange={onToggle} className="mt-1 h-4 w-4 shrink-0 accent-[#ffb38a]" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2">
          <b>{idea.name}</b>
          <span className="text-xs text-ink-faint">{idea.group ? `${idea.group} · ` : ""}driven by {idea.drivenBy} · levels {idea.tiers.map((t) => t.from).join(", ")}</span>
          <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[11px]", idea.hasArt ? "bg-[#6fd39a]/15 text-[#6fd39a]" : "bg-[#ffd36b]/15 text-[#ffd36b]")}>{idea.hasArt ? "Has starting art" : "No starting art"}</span>
        </span>
        <span className="mt-1 grid gap-x-4 gap-y-0.5 text-xs text-ink-dim sm:grid-cols-2">
          {idea.tiers.map((t, i) => <span key={i}><b className="text-ink">T{i + 1}</b> {i || idea.hasArt ? t.look : "needs a first drawing"}</span>)}
        </span>
      </span>
    </label>
  );
}
