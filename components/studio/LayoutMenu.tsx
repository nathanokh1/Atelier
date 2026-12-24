"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LayoutPanelLeft, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useEditor } from "@/state/editor-store";
import { DEFAULT_LAYOUT, PANELS, PANEL_LABEL, PRESETS, sameLayout, usePanels, type PanelLayout } from "@/state/panel-layout";

/** Ready-made and saved panel layouts, which panels show, and the way back to the default. */
export function LayoutMenu() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const { layout, saved, change, togglePanel, save, forget } = usePanels();

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  const use = (next: PanelLayout) => {
    change(next);
    // Once the canvas has its new size, show the whole sprite in it.
    requestAnimationFrame(() => requestAnimationFrame(() => useEditor.getState().fitToView()));
  };
  const clean = name.trim();
  const keep = () => {
    if (!clean) return;
    save(clean);
    setName("");
  };
  const row = (label: string, hint: string, value: PanelLayout) => {
    const on = sameLayout(layout, value);
    return (
      <button type="button" aria-pressed={on} onClick={() => use(value)} className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs", on ? "bg-accent/20 text-ink" : "text-ink-dim hover:bg-panel-raised hover:text-ink")}>
        <span className="truncate">{label}</span>
        <span className="ml-auto truncate text-[11px] text-ink-faint">{hint}</span>
        {on && <Check size={13} className="shrink-0" />}
      </button>
    );
  };
  const heading = "mb-1 mt-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-ink-faint first:mt-0";

  return (
    <div ref={box} className="relative my-1 mr-2 flex">
      <button type="button" aria-haspopup="dialog" aria-expanded={open} title="Arrange the panels" onClick={() => setOpen((v) => !v)} className={cn("flex items-center gap-1.5 rounded-md border px-2.5 text-xs", open ? "border-accent text-ink" : "border-panel-border text-ink-dim hover:text-ink")}>
        <LayoutPanelLeft size={14} /> Layout
      </button>
      {open && (
        <div role="dialog" aria-label="Panel layout" className="absolute right-0 top-full z-50 mt-1 max-h-[70vh] w-80 animate-fade-in overflow-y-auto rounded-xl border border-panel-border bg-panel p-2 shadow-panel">
          <p className={heading}>Layouts</p>
          {PRESETS.map((p) => <div key={p.name} className="flex">{row(p.name, p.hint, p.layout)}</div>)}
          {saved.length > 0 && <p className={heading}>Yours</p>}
          {saved.map((s) => (
            <div key={s.name} className="flex items-center">
              {row(s.name, "", s.layout)}
              <button type="button" aria-label={`Delete layout ${s.name}`} title="Delete this layout" onClick={() => forget(s.name)} className="rounded p-1.5 text-ink-faint hover:text-red-400"><Trash2 size={13} /></button>
            </div>
          ))}
          <div className="mt-2 flex gap-1.5 px-2">
            <input aria-label="Layout name" placeholder="Name this layout" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") keep(); }} className="min-w-0 flex-1 rounded-md border border-panel-border bg-panel-sunken px-2 py-1 text-xs" />
            <button type="button" disabled={!clean} onClick={keep} className="rounded-md border border-panel-border px-2.5 text-xs text-ink-dim hover:text-ink disabled:opacity-40">{saved.some((s) => s.name === clean) ? "Replace" : "Save"}</button>
          </div>

          <p className={heading}>Show</p>
          <div className="grid grid-cols-2">
            {PANELS.map((id) => (
              <label key={id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-ink-dim hover:text-ink">
                <input type="checkbox" checked={!layout.hidden.includes(id)} onChange={() => togglePanel(id)} /> {PANEL_LABEL[id]}
              </label>
            ))}
          </div>

          <p className="mt-2 px-2 text-[11px] text-ink-faint">Drag any panel&apos;s edge to resize it, or double-click the edge to put just that one back.</p>
          <button type="button" onClick={() => use(DEFAULT_LAYOUT)} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-panel-border px-2 py-1.5 text-xs font-semibold text-ink hover:bg-panel-raised"><RotateCcw size={13} /> Reset to default</button>
        </div>
      )}
    </div>
  );
}
