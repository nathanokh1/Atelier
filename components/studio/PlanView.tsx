"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import JSZip from "jszip";
import { Check, Copy, Download, FileText, FileUp, Gamepad2, Grid3x3, LayoutTemplate, Loader2, MessageSquareText, Plus, Sparkles, X } from "lucide-react";
import { AskBox } from "@/components/assist/AskAtelier";
import { askAi, guessAskCents } from "@/components/home/ai-ask";
import { activeProviders, loadAi } from "@/components/home/ai-settings";
import { SetupAi } from "@/components/home/SetupAi";
import { Hint } from "@/components/ui/Hint";
import { Loading } from "@/components/ui/Loading";
import { cn } from "@/components/ui/cn";
import { planPrompt } from "@/core/assist/requests";
import { MAX_ROWS, PLAN_CATEGORIES, SLOT_STATUS_LABEL, cleanName, guideMarkdown, matchRows, readRow, readRows, rowProblem, rowsFromWords, sequenceFor, type Handshake, type PlanRow } from "@/core/game";
import { importSpriteSheet, sharedStrings, worksheetToRows } from "@/core/game/sprite-sheet";
import { STARTER_SETS } from "@/core/game/starters";
import { addRows } from "@/state/assist";
import type { GameNote } from "@/state/game-finder";
import { gameNotes } from "@/state/game-notes";
import { loadGuide } from "@/state/guides";
import { getProject, loadHandshake, onProjectsChange, type SpriteProject, type SpriteSlot } from "@/state/projects";
import { asksFor, guessCents, planFor, redrawAll } from "@/state/redraw";
import { loadInbox, onInboxChange } from "@/state/review-inbox";
import { studioPath } from "@/state/studio";
import { FIELD, dollars } from "./RedrawForm";

const PRIMARY = "flex items-center gap-1.5 rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40";
const SECONDARY = "flex items-center gap-1.5 rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink hover:bg-panel-raised disabled:opacity-40";
const NOTES_LIMIT = 30_000;

type StartId = "describe" | "game" | "notes" | "other" | "sheet" | (typeof STARTER_SETS)[number]["id"];

/** A list being worked on outlives a visit to another page. */
const drafts = new Map<string, { start: StartId | null; rows: PlanRow[]; words: string }>();

/**
 * The Plan page, one path: where to start, check the list, draw. Whatever the
 * start, it fills the same list, and nothing is added or drawn until step 3.
 */
export function PlanView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<SpriteProject | undefined>(undefined);
  const [waiting, setWaiting] = useState(0);
  const [handshake, setHandshake] = useState<Handshake | null>(null);
  const [notes, setNotes] = useState<GameNote[]>([]);
  const saved = drafts.get(projectId);
  const [start, setStart] = useState<StartId | null>(saved?.start ?? null);
  const [rows, setRows] = useState<PlanRow[]>(saved?.rows ?? []);
  const [words, setWords] = useState(saved?.words ?? "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [hints, setHints] = useState<string[]>([]);
  const [gate, setGate] = useState<(() => void) | null>(null);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    const read = () => setProject(getProject(projectId));
    read();
    return onProjectsChange(read);
  }, [projectId]);
  useEffect(() => {
    const read = () => setWaiting(loadInbox().filter((item) => item.projectId === projectId).length);
    read();
    return onInboxChange(read);
  }, [projectId]);
  const connected = Boolean(project?.game?.connected);
  useEffect(() => {
    if (!connected) return;
    void loadHandshake(projectId).then((h) => setHandshake(h ?? null));
    void gameNotes(projectId).then(setNotes);
  }, [projectId, connected]);
  useEffect(() => { drafts.set(projectId, { start, rows, words }); }, [projectId, start, rows, words]);

  if (!project) return <Loading label="Loading the plan…" />;
  const counts = project.slots.reduce<Record<string, number>>((acc, slot) => ({ ...acc, [slot.status]: (acc[slot.status] ?? 0) + 1 }), {});

  const fill = (next: PlanRow[], notices: string[] = []) => {
    setError("");
    setHints(notices);
    setRows(matchRows(next, project.slots));
    // The list is below the cards: bring it into view once it is there.
    requestAnimationFrame(() => list.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const choose = (id: StartId) => {
    setStart(id);
    setError("");
    if (id === "game" && handshake) {
      fill(handshake.sprites.map((s) => readRow({ ...s, frames: s.frames?.length ?? 1 })).filter((r): r is PlanRow => Boolean(r)));
      return;
    }
    const set = STARTER_SETS.find((s) => s.id === id);
    if (set) fill(set.slots.map((s) => readRow({ ...s, frames: s.sequence === "animation" ? 4 : 1 })).filter((r): r is PlanRow => Boolean(r)));
  };

  const context = (extra: string) => {
    const guide = guideMarkdown(loadGuide(projectId), project.name).trim();
    return `Game: ${project.name}\nSprites it has: ${project.slots.map((s) => s.name).join(", ") || "none"}\n\n${guide}${extra ? `\n\nNotes:\n${extra}` : ""}`;
  };
  const makeList = async (request: string, extra = "") => {
    setBusy("Making the list");
    setError("");
    const got = await askAi("plan", context(extra), request);
    setBusy("");
    if (got.needKey) return setGate(() => () => void makeList(request, extra));
    const found = got.answer ? readRows(JSON.stringify(got.answer)) : [];
    if (!found.length) return setError(got.error ?? "No list came back. Say a little more, then try again.");
    fill(found);
  };
  /** Text that already holds a list is read as it is; notes in plain words go to AI. */
  const readAnswer = (text: string) => {
    const found = readRows(text);
    if (found.length) fill(found);
    else setError("There was no sprite list in that. Ask the AI to answer in the shape the prompt shows.");
  };
  const readSheet = async (file: File) => {
    try {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const sheet = zip.file("xl/worksheets/sheet1.xml");
      if (!sheet) throw new Error("The workbook has no Sprites sheet.");
      const shared = zip.file("xl/sharedStrings.xml");
      const read = importSpriteSheet(worksheetToRows(await sheet.async("string"), shared ? sharedStrings(await shared.async("string")) : []));
      fill(read.slots.map((s) => readRow({ ...s, frames: s.sequence === "animation" ? 4 : 1 })).filter((r): r is PlanRow => Boolean(r)), read.notes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That workbook could not be read.");
    }
  };

  const cards: { id: StartId; icon: React.ReactNode; label: string; line: string; hint: string; off?: boolean }[] = [
    { id: "describe", icon: <MessageSquareText size={17} />, label: "Describe it", line: "Say what you need. AI makes the list.", hint: "Write it in your own words, such as “a cave level with bats and gems”. AI turns it into a list you can change. It costs about a cent, and nothing is drawn yet." },
    { id: "game", icon: <Gamepad2 size={17} />, label: "From your game", line: handshake ? `${handshake.sprites.length} sprites found in its code.` : "Connect your game first.", hint: "The sprites Atelier found in your game when you connected it. They're in the Library already, so tick the ones you want AI to redraw.", off: !handshake },
    { id: "notes", icon: <FileText size={17} />, label: "Game notes", line: "Use a design document.", hint: "Any text or .md file about your game: a design document, a README or a to-do list. AI reads it and lists the sprites it mentions." },
    { id: "other", icon: <Sparkles size={17} />, label: "From another AI", line: "Copy a prompt, bring back the answer.", hint: "Best when a Claude project or another chat already knows your game. Copy Atelier's prompt into it, then paste its answer here. Free in Atelier." },
    { id: "sheet", icon: <Grid3x3 size={17} />, label: "Spreadsheet", line: "Download it, fill it in, upload it.", hint: "An Excel file with one sprite per row. Good for a long list, or for filling in with someone else." },
    ...STARTER_SETS.map((s) => ({ id: s.id, icon: <LayoutTemplate size={17} />, label: s.label, line: `${s.slots.length} sprites: ${s.blurb}`, hint: "A ready-made list for this kind of game. Untick what you don't need and add your own." })),
  ];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-5">
      <div>
        <h1 className="text-xl font-bold">Plan</h1>
        <p className="mt-1 text-sm text-ink-dim">
          {project.slots.length} sprites in the <Link href={studioPath(projectId, "library")} className="text-accent underline">Library</Link>
          {Object.keys(counts).length > 0 && `: ${Object.entries(counts).map(([status, n]) => `${n} ${SLOT_STATUS_LABEL[status as keyof typeof SLOT_STATUS_LABEL] ?? status}`).join(", ")}`}.
          {waiting > 0 && <> <Link href={studioPath(projectId, "review")} className="text-accent underline">{waiting} waiting on Review</Link>.</>}
        </p>
      </div>

      <section aria-label="Where should we start?" className="space-y-3">
        <h2 className="font-semibold"><span className="text-[#ffb38a]">1.</span> Where should we start?</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => (
            <div key={c.id} className="relative">
              <button type="button" disabled={c.off || Boolean(busy)} aria-pressed={start === c.id} onClick={() => choose(c.id)} className={cn("flex h-full w-full flex-col items-start gap-1 rounded-xl border p-4 pr-9 text-left disabled:opacity-50", start === c.id ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border bg-panel hover:border-[#ffb38a]")}>
                <span className="flex items-center gap-2 text-sm font-semibold"><span className="text-[#ffb38a]">{c.icon}</span> {c.label}</span>
                <span className="text-xs text-ink-dim">{c.line}</span>
              </button>
              <span className="absolute right-3 top-3"><Hint about={c.label}>{c.hint}</Hint></span>
            </div>
          ))}
        </div>
        {!connected && <p className="text-xs text-ink-faint">Making art for a game? <Link href={studioPath(projectId)} className="text-accent underline">Connect it on Overview</Link> to plan from its code.</p>}

        {start === "describe" && (
          <Box label="Describe it">
            <textarea aria-label="What do you need?" value={words} onChange={(e) => setWords(e.target.value)} placeholder="A cave level: bats, gems in three colors, a torch that flickers" className={cn(FIELD, "h-24")} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!words.trim() || Boolean(busy)} onClick={() => void makeList(words)} className={PRIMARY}><Sparkles size={15} /> Make the list · {dollars(guessAskCents("plan", context("").length + words.length))}</button>
              <button type="button" disabled={!words.trim() || Boolean(busy)} title="Splits what you wrote at the commas" onClick={() => { const found = rowsFromWords(words); if (found.length) fill(found); else setError("List the sprites with commas between them."); }} className={SECONDARY}>Split at commas, free</button>
            </div>
          </Box>
        )}
        {start === "notes" && (
          <Box label="Game notes">
            {notes.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="text-ink-dim">Found in your game: {notes.map((n) => n.name).join(", ")}.</span>
                <button type="button" disabled={Boolean(busy)} onClick={() => void makeList("List the sprites these notes call for.", notes.map((n) => n.text).join("\n\n").slice(0, NOTES_LIMIT))} className={PRIMARY}><Sparkles size={15} /> Use these · {dollars(guessAskCents("plan", context(notes.map((n) => n.text).join("\n\n").slice(0, NOTES_LIMIT)).length))}</button>
              </div>
            )}
            <Upload label="Upload your notes" accept=".md,.markdown,.txt" onFile={async (f) => { const text = (await f.text()).slice(0, NOTES_LIMIT); const found = readRows(text); if (found.length) fill(found); else await makeList(`List the sprites these notes call for.`, text); }} disabled={Boolean(busy)} />
            <p className="text-xs text-ink-faint">A .md or .txt file. AI reads it, for about a cent. A file that already has a table of sprites is read for free.</p>
          </Box>
        )}
        {start === "other" && <OtherAi prompt={planPrompt(project.name, guideMarkdown(loadGuide(projectId), project.name))} onText={readAnswer} />}
        {start === "sheet" && (
          <Box label="Spreadsheet">
            <div className="flex flex-wrap gap-2">
              <a href="/handoff/atelier-sprite-sheet.xlsx" download className={SECONDARY}><Download size={15} /> Download the spreadsheet</a>
              <Upload label="Upload it filled in" accept=".xlsx" onFile={readSheet} />
            </div>
          </Box>
        )}
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-ink-dim"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> {busy}…</p>}
        {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
      </section>

      <section ref={list} aria-label="Check the list" className="space-y-3">
        <h2 className="font-semibold"><span className="text-[#ffb38a]">2.</span> Check the list</h2>
        {rows.length ? <Rows rows={rows} slots={project.slots} onChange={setRows} /> : (
          <p className="rounded-lg border border-dashed border-panel-border p-4 text-sm text-ink-dim">Pick a start above and your sprites show here. <button type="button" onClick={() => setRows([blank([])])} className="text-accent underline">Or type them in yourself</button>.</p>
        )}
        {hints.length > 0 && (
          <details className="rounded-lg border border-panel-border px-3 py-2 text-xs text-ink-dim">
            <summary className="cursor-pointer">{hints.length} {hints.length === 1 ? "row needs" : "rows need"} a look</summary>
            {hints.map((note) => <p key={note} className="mt-1">{note}</p>)}
          </details>
        )}
      </section>

      <Draw project={project} rows={rows} onAdded={() => setRows([])} onNeedKey={(then) => setGate(() => then)} />

      <AskBox placeholder="Add three enemies for the ice level" />
      {gate && <SetupAi onClose={() => setGate(null)} onSaved={() => { const then = gate; setGate(null); then(); }} />}
    </div>
  );
}

function Box({ label, children }: { label: string; children: React.ReactNode }) {
  return <div role="group" aria-label={label} className="space-y-3 rounded-xl border border-panel-border bg-panel p-4">{children}</div>;
}

function Upload({ label, accept, onFile, disabled }: { label: string; accept: string; onFile: (file: File) => Promise<void> | void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => input.current?.click()} className={cn(SECONDARY, "w-fit")}><FileUp size={15} /> {label}</button>
      <input ref={input} type="file" aria-label={`${label} file`} accept={accept} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onFile(f); }} />
    </>
  );
}

function OtherAi({ prompt, onText }: { prompt: string; onText: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState("");
  return (
    <Box label="From another AI">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>Paste this prompt into an AI chat that knows your game.</span>
        <button type="button" onClick={() => void navigator.clipboard.writeText(prompt).then(() => setCopied(true))} className={SECONDARY}><Copy size={14} /> {copied ? "Copied" : "Copy the prompt"}</button>
      </div>
      <textarea aria-label="Paste the answer" value={text} onChange={(e) => setText(e.target.value)} placeholder="Then paste its answer here" className={cn(FIELD, "h-24 font-mono text-xs")} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!text.trim()} onClick={() => onText(text)} className={PRIMARY}>Use this answer</button>
        <Upload label="Upload the answer" accept=".md,.markdown,.txt,.json" onFile={async (f) => onText(await f.text())} />
      </div>
    </Box>
  );
}

const blank = (rows: PlanRow[]): PlanRow => {
  let n = rows.length + 1;
  while (rows.some((r) => r.name === `sprite_${n}`)) n++;
  return { include: true, name: `sprite_${n}`, category: "Item", width: 16, height: 16, frames: 1, prompt: "" };
};

function Rows({ rows, slots, onChange }: { rows: PlanRow[]; slots: SpriteSlot[]; onChange: (rows: PlanRow[]) => void }) {
  const set = (i: number, change: Partial<PlanRow>) => onChange(rows.map((r, n) => (n === i ? { ...r, ...change } : r)));
  const all = rows.every((r) => r.include);
  const categories = [...new Set([...PLAN_CATEGORIES, ...slots.map((s) => s.category), ...rows.map((r) => r.category)])];
  const small = "rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs text-ink";
  return (
    <div className="overflow-hidden rounded-xl border border-panel-border bg-panel">
      <div className="max-h-[26rem] overflow-auto">
        <table className="w-full min-w-[42rem] text-left text-sm">
          <thead className="sticky top-0 z-10 bg-panel-raised text-xs text-ink-faint">
            <tr>
              <th className="px-3 py-2"><input type="checkbox" aria-label="Include every sprite" checked={all} onChange={() => onChange(rows.map((r) => ({ ...r, include: !all })))} /></th>
              <th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium">Kind</th><th className="py-2 pr-3 font-medium">Size</th><th className="py-2 pr-3 font-medium">Frames</th><th className="py-2 pr-3 font-medium">What it looks like</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const problem = r.include ? rowProblem(r, rows) : undefined;
              return (
                <tr key={i} className={cn("border-t border-panel-border align-top", !r.include && "text-ink-faint")}>
                  <td className="px-3 py-2"><input type="checkbox" aria-label={`Include ${r.name}`} checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} /></td>
                  <td className="py-1.5 pr-3">
                    <input aria-label={`Name of sprite ${i + 1}`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} onBlur={() => { const name = cleanName(r.name); const [m] = matchRows([{ ...r, name }], slots); set(i, { name, slotId: m.slotId }); }} className={cn(small, "w-40 font-mono text-xs")} />
                    {r.slotId && <p className="mt-0.5 text-[11px] text-ink-faint">In the Library already</p>}
                    {problem && <p className="mt-0.5 text-[11px] text-amber-300">{problem}</p>}
                  </td>
                  <td className="py-1.5 pr-3"><select aria-label={`Kind of ${r.name}`} disabled={Boolean(r.slotId)} value={r.category} onChange={(e) => set(i, { category: e.target.value })} className={cn(small, "disabled:opacity-60")}>{categories.map((c) => <option key={c}>{c}</option>)}</select></td>
                  <td className="whitespace-nowrap py-1.5 pr-3">
                    <Num label={`Width of ${r.name}`} value={r.width} max={512} disabled={Boolean(r.slotId)} onChange={(width) => set(i, { width })} /> × <Num label={`Height of ${r.name}`} value={r.height} max={512} disabled={Boolean(r.slotId)} onChange={(height) => set(i, { height })} />
                  </td>
                  <td className="py-1.5 pr-3"><Num label={`Frames of ${r.name}`} value={r.frames} max={32} onChange={(frames) => set(i, { frames })} /></td>
                  <td className="w-full py-1.5 pr-3"><input aria-label={`What ${r.name} looks like`} value={r.prompt} maxLength={1000} onChange={(e) => set(i, { prompt: e.target.value })} placeholder="Optional" className={cn(small, "w-full text-xs")} /></td>
                  <td className="py-2 pr-3"><button type="button" aria-label={`Take ${r.name} off the list`} onClick={() => onChange(rows.filter((_, n) => n !== i))} className="text-ink-faint hover:text-ink"><X size={14} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3 border-t border-panel-border px-3 py-2 text-xs text-ink-dim">
        <button type="button" disabled={rows.length >= Math.max(MAX_ROWS, slots.length + MAX_ROWS)} onClick={() => onChange([...rows, blank(rows)])} className="flex items-center gap-1 hover:text-ink"><Plus size={13} /> Add a sprite</button>
        <button type="button" onClick={() => onChange([])} className="hover:text-ink">Clear the list</button>
        <span className="ml-auto">{rows.filter((r) => r.include).length} of {rows.length} picked</span>
      </div>
    </div>
  );
}

/** A number that can be emptied while typing. */
function Num({ label, value, max, disabled, onChange }: { label: string; value: number; max: number; disabled?: boolean; onChange: (n: number) => void }) {
  return <input aria-label={label} type="number" min={1} max={max} disabled={disabled} value={value || ""} onChange={(e) => onChange(Math.min(max, Math.max(0, Math.round(Number(e.target.value) || 0))))} onBlur={() => { if (!value) onChange(1); }} className="w-14 rounded border border-panel-border bg-panel-sunken px-1.5 py-1 text-xs text-ink disabled:opacity-60" />;
}

/** A row as a sprite, for its cost, before it is in the Library. */
const asSlot = (r: PlanRow): SpriteSlot => ({ id: `new:${r.name}`, name: r.name, category: r.category, width: r.width, height: r.height, sequence: sequenceFor(r.frames), plan: "new", status: "planned", prompt: r.prompt || undefined });

function Draw({ project, rows, onAdded, onNeedKey }: { project: SpriteProject; rows: PlanRow[]; onAdded: () => void; onNeedKey: (then: () => void) => void }) {
  const picked = useMemo(() => rows.filter((r) => r.include), [rows]);
  const broken = picked.some((r) => rowProblem(r, rows) || !r.width || !r.height || !r.frames);
  const fresh = picked.filter((r) => !r.slotId);
  const [cost, setCost] = useState<{ cents: number; can: number; cannot: { name: string; why: string }[] }>({ cents: 0, can: 0, cannot: [] });
  const [run, setRun] = useState<{ total: number; done: number; failed: { name: string; error: string }[]; going: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [left, setLeft] = useState(0);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);

  const prepare = (slots: SpriteSlot[]) => {
    const row = (s: SpriteSlot) => picked.find((r) => r.slotId === s.id || (!r.slotId && r.name === s.name));
    // A sprite that's already there is redrawn from how it looks now, plus what the list says about it.
    return asksFor(project.id, slots, { source: "Plan", note: (s) => (row(s)?.slotId ? row(s)!.prompt : ""), frames: (s) => row(s)?.frames });
  };
  const existing = () => picked.flatMap((r) => project.slots.find((s) => s.id === r.slotId) ?? []);

  // Reading every sprite takes a moment, so wait until the typing stops.
  useEffect(() => {
    if (!picked.length || broken) return setCost({ cents: 0, can: 0, cannot: [] });
    let live = true;
    const t = setTimeout(() => void prepare([...existing(), ...fresh.map(asSlot)]).then((asks) => {
      if (!live) return;
      const provider = activeProviders()[0] ?? "anthropic";
      const plans = asks.map((ask) => ({ ask, why: planFor(ask).problem }));
      const able = plans.filter((p) => !p.why);
      const ai = loadAi();
      setLeft(Math.max(0, ai.monthlyCap * 100 - ai.spentCents));
      setCost({ cents: able.reduce((n, p) => n + guessCents(p.ask, provider), 0), can: able.length, cannot: plans.filter((p) => p.why).map((p) => ({ name: p.ask.slot.name, why: p.why! })) });
    }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [picked, broken, project]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = () => {
    const made = addRows(project.id, fresh);
    setRun(null);
    setMessage(`Added ${made.length} to the Library.`);
    onAdded();
  };
  const draw = async () => {
    const provider = activeProviders()[0];
    if (!provider) return onNeedKey(() => void draw());
    stop.current = false;
    setMessage("");
    const slots = [...existing(), ...addRows(project.id, fresh)];
    const asks = (await prepare(slots)).filter((a) => !planFor(a).problem);
    setRun({ total: asks.length, done: 0, failed: [], going: true });
    onAdded();
    await redrawAll(asks, provider, ({ slot }, result) => setRun((r) => r && (result.item ? { ...r, done: r.done + 1 } : { ...r, failed: [...r.failed, { name: slot.name, error: result.error ?? "Draft failed." }] })), () => stop.current);
    setRun((r) => r && { ...r, going: false });
  };

  return (
    <section aria-label="Draw" className="space-y-3">
      <h2 className="font-semibold"><span className="text-[#ffb38a]">3.</span> Draw</h2>
      <div className="space-y-3 rounded-xl border border-panel-border bg-panel p-4 text-sm">
        {run ? (
          <div role="status" className="space-y-2">
            <div className="h-1.5 overflow-hidden rounded bg-panel-sunken"><div className="h-full bg-[#ffb38a] transition-all" style={{ width: `${((run.done + run.failed.length) / Math.max(1, run.total)) * 100}%` }} /></div>
            <p>{run.going ? `Drawing ${run.done + run.failed.length} of ${run.total}. Stay on this page until it's done.` : `${run.done} of ${run.total} drawn.`} {run.done > 0 && <Link href={studioPath(project.id, "review")} className="text-accent underline">See them on Review</Link>}</p>
            {run.failed.length > 0 && <ul className="space-y-0.5 text-xs text-amber-300">{run.failed.map((f) => <li key={f.name}><span className="font-mono">{f.name}</span>: {f.error}</li>)}</ul>}
            {run.going ? <button type="button" onClick={() => { stop.current = true; }} className={SECONDARY}>Stop after these</button> : <button type="button" onClick={() => setRun(null)} className={SECONDARY}>Plan more</button>}
          </div>
        ) : (
          <>
            <p className="text-ink-dim">
              {!picked.length ? "Pick at least one sprite in the list." : broken ? "Fix the rows marked above first." : <>{cost.can} {cost.can === 1 ? "sprite" : "sprites"}, {dollars(cost.cents)}. <span className="text-ink-faint">An estimate. ${(left / 100).toFixed(2)} is left this month. Drawings wait on Review, so you choose what to keep.</span></>}
            </p>
            {!broken && cost.cents > left && cost.can > 0 && <p className="text-xs text-[#ffd36b]">This may reach your cap before it finishes. Drawing stops there.</p>}
            {cost.cannot.length > 0 && (
              <details className="text-xs text-ink-dim"><summary className="cursor-pointer">{cost.cannot.length} can&apos;t be drawn by AI</summary>
                <ul className="mt-1 space-y-0.5">{cost.cannot.map((c) => <li key={c.name}><span className="font-mono text-ink">{c.name}</span>: {c.why}</li>)}</ul>
              </details>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!fresh.length || broken} onClick={add} className={SECONDARY}>Add {fresh.length} to the Library only</button>
              <button type="button" disabled={!cost.can || broken} onClick={() => void draw()} className={PRIMARY}><Sparkles size={15} /> Draw {cost.can} with AI</button>
            </div>
          </>
        )}
        {message && <p role="status" className="flex items-center gap-2 text-[#6fd39a]"><Check size={15} /> {message}</p>}
      </div>
    </section>
  );
}
