"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Check, Copy, FileUp, Loader2, Lock, LockOpen, Pencil, Share2, Sparkles, X } from "lucide-react";
import { askAi, guessAskCents } from "@/components/home/ai-ask";
import { SetupAi } from "@/components/home/SetupAi";
import { cn } from "@/components/ui/cn";
import { guidePrompt } from "@/core/assist/requests";
import { desktop } from "@/core/desktop";
import { GUIDE_FILE, GUIDE_SECTIONS, SECTION_MAX, guideFromSprites, guideIsEmpty, guideMarkdown, readGuide, sectionLabel, type GameGuide as Guide, type GuideSectionId } from "@/core/game";
import type { GameNote } from "@/state/game-finder";
import { gameNotes } from "@/state/game-notes";
import { hasWritePermission } from "@/state/game-folder";
import { useGame } from "@/state/game-store";
import { approve, approveAll, dismiss, guideFileStale, loadGuide, onGuidesChange, ownGuide, readGuideFile, setSection, setSectionLocked, sharedWith, suggest, giveGuide, writeGuideFile } from "@/state/guides";
import { loadHandshake, loadProjects, type SpriteProject } from "@/state/projects";
import { SANDBOX_ID } from "@/state/studio";
import { dollars } from "./RedrawForm";

const BTN = "flex items-center gap-1.5 rounded-lg border border-panel-border bg-panel-sunken px-3 py-1.5 text-xs text-ink hover:bg-panel-raised disabled:opacity-50";
const PRIMARY = "flex items-center gap-1.5 rounded-lg bg-[#ffb38a] px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50";

/**
 * The Game Guide: how this game's art should look, in short sections, sent with
 * every AI drawing. AI and files only suggest; the user approves.
 */
export function GameGuide({ project }: { project: SpriteProject }) {
  const id = project.id;
  const [guide, setGuide] = useState<Guide>({ id: "", sections: {}, suggestions: [] });
  const [shared, setShared] = useState<string[]>([]);
  const [stale, setStale] = useState(false);
  const [editing, setEditing] = useState<GuideSectionId | null>(null);
  const [panel, setPanel] = useState<"" | "bring" | "use">("");
  const [notes, setNotes] = useState<GameNote[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [gate, setGate] = useState(false);
  const [claude, setClaude] = useState(false);
  const [cents, setCents] = useState(0);
  const folder = useGame((s) => (s.project?.id === id ? s.folder : null));
  const connected = Boolean(project.game?.connected);

  const read = useCallback(() => {
    setGuide(loadGuide(id));
    setShared(sharedWith(id));
    setStale(guideFileStale(id));
  }, [id]);
  useEffect(() => {
    read();
    return onGuidesChange(read);
  }, [read]);
  useEffect(() => { void gameNotes(id).then(setNotes); }, [id, connected]);
  useEffect(() => { void desktop()?.setup.available().then(setClaude); }, []);
  // Someone's AI may have written GAME_GUIDE.md in the game since last time.
  useEffect(() => {
    if (folder) void hasWritePermission(folder).then((ok) => (ok ? readGuideFile(id, folder) : 0)).catch(() => 0);
  }, [folder, id]);

  const facts = useCallback(async () => {
    const found = guideFromSprites(project.name, project.slots, project.palette, connected ? await loadHandshake(id) : null);
    return `Game: ${project.name}\n\nFrom its sprites:\n${Object.entries(found).map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${notes.map((n) => `--- ${n.name}\n${n.text}`).join("\n\n")}`;
  }, [project, notes, connected, id]);
  useEffect(() => { void facts().then((f) => setCents(guessAskCents("guide", f.length))); }, [facts]);

  const empty = guideIsEmpty(guide);
  /** A first draft goes in as suggestions too, so nothing is decided for the user. */
  const offer = (sections: Partial<Record<GuideSectionId, string>>, from: string) => {
    const n = suggest(id, sections, from);
    setMessage(n ? null : { text: Object.keys(sections).length ? "That says what your guide already says." : "There was no guide in that. Ask the AI to use the headings from the prompt.", bad: !Object.keys(sections).length });
    if (n) setPanel("");
  };
  const during = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try {
      await job();
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    } finally {
      setBusy("");
    }
  };
  const write = () => during("Writing", async () => {
    const got = await askAi("guide", await facts(), empty ? "Write this game's art guide." : `Improve this game's art guide. Return only the sections worth changing.\n\nThe guide now:\n${guideMarkdown(guide, project.name)}`);
    if (got.needKey) return setGate(true);
    if (!got.answer) return setMessage({ text: got.error ?? "That didn't work.", bad: true });
    offer(readGuide(JSON.stringify(got.answer)), "AI, from your game");
  });
  const withoutAi = () => during("Reading", async () => offer(guideFromSprites(project.name, project.slots, project.palette, connected ? await loadHandshake(id) : null), "Your sprites"));
  const withClaude = () => during("Claude is reading your game", async () => {
    const got = await desktop()!.setup.writeGuide(id);
    if (got.cancelled) return;
    if (!got.ok) return setMessage({ text: got.message, bad: true });
    offer(readGuide(got.message), "Claude Code");
  });
  const saveFile = () => during("Saving", async () => {
    await writeGuideFile(id, folder!);
    setMessage({ text: `Saved as ${GUIDE_FILE} in ${project.game?.folderLabel ?? "your art folder"}.` });
  });

  return (
    <section aria-label="Game Guide" className="rounded-xl border border-panel-border bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-panel-border px-5 py-3">
        <BookOpen size={15} className="text-[#ffb38a]" /><h2 className="text-sm font-semibold">Game Guide</h2>
        {shared.length > 0 && <span className="rounded-full bg-panel-raised px-2 py-0.5 text-[11px] text-ink-dim">Shared with {shared.join(", ")}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" aria-expanded={panel === "bring"} onClick={() => setPanel(panel === "bring" ? "" : "bring")} className={BTN}><FileUp size={13} /> Bring one in</button>
          {!empty && <button type="button" aria-expanded={panel === "use"} onClick={() => setPanel(panel === "use" ? "" : "use")} className={BTN}><Share2 size={13} /> Use in another project</button>}
          {!empty && folder && stale && <button type="button" disabled={Boolean(busy)} onClick={() => void saveFile()} className={BTN}>Save in the game&apos;s folder</button>}
        </div>
      </div>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-dim">How your game&apos;s art should look. Atelier sends it with every AI drawing, so a few words are enough when you ask for a sprite.</p>

        {panel === "bring" && <BringIn name={project.name} onText={(t, from) => offer(readGuide(t), from)} />}
        {panel === "use" && <UseElsewhere id={id} onDone={(text) => { setPanel(""); setMessage({ text }); }} />}

        {guide.suggestions.length > 0 && (
          <div role="region" aria-label="Suggestions" className="space-y-2 rounded-xl border border-[#ffb38a]/60 bg-[#3a2a20]/40 p-3">
            <div className="flex items-center gap-2 text-sm"><span className="font-semibold">{guide.suggestions.length === 1 ? "1 suggestion" : `${guide.suggestions.length} suggestions`}</span>
              {guide.suggestions.length > 1 && <button type="button" onClick={() => approveAll(id)} className={cn(PRIMARY, "ml-auto")}>Approve all</button>}
            </div>
            {guide.suggestions.map((s) => (
              <div key={s.id} className="rounded-lg bg-panel p-3 text-sm">
                <p className="text-xs text-ink-faint"><span className="font-semibold text-ink">{sectionLabel(s.section)}</span> · {s.mode === "add" ? "adds" : guide.sections[s.section]?.text ? "replaces what's there" : "new"} · {s.from}</p>
                <p className="mt-1 whitespace-pre-wrap">{s.text}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" aria-label={`Approve ${sectionLabel(s.section)}`} onClick={() => approve(id, s.id)} className={PRIMARY}><Check size={13} /> Approve</button>
                  <button type="button" aria-label={`Dismiss ${sectionLabel(s.section)}`} onClick={() => dismiss(id, s.id)} className={BTN}>Dismiss</button>
                </div>
              </div>
            ))}
          </div>
        )}

        <dl className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          {GUIDE_SECTIONS.map((s) => {
            const now = guide.sections[s.id];
            return (
              <div key={s.id} className="min-w-0 rounded-lg border border-panel-border p-3">
                <dt className="flex items-center gap-1 text-xs font-semibold text-ink">
                  {s.label}
                  <span className="ml-auto flex">
                    <button type="button" aria-label={`${now?.locked ? "Unlock" : "Lock"} ${s.label}`} aria-pressed={Boolean(now?.locked)} title={now?.locked ? "Locked: nothing can suggest changes to it" : "Lock it, so nothing can suggest changes to it"} onClick={() => setSectionLocked(id, s.id, !now?.locked)} className={cn("rounded p-1 hover:text-ink", now?.locked ? "text-[#ffb38a]" : "text-ink-faint")}>{now?.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
                    <button type="button" aria-label={`Edit ${s.label}`} onClick={() => setEditing(editing === s.id ? null : s.id)} className="rounded p-1 text-ink-faint hover:text-ink"><Pencil size={13} /></button>
                  </span>
                </dt>
                <dd className="mt-1 text-sm">
                  {editing === s.id
                    ? <Edit label={s.label} hint={s.hint} text={now?.text ?? ""} onSave={(t) => { setSection(id, s.id, t); setEditing(null); }} onCancel={() => setEditing(null)} />
                    : now?.text ? <p className="whitespace-pre-wrap break-words text-ink-dim">{now.text}</p> : <p className="text-ink-faint">{s.hint}</p>}
                </dd>
              </div>
            );
          })}
        </dl>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={Boolean(busy)} onClick={() => void write()} className={PRIMARY}><Sparkles size={13} /> {empty ? "Write it with AI" : "Suggest improvements"} · {dollars(cents)}</button>
          {claude && connected && <button type="button" disabled={Boolean(busy)} onClick={() => void withClaude()} className={BTN}>Write it with Claude Code</button>}
          {empty && project.slots.length > 0 && <button type="button" disabled={Boolean(busy)} onClick={() => void withoutAi()} className={BTN}>Start from my sprites, no AI</button>}
          {busy && <span role="status" className="flex items-center gap-2 text-xs text-ink-dim"><Loader2 size={14} className="animate-spin text-[#ffb38a]" /> {busy}…</span>}
        </div>
        <p className="text-xs text-ink-faint">{notes.length ? `AI reads your sprite list and these notes from your game: ${notes.map((n) => n.name).join(", ")}.` : "AI reads your sprite list. Connect a game with a README or design notes and it reads those too."} You approve every change.</p>
        {message && <p role={message.bad ? "alert" : "status"} className={cn("text-sm", message.bad ? "text-amber-300" : "text-[#6fd39a]")}>{message.text}</p>}
      </div>
      {gate && <SetupAi onClose={() => setGate(false)} onSaved={() => { setGate(false); void write(); }} />}
    </section>
  );
}

function Edit({ label, hint, text, onSave, onCancel }: { label: string; hint: string; text: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(text);
  return (
    <div>
      <textarea autoFocus aria-label={label} value={value} maxLength={SECTION_MAX} placeholder={hint} onChange={(e) => setValue(e.target.value)} className="h-28 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
      <div className="mt-1 flex items-center gap-2">
        <button type="button" onClick={() => onSave(value)} className={PRIMARY}>Save</button>
        <button type="button" onClick={onCancel} className={BTN}>Cancel</button>
        <span className="ml-auto text-[11px] text-ink-faint">{value.length}/{SECTION_MAX}</span>
      </div>
    </div>
  );
}

/** From another AI, or from a file: copy a prompt, then paste or upload what comes back. */
function BringIn({ name, onText }: { name: string; onText: (text: string, from: string) => void }) {
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <div role="region" aria-label="Bring in a Game Guide" className="space-y-3 rounded-xl bg-panel-sunken p-4 text-sm">
      <p><span className="font-semibold">1.</span> Copy this prompt into any AI chat that knows your game, such as a Claude project.</p>
      <button type="button" onClick={() => void navigator.clipboard.writeText(guidePrompt(name, null)).then(() => setCopied(true))} className={BTN}><Copy size={13} /> {copied ? "Copied. Paste it into your AI" : "Copy the prompt"}</button>
      <p><span className="font-semibold">2.</span> Bring its answer back here.</p>
      <textarea aria-label="Paste the guide" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the answer" className="h-24 w-full rounded-lg border border-panel-border bg-panel px-3 py-2 text-sm text-ink" />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!text.trim()} onClick={() => onText(text, "What you pasted")} className={PRIMARY}>Use this</button>
        <button type="button" onClick={() => file.current?.click()} className={BTN}><FileUp size={13} /> Upload a .md file</button>
        <input ref={file} type="file" aria-label="Game Guide file" accept=".md,.markdown,.txt,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onText(await f.text(), f.name); }} />
      </div>
    </div>
  );
}

function UseElsewhere({ id, onDone }: { id: string; onDone: (text: string) => void }) {
  const [others] = useState(() => loadProjects().filter((p) => p.id !== id && p.id !== SANDBOX_ID));
  const [to, setTo] = useState(others[0]?.id ?? "");
  const target = others.find((p) => p.id === to);
  const replaces = to ? !guideIsEmpty(loadGuide(to)) : false;
  const go = (how: "copy" | "share") => {
    giveGuide(id, to, how);
    onDone(how === "copy" ? `${target!.name} has its own copy now.` : `${target!.name} uses this guide now. A change in one shows in both.`);
  };
  return (
    <div role="region" aria-label="Use this guide in another project" className="space-y-3 rounded-xl bg-panel-sunken p-4 text-sm">
      {others.length ? (
        <>
          <label className="block text-xs text-ink-faint">Project
            <select value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block w-full max-w-xs rounded-lg border border-panel-border bg-panel px-3 py-2 text-sm text-ink">{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </label>
          {replaces && <p className="text-xs text-[#ffd36b]">{target?.name} already has a guide. This takes its place.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => go("copy")} className={BTN}><Copy size={13} /> Copy: it gets its own version</button>
            <button type="button" onClick={() => go("share")} className={BTN}><Share2 size={13} /> Share: one guide for both</button>
          </div>
        </>
      ) : <p className="text-ink-dim">You don&apos;t have another project yet.</p>}
      {sharedWith(id).length > 0 && <button type="button" onClick={() => { ownGuide(id); onDone("This project has its own copy now."); }} className={BTN}><X size={13} /> Stop sharing here</button>}
    </div>
  );
}
