"use client";

import { useEffect, useMemo, useState } from "react";
import type { SlotSequence } from "@/core/game/plan-source";
import { importSpriteSheet, sharedStrings, worksheetToRows } from "@/core/game/sprite-sheet";
import JSZip from "jszip";
import { addTake, takesForSlot, type ArchiveTake } from "./archive";
import { PixelBox } from "./PixelBox";
import { addSlot, createGameProject, rememberPalette, saveSlotPixels, setActiveTake, stampPrompt, updateSlotPrompt, type SpriteProject } from "./projects";
import { addSpend, aiConnected, capStatus, isOpenAiKey, loadAi } from "./ai-settings";
import { SetupAi } from "./SetupAi";

const SIZES = [
  { width: 16, height: 8 },
  { width: 16, height: 16 },
  { width: 32, height: 32 },
];

const SHEET_NOTE = "Fill the Sprites page of this workbook. One sprite per row. Follow the spellings on the Readme page. Leave Kind, Sequence, Size, or Anchor empty when you do not know them. Do not invent a pixel size, pixels, or hex colors. Delete the gray example rows before sending it back.";

const CATEGORIES: { id: string; hint: string }[] = [
  { id: "Character", hint: "A person, creature, or boss." },
  { id: "Tile", hint: "A block the level repeats." },
  { id: "Item", hint: "A pickup, power-up, or object." },
  { id: "UI", hint: "A button, icon, or score piece." },
  { id: "Effect", hint: "A burst, trail, or particle." },
];

interface PlanRow {
  include: boolean;
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: SlotSequence;
  prompt: string;
  exists: boolean;
  slotId?: string;
}

interface Drawn {
  row: PlanRow;
  rows?: string[];
  palette?: string[];
  error?: string;
  kept: boolean;
  skipped: boolean;
  inputTokens?: number;
  outputTokens?: number;
  cents?: number;
  takeId?: string;
}

export function GenerateFlow({
  projects,
  onClose,
  onSaved,
  onUpdated,
  start,
}: {
  projects: SpriteProject[];
  onClose: () => void;
  onSaved: () => void;
  onUpdated?: () => void;
  start?: { slotId?: string; projectId: string; name: string; prompt: string; width: number; height: number; category: string; sequence: SlotSequence };
}) {
  const [step, setStep] = useState<"brief" | "plan" | "review">("brief");
  const [make, setMake] = useState<"one" | "set">(start ? "one" : "set");
  const [description, setDescription] = useState(start?.prompt || "Power-ups for Bap: slow ball, laser paddle, shield, extra life. Rounded capsules with a small icon in the middle and a glowing edge.");
  const [projectId, setProjectId] = useState(start?.projectId || projects[0]?.id || "");
  const [categories, setCategories] = useState<string[]>([start?.category || "Item"]);
  const [sizes, setSizes] = useState<{ width: number; height: number }[]>(start ? [{ width: start.width, height: start.height }] : [SIZES[0]]);
  const [sequence, setSequence] = useState<SlotSequence>(start?.sequence ?? "animation");
  const [howMany, setHowMany] = useState(0);
  const [needKey, setNeedKey] = useState(false);
  const [ready, setReady] = useState(false);
  const [rows, setRows] = useState<PlanRow[]>([]);
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [adjust, setAdjust] = useState("");
  const [sessionCents, setSessionCents] = useState(0);
  const [sessionIn, setSessionIn] = useState(0);
  const [sessionOut, setSessionOut] = useState(0);
  const [takes, setTakes] = useState<ArchiveTake[]>(() => start?.slotId ? takesForSlot(start.slotId) : []);
  const [picked, setPicked] = useState(start ? projects.find((item) => item.id === start.projectId)?.slots.find((slot) => slot.id === start.slotId)?.activeTakeId ?? "" : "");
  const project = projects.find((item) => item.id === projectId);
  const sizeChoices = [...SIZES];
  for (const size of sizes) {
    if (!sizeChoices.some((item) => item.width === size.width && item.height === size.height)) sizeChoices.unshift(size);
  }
  const allSizes = sizeChoices.every((size) => sizes.some((item) => item.width === size.width && item.height === size.height));
  const included = rows.filter((row) => row.include);
  const names = useMemo(() => new Set((project?.slots ?? []).map((slot) => slot.name)), [project]);
  const allOn = rows.length > 0 && rows.every((row) => row.include);

  useEffect(() => {
    const check = () => setReady(aiConnected());
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);

  const toggleSize = (width: number, height: number) => {
    const on = sizes.some((item) => item.width === width && item.height === height);
    setSizes(on ? sizes.filter((item) => item.width !== width || item.height !== height) : [...sizes, { width, height }]);
  };

  const applySheet = async (file: File) => {
    try {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const sharedFile = zip.file("xl/sharedStrings.xml");
      const shared = sharedFile ? sharedStrings(await sharedFile.async("string")) : [];
      const sheet = zip.file("xl/worksheets/sheet1.xml");
      if (!sheet) throw new Error("The workbook has no Sprites sheet.");
      const imported = importSpriteSheet(worksheetToRows(await sheet.async("string"), shared));
      setRows(imported.slots.map((slot) => ({
        include: false,
        name: slot.name,
        category: slot.category,
        width: slot.width,
        height: slot.height,
        sequence: slot.sequence,
        prompt: slot.prompt || slot.name,
        exists: names.has(slot.name),
        slotId: project?.slots.find((item) => item.name === slot.name)?.id,
      })));
      setMake("set");
      setStep("plan");
      setError("");
      setNote(`${imported.slots.length} sprites read. Tick one, then Generate. Nothing is drawn until you do.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That workbook could not be read.");
    }
  };

  const rememberPrompt = (prompt: string) => {
    if (prompt === description) return prompt;
    setDescription(prompt);
    setAdjust("");
    if (project && start?.slotId) updateSlotPrompt(project.id, start.slotId, prompt);
    return prompt;
  };

  const propose = () => {
    if (!ready) return;
    if (!sizes.length) {
      setError("Pick at least one size.");
      return;
    }
    const prompt = rememberPrompt(stampPrompt(description, adjust));
    const found = start?.name ? [start.name] : namesFrom(description);
    const limited = howMany > 0 ? found.slice(0, howMany) : found.slice(0, 8);
    const picked = categories.length ? categories : ["Item"];
    const list = (limited.length ? limited : ["sprite"]).map((name, index) => ({
      include: !names.has(name) || name === start?.name,
      name,
      category: picked[index % picked.length],
      width: sizes[index % sizes.length].width,
      height: sizes[index % sizes.length].height,
      sequence,
      prompt: start?.name ? prompt : `${description} Sprite: ${name.replaceAll("_", " ")}.`,
      exists: names.has(name),
      slotId: name === start?.name ? start.slotId : undefined,
    }));
    if (make === "one") {
      setRows(list.slice(0, 1));
      void draw(list.slice(0, 1));
      return;
    }
    setRows(list);
    setStep("plan");
    setError("");
  };

  const draw = async (list: PlanRow[]) => {
    const chosen = list.filter((row) => row.include);
    if (!chosen.length) {
      setError("Tick at least one sprite.");
      return;
    }
    if (chosen.some((row) => row.width < 1 || row.height < 1)) {
      setError("A ticked sprite still needs a pixel size.");
      return;
    }
    const ai = loadAi();
    const claude = ai.useAnthropic && ai.anthropicKey.startsWith("sk-ant-");
    const openai = ai.useOpenai && isOpenAiKey(ai.openaiKey);
    if (!claude && !openai) {
      setNeedKey(true);
      return;
    }
    if (capStatus(ai).blocked) {
      setError("This month's AI cap is used. Raise it in Settings before drawing.");
      return;
    }
    setError("");
    setStep("review");
    const next: Drawn[] = chosen.map((row) => ({ row, kept: false, skipped: false }));
    setDrawn(next);
    for (let i = 0; i < chosen.length; i++) {
      setBusy(`Drawing ${i + 1} of ${chosen.length}`);
      const result = await requestGrid(loadAi(), chosen[i]);
      let takeId = "";
      if (result.rows && result.palette) {
        const row = chosen[i];
        const grid = rowsToGrid(result.rows);
        const take = addTake({
          projectId: project?.id ?? "",
          projectName: project?.name ?? "",
          slotId: row.slotId ?? "",
          slotName: row.name,
          category: row.category,
          width: row.width,
          height: row.height,
          prompt: row.prompt,
          palette: result.palette,
          grid,
        });
        takeId = take.id;
        if (row.slotId) setTakes(takesForSlot(row.slotId));
        const slot = project?.slots.find((item) => item.id === row.slotId);
        const painted = slot?.grid?.some((line) => line.some((index) => index >= 0)) ?? false;
        if (project && row.slotId && !slot?.activeTakeId && !painted) {
          saveSlotPixels(project.id, { id: row.slotId, name: row.name }, grid, result.palette, row.prompt);
          setActiveTake(project.id, row.slotId, take.id);
          setPicked(take.id);
          onUpdated?.();
        }
      }
      setDrawn((current) => current.map((item, index) => index === i ? { ...item, ...result, takeId } : item));
      if (result.inputTokens != null || result.outputTokens != null) {
        setSessionCents((value) => value + (result.cents ?? 0));
        setSessionIn((value) => value + (result.inputTokens ?? 0));
        setSessionOut((value) => value + (result.outputTokens ?? 0));
      }
    }
    setBusy("");
  };

  const savePlanned = (source: PlanRow[], status: "planned" | "in-progress") => {
    const chosen = source.filter((row) => row.include);
    if (!chosen.length) return;
    const asSlots = chosen.map((row) => ({
      name: row.name,
      category: row.category,
      width: row.width,
      height: row.height,
      sequence: row.sequence,
      prompt: row.prompt,
      plan: "new" as const,
      status,
      grid: undefined,
    }));
    if (project) {
      for (const slot of asSlots) addSlot(project.id, slot);
    } else {
      createGameProject({
        name: "Untitled game",
        blurb: "Generated set",
        connected: false,
        format: "swift",
        linkedFolder: "",
        palette: [],
        brief: description,
        slots: asSlots.map((slot) => ({ ...slot, id: crypto.randomUUID() })),
      });
    }
    onSaved();
    onClose();
  };

  const redrawOne = () => {
    const current = drawn[0]?.row;
    if (!current) return;
    const prompt = rememberPrompt(stampPrompt(current.prompt, adjust));
    const next = { ...current, prompt, include: true };
    setRows([next]);
    void draw([next]);
  };

  const useTake = (take: ArchiveTake) => {
    if (!project || !take.slotId) return;
    saveSlotPixels(project.id, { id: take.slotId, name: take.slotName }, take.grid, take.palette, take.prompt);
    setActiveTake(project.id, take.slotId, take.id);
    setPicked(take.id);
    onUpdated?.();
  };

  const skipOne = () => {
    setDrawn([]);
    setBusy("");
    setStep("brief");
    setNote("Left in The Archive. It is not the default unless you select it.");
  };

  const keepChosen = (items: Drawn[] = drawn) => {
    const chosen = items.filter((item) => item.kept && item.rows && item.palette);
    if (!project && !chosen.length) return;
    const palette = chosen[0]?.palette ?? project?.palette ?? [];
    const slots = chosen.flatMap((item) => {
      const grid = rowsToGrid(item.rows ?? []);
      if (project && saveSlotPixels(project.id, { id: item.row.slotId, name: item.row.name }, grid, palette, item.row.prompt)) return [];
      return [{
        id: crypto.randomUUID(),
        name: item.row.name,
        category: item.row.category,
        width: item.row.width,
        height: item.row.height,
        sequence: item.row.sequence,
        prompt: item.row.prompt,
        plan: "new" as const,
        status: "in-progress" as const,
        grid,
      }];
    });
    if (project) {
      for (const slot of slots) addSlot(project.id, slot);
      rememberPalette(project.id, palette);
    } else {
      createGameProject({
        name: "Untitled game",
        blurb: "",
        connected: false,
        format: "swift",
        linkedFolder: "",
        palette,
        brief: description,
        slots,
      });
    }
    onSaved();
    onClose();
  };

  return (
    <div className="flex flex-col gap-4">
      {!start && <ol aria-label="Generate steps" className="flex flex-wrap gap-2">
        <Step n={1} label="Brief" state={step === "brief" ? "current" : "done"} />
        <Step n={2} label="Plan" state={make === "one" ? "skipped" : step === "plan" ? "current" : step === "review" ? "done" : "later"} />
        <Step n={3} label="Review" state={step === "review" ? "current" : "later"} />
      </ol>}
      {!ready && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#ffb38a] bg-[#3a2a20] px-3 py-2 text-sm">
          <span>Connect one AI provider before filling this in.</span>
          <a href="/settings" className="rounded-lg bg-[#ffb38a] px-3 py-1 text-xs font-semibold text-black">Open AI settings</a>
        </div>
      )}
      {step === "brief" && !start && (
        <div className="rounded-lg border border-panel-border p-3 text-xs">
          <div className="font-semibold text-ink">Sprite sheet</div>
          <p className="mt-1 text-ink-dim">Download the sheet. Give it to a chat with the note below. Bring the filled sheet and a prompt file back here. This step does not draw anything.</p>
          <a className="mt-2 inline-block text-accent underline" href="/handoff/atelier-sprite-sheet.xlsx" download>Download the sheet</a>
          <p className="mt-3 font-semibold text-ink">Note for the other AI</p>
          <pre className="mt-1 whitespace-pre-wrap rounded bg-panel-sunken p-2 text-[11px] text-ink-dim">{SHEET_NOTE}</pre>
          <button type="button" className="mt-2 rounded border border-panel-border px-2 py-1" onClick={() => { void navigator.clipboard.writeText(SHEET_NOTE).then(() => setCopied(true)).catch(() => setError("Select the note and copy it.")); }}>Copy note{copied ? " · copied" : ""}</button>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-ink-faint">Filled sheet (.xlsx)
              <input aria-label="Filled sprite sheet" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="mt-1 block w-full" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) await applySheet(file);
              }} />
            </label>
            <label className="text-ink-faint">Prompt file (.md or .txt)
              <input aria-label="Prompt file" type="file" accept=".md,.txt,.markdown,text/plain,text/markdown" className="mt-1 block w-full" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
                if (!["md", "txt", "markdown"].includes(ext)) {
                  setError("Use a .md or .txt file. PDF and Word files stay outside this step.");
                  return;
                }
                const text = (await file.text()).replace(/^#+\s*/gm, "").trim();
                if (!text) {
                  setError("That file has no text.");
                  return;
                }
                setDescription(text.slice(0, 4000));
                setError("");
              }} />
            </label>
          </div>
        </div>
      )}
      <div className={ready ? "flex flex-col gap-4" : "pointer-events-none flex flex-col gap-4 opacity-40"}>
      {step === "brief" && start && (
        <>
          <p className="text-sm text-ink">{start.name} · {start.width > 0 && start.height > 0 ? `${start.width}×${start.height}` : "size not set"}</p>
          {takes.length > 0 && <FilmStrip takes={takes} picked={picked} onPick={useTake} />}
          <label className="text-xs text-ink-faint">Description
            <textarea aria-label="Sprite description" value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 h-28 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
          </label>
          <label className="text-xs text-ink-faint">Adjust
            <textarea aria-label="Adjust note" value={adjust} onChange={(e) => setAdjust(e.target.value)} placeholder="Rounder, brighter rim, no outline." className="mt-1 h-16 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
          </label>
          <p className="text-[11px] text-ink-faint">A note is added under the description with the time. The next draw uses the whole description. Write the note about the picture.</p>
          {note && <p className="text-sm text-ink-dim">{note}</p>}
          {error && <p className="text-sm text-red-300">{error}</p>}
          <div className="flex justify-end">
            <button type="button" className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black" onClick={propose}>Generate</button>
          </div>
        </>
      )}
      {step === "brief" && !start && (
        <>
          <div className="flex gap-2">
            <button type="button" className={`rounded-full border px-3 py-1 text-xs ${make === "one" ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border"}`} onClick={() => setMake("one")}>One sprite</button>
            <button type="button" className={`rounded-full border px-3 py-1 text-xs ${make === "set" ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border"}`} onClick={() => setMake("set")}>A set</button>
          </div>
          <label className="text-xs text-ink-faint">Describe it
            <textarea aria-label="Sprite description" value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 h-24 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-full border border-panel-border px-2 py-1 text-xs" onClick={() => setDescription((v) => `${v} Capsule shape.`)}>+ capsule shape</button>
            <button type="button" className="rounded-full border border-panel-border px-2 py-1 text-xs" onClick={() => { setSequence("animation"); setDescription((v) => `${v} 2-frame pulse.`); }}>+ 2-frame pulse</button>
          </div>
          <label className="text-xs text-ink-faint">Project
            <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink">
              <option value="">None yet</option>
              {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <fieldset>
            <legend className="text-xs text-ink-faint">Categories</legend>
            <p className="text-[11px] text-ink-faint">Pick every kind in this set. Each sprite still gets one.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {CATEGORIES.map((item) => {
                const on = categories.includes(item.id);
                return (
                  <button key={item.id} type="button" aria-pressed={on} title={item.hint} onClick={() => setCategories(on ? categories.filter((id) => id !== item.id) : [...categories, item.id])} className={`rounded-md border px-2 py-1 text-left text-xs ${on ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border"}`}>
                    <span className="block font-semibold">{item.id}</span>
                    <span className="text-[10px] text-ink-faint">{item.hint}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="flex items-center gap-2 text-xs text-ink-faint">Size
              <button type="button" className="text-ink" onClick={() => setSizes(allSizes ? [] : sizeChoices.map((size) => ({ ...size })))}>{allSizes ? "Clear sizes" : "Select all"}</button>
            </legend>
            <p className="text-[11px] text-ink-faint">Leave on every size this batch can use. One sprite uses the first size still on.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {sizeChoices.map((size) => {
                const on = sizes.some((item) => item.width === size.width && item.height === size.height);
                return (
                  <button key={`${size.width}x${size.height}`} type="button" aria-pressed={on} className={`rounded-md border px-2 py-1 text-xs ${on ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border"}`} onClick={() => toggleSize(size.width, size.height)}>{size.width}×{size.height}</button>
                );
              })}
            </div>
          </fieldset>
          <label className="text-xs text-ink-faint">How many
            <select aria-label="How many" value={howMany} onChange={(e) => setHowMany(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink">
              <option value={0}>From the description</option>
              {[1, 2, 3, 4, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          {error && <p className="text-sm text-red-300">{error}</p>}
          <div className="flex justify-end">
            <button type="button" className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black" onClick={propose}>{make === "set" ? "Plan the set" : "Generate"}</button>
          </div>
        </>
      )}
      {step === "plan" && (
        <>
          <div className="flex items-center gap-3">
            <p className="text-sm text-ink-dim">{note || "Edit the names, then save them as Planned or draw the ticked ones."}</p>
            <button type="button" className="ml-auto text-xs" onClick={() => setRows(rows.map((row) => ({ ...row, include: !allOn })))}>{allOn ? "Clear all" : "Select all"}</button>
          </div>
          <div className="max-h-64 overflow-auto rounded-lg border border-panel-border">
            {rows.map((row, index) => (
              <div key={`${row.name}-${index}`} className="grid grid-cols-[auto_1fr_auto_1.2fr] items-center gap-2 border-t border-panel-border px-2 py-2 first:border-t-0">
                <input aria-label={`Include ${row.name}`} type="checkbox" checked={row.include} disabled={row.width < 1 || row.height < 1} onChange={(e) => setRows(rows.map((item, i) => i === index ? { ...item, include: e.target.checked } : item))} />
                <input aria-label={`Name ${index + 1}`} value={row.name} onChange={(e) => setRows(rows.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} className="rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs" />
                <select aria-label={`Category ${index + 1}`} value={row.category} onChange={(e) => setRows(rows.map((item, i) => i === index ? { ...item, category: e.target.value } : item))} className="rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs">
                  {CATEGORIES.map((item) => <option key={item.id}>{item.id}</option>)}
                </select>
                <input aria-label={`Prompt ${index + 1}`} value={row.prompt} onChange={(e) => setRows(rows.map((item, i) => i === index ? { ...item, prompt: e.target.value } : item))} className="rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs" />
                {(row.width < 1 || row.height < 1) && <span className="col-span-4 text-[10px] text-ink-faint">No pixel size, so this row cannot be generated yet.</span>}
                {row.slotId && <span className="col-span-4 text-[10px] text-amber-200">Already in the project. Tick it to draw into this sprite.</span>}
                {row.exists && !row.slotId && <span className="col-span-4 text-[10px] text-amber-200">Already in the project. Leave it unticked, or tick it to add another.</span>}
              </div>
            ))}
          </div>
          {error && <p className="text-sm text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="text-sm text-ink-dim" onClick={() => setStep("brief")}>Back</button>
            <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" onClick={() => savePlanned(rows, "planned")}>Save as Planned</button>
            <button type="button" className="rounded-lg bg-[#ffb38a] px-3 py-2 text-sm font-semibold text-black" onClick={() => void draw(rows)}>Generate {included.length}</button>
          </div>
        </>
      )}
      {step === "review" && start && (
        <OneDraw
          item={drawn[0]}
          busy={busy}
          adjust={adjust}
          setAdjust={setAdjust}
          sessionCents={sessionCents}
          sessionIn={sessionIn}
          sessionOut={sessionOut}
          takes={takes}
          picked={picked}
          onPick={useTake}
          onKeep={() => {
            const item = drawn.find((entry) => entry.rows && entry.palette);
            if (item?.takeId && project && item.row.slotId) setActiveTake(project.id, item.row.slotId, item.takeId);
            if (item?.takeId) setPicked(item.takeId);
            if (item) keepChosen([{ ...item, kept: true }]);
          }}
          onSkip={skipOne}
          onRedraw={redrawOne}
        />
      )}
      {step === "review" && !start && (
        <>
          <p className="text-sm text-ink-dim">{busy || "Tick Keep on the ones you want. They land in the project as In progress."}</p>
          <CostLine cents={sessionCents} input={sessionIn} output={sessionOut} />
          <div className="grid max-h-72 gap-3 overflow-auto sm:grid-cols-2">
            {drawn.map((item, index) => (
              <article key={`${item.row.name}-${index}`} className={`rounded-xl border border-panel-border p-3 ${item.skipped ? "opacity-50" : ""}`}>
                <div className="text-sm font-semibold">{item.row.name}</div>
                <PixelPreview palette={item.palette} rows={item.rows} loading={Boolean(busy) && !item.rows && !item.error} />
                {item.error && <p className="text-xs text-red-300">{item.error}</p>}
                {item.skipped && <p className="mt-1 text-xs text-ink-faint">Skipped</p>}
                {item.inputTokens != null && <p className="mt-1 text-[11px] text-ink-faint">{item.inputTokens} in / {item.outputTokens ?? 0} out · {money(item.cents ?? 0)}</p>}
                <div className="mt-2 flex gap-2">
                  <button type="button" className="rounded bg-[#ffb38a] px-2 py-1 text-xs font-semibold text-black" onClick={() => setDrawn(drawn.map((entry, i) => i === index ? { ...entry, kept: true, skipped: false } : entry))}>Keep</button>
                  <button type="button" className="rounded border border-panel-border px-2 py-1 text-xs" onClick={() => setDrawn(drawn.map((entry, i) => i === index ? { ...entry, skipped: true, kept: false } : entry))}>Skip</button>
                </div>
              </article>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="text-sm text-ink-dim" onClick={onClose}>Discard all</button>
            <button type="button" className="rounded-lg bg-[#ffb38a] px-3 py-2 text-sm font-semibold text-black" onClick={() => keepChosen()}>Keep {drawn.filter((item) => item.kept).length} chosen</button>
          </div>
        </>
      )}
      </div>
      {needKey && <SetupAi onClose={() => setNeedKey(false)} onSaved={() => { setNeedKey(false); setReady(true); void draw(rows.length ? rows : []); }} />}
    </div>
  );
}

function Step({ n, label, state }: { n: number; label: string; state: "current" | "done" | "later" | "skipped" }) {
  const face = state === "current"
    ? "bg-[#ffb38a] text-black"
    : state === "done"
      ? "border border-[#ffb38a] text-ink"
      : "border border-panel-border text-ink-faint";
  return (
    <li aria-current={state === "current" ? "step" : undefined} className={`flex items-center gap-2 rounded-full px-2 py-1 text-xs ${face} ${state === "skipped" ? "line-through" : ""}`}>
      <span>{n}</span>
      {label}{state === "skipped" ? " skipped" : ""}
    </li>
  );
}

function FilmStrip({ takes, picked, onPick }: { takes: ArchiveTake[]; picked: string; onPick: (take: ArchiveTake) => void }) {
  if (!takes.length) return null;
  return (
    <div>
      <div className="text-xs text-ink-faint">Versions · select one as the default. Every version stays in The Archive.</div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {takes.map((take) => (
          <button key={take.id} type="button" aria-pressed={take.id === picked} aria-label={`Use ${take.slotName} version`} onClick={() => onPick(take)} className={`shrink-0 rounded-lg p-1 ${take.id === picked ? "border border-[#ffb38a] bg-[#3a2a20]" : "border border-transparent"}`}>
            <PixelBox width={take.width} height={take.height} grid={take.grid} palette={take.palette} label={`${take.slotName} version`} max={48} />
          </button>
        ))}
      </div>
    </div>
  );
}

function OneDraw({
  item,
  busy,
  adjust,
  setAdjust,
  sessionCents,
  sessionIn,
  sessionOut,
  takes,
  picked,
  onPick,
  onKeep,
  onSkip,
  onRedraw,
}: {
  item?: Drawn;
  busy: string;
  adjust: string;
  setAdjust: (value: string) => void;
  sessionCents: number;
  sessionIn: number;
  sessionOut: number;
  takes: ArchiveTake[];
  picked: string;
  onPick: (take: ArchiveTake) => void;
  onKeep: () => void;
  onSkip: () => void;
  onRedraw: () => void;
}) {
  const waiting = Boolean(busy) && !item?.rows && !item?.error;
  const estimate = guessCents(item?.row.prompt ?? "", loadAi().model);
  return (
    <>
      <div className="flex items-center gap-3">
        <div className="text-sm font-semibold">{item?.row.name ?? "Sprite"}</div>
        {waiting && <span aria-label="Drawing" className="h-4 w-4 animate-spin rounded-full border-2 border-panel-border border-t-[#ffb38a]" />}
        <span className="ml-auto text-xs text-ink-dim">{waiting ? busy : "Keep the one you want, or draw another."}</span>
      </div>
      <PixelPreview palette={item?.palette} rows={item?.rows} loading={waiting} />
      {takes.length > 1 && <FilmStrip takes={takes} picked={picked} onPick={onPick} />}
      {item?.error && <p className="text-sm text-red-300">{item.error}</p>}
      <p className="text-xs text-ink-dim">
        {waiting ? `Estimate this draw ${money(estimate)}. ` : item?.inputTokens != null ? `This draw ${item.inputTokens} in / ${item.outputTokens ?? 0} out · ${money(item.cents ?? 0)}. ` : ""}
        Session {money(sessionCents)} · {sessionIn} in / {sessionOut} out
      </p>
      <label className="text-xs text-ink-faint">Adjust
        <textarea aria-label="Adjust note" value={adjust} onChange={(e) => setAdjust(e.target.value)} placeholder="Rounder, brighter rim, no outline." className="mt-1 h-16 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
      </label>
      <p className="text-[11px] text-ink-faint">A note is added under the description with the time, then another draw uses it.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="text-sm text-ink-dim" disabled={waiting} onClick={onSkip}>Skip</button>
        <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" disabled={waiting} onClick={onRedraw}>Regenerate</button>
        <button type="button" className="rounded-lg bg-[#ffb38a] px-3 py-2 text-sm font-semibold text-black disabled:opacity-40" disabled={waiting || !item?.rows} onClick={onKeep}>Keep this sprite</button>
      </div>
    </>
  );
}

function CostLine({ cents, input, output }: { cents: number; input: number; output: number }) {
  return <p className="text-xs text-ink-dim">Session {money(cents)} · {input} in / {output} out</p>;
}

function PixelPreview({ palette, rows, loading }: { palette?: string[]; rows?: string[]; loading?: boolean }) {
  if (loading || !palette || !rows?.length) {
    return (
      <div className="flex h-24 items-center justify-center" aria-label="Drawing">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-panel-border border-t-[#ffb38a]" />
      </div>
    );
  }
  const height = rows.length;
  const width = rows[0]?.length ?? 1;
  const scale = 96 / Math.max(width, height);
  const boxW = Math.max(24, Math.round(width * scale));
  const boxH = Math.max(24, Math.round(height * scale));
  return (
    <div className="flex justify-center">
      <svg aria-label="Draft preview" viewBox={`0 0 ${width} ${height}`} width={boxW} height={boxH} className="rounded border border-panel-border bg-[repeating-conic-gradient(#222_0%_25%,#2a2a2a_0%_50%)] bg-[length:8px_8px]">
        {rows.flatMap((row, y) => [...row].map((ch, x) => {
          const n = Number.parseInt(ch, 16);
          const fill = palette[n] ?? "transparent";
          return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />;
        }))}
      </svg>
    </div>
  );
}

function namesFrom(description: string): string[] {
  const after = description.includes(":") ? description.split(":").slice(1).join(":") : description;
  const list = after.split(".")[0] ?? after;
  const parts = list.split(/,| and /i).map((part) => part.trim()).filter(Boolean);
  const names = parts.map(slug).filter((name) => name.length > 1);
  return [...new Set(names)].slice(0, 8);
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 32);
}

function rowsToGrid(rows: string[]): number[][] {
  return rows.map((row) => [...row].map((ch) => {
    const n = Number.parseInt(ch, 16);
    return Number.isInteger(n) ? n : -1;
  }));
}

function money(cents: number): string {
  const dollars = cents / 100;
  return dollars < 0.01 ? `$${dollars.toFixed(4)}` : `$${dollars.toFixed(2)}`;
}

function ratesFor(model: "haiku" | "sonnet" | "openai"): [number, number] {
  if (model === "sonnet") return [2, 10];
  if (model === "openai") return [0.15, 0.6];
  return [0.1, 0.5];
}

function drawCents(model: "haiku" | "sonnet" | "openai", input: number, output: number): number {
  const rates = ratesFor(model);
  return ((input * rates[0] + output * rates[1]) / 1_000_000) * 100;
}

function guessCents(prompt: string, model: "haiku" | "sonnet"): number {
  return drawCents(model, Math.ceil((prompt.length + 400) / 4), 180);
}

async function requestGrid(ai: ReturnType<typeof loadAi>, row: PlanRow): Promise<Pick<Drawn, "rows" | "palette" | "error" | "inputTokens" | "outputTokens" | "cents">> {
  const claude = ai.useAnthropic && ai.anthropicKey.startsWith("sk-ant-");
  const provider = claude ? "anthropic" : "openai";
  const model = ai.model === "sonnet" ? "claude-sonnet-5-5" : "claude-haiku-4-5";
  try {
    const res = await fetch("/api/sprite-draft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        apiKey: provider === "openai" ? ai.openaiKey : ai.anthropicKey,
        provider,
        prompt: row.prompt,
        width: row.width,
        height: row.height,
        model,
      }),
    });
    const data = (await res.json()) as { error?: string; grid?: { palette: string[]; rows: string[] }; inputTokens?: number; outputTokens?: number };
    const modelKind = provider === "openai" ? "openai" : ai.model;
    const cents = drawCents(modelKind, data.inputTokens ?? 0, data.outputTokens ?? 0);
    if (!res.ok || !data.grid) return { error: data.error || "Draft failed.", inputTokens: data.inputTokens, outputTokens: data.outputTokens, cents };
    addSpend(modelKind, data.inputTokens ?? 0, data.outputTokens ?? 0);
    return { palette: data.grid.palette, rows: data.grid.rows, inputTokens: data.inputTokens ?? 0, outputTokens: data.outputTokens ?? 0, cents };
  } catch {
    return { error: "Draft failed." };
  }
}
