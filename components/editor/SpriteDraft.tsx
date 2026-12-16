"use client";

import { useState } from "react";
import { useEditor } from "@/state/editor-store";

const MODELS = [
  { id: "claude-haiku-4-5", label: "Haiku", note: "usually under 1¢" },
  { id: "claude-sonnet-5-5", label: "Sonnet", note: "about 1–3¢ at 16×16" },
];

/** Prompt to an indexed grid. The key is not stored. */
export function SpriteDraft() {
  const workspace = useEditor((s) => s.workspace);
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("A small round ball, 16 colors, transparent background");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(MODELS[0].id);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (workspace !== "pixel" || documentKind !== "sprite" || !engine) return null;
  const size = engine.graph.getCanvasSize();

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/sprite-draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey, prompt, width: size.width, height: size.height, model }),
      });
      const data = (await res.json()) as { error?: string; grid?: { palette: string[]; rows: string[] } };
      if (!res.ok || !data.grid) {
        setError(data.error || "Draft failed.");
        return;
      }
      engine.applyIndexedSprite(data.grid.palette, data.grid.rows);
      setOpen(false);
    } catch {
      setError("Draft failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-panel-border p-3">
      <button type="button" className="text-xs font-semibold" onClick={() => setOpen((v) => !v)}>
        Draft from a prompt
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <textarea aria-label="Sprite prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="h-16 w-full rounded border border-panel-border bg-panel-sunken p-2 text-xs" />
          <input aria-label="Anthropic API key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-ant-..." className="rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs" />
          <select aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)} className="rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs">
            {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.note}</option>)}
          </select>
          <p className="text-[10px] text-ink-faint">The key is sent once and not saved. Haiku is the cheaper model.</p>
          {error && <p className="text-[11px] text-red-300">{error}</p>}
          <button type="button" disabled={busy} onClick={() => void run()} className="rounded bg-accent px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">
            {busy ? "Drawing…" : "Generate onto this sprite"}
          </button>
        </div>
      )}
    </div>
  );
}
