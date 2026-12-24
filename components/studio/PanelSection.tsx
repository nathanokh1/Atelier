"use client";

import { ChevronDown, ChevronRight, GripVertical } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Resizer } from "@/components/ui/Resizer";
import { LIMITS, moveBefore, usePanels, type SectionId } from "@/state/panel-layout";

/** One section on the Sprite editor's right side: folds, resizes, and moves up or down. */
export function PanelSection({ id, title, info, children }: { id: SectionId; title: string; info?: React.ReactNode; children: React.ReactNode }) {
  const open = !usePanels((s) => s.layout.collapsed.includes(id));
  const height = usePanels((s) => s.layout.heights[id] ?? null);
  const { toggleSection, setHeight } = usePanels.getState();

  const others = (from: Element) => [...from.closest("[data-sections]")!.querySelectorAll<HTMLElement>("[data-section]")].filter((el) => el.dataset.section !== id);
  const place = (before: HTMLElement | undefined) => {
    const { layout, change } = usePanels.getState();
    const order = moveBefore(layout.order, id, (before?.dataset.section as SectionId | undefined) ?? null);
    if (order.join() !== layout.order.join()) change({ order });
  };

  const startMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget;
    // On the window: reordering moves this button in the page, which would end a captured drag.
    const move = (ev: PointerEvent) => place(others(grip).find((el) => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2 > ev.clientY;
    }));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  return (
    <section aria-label={title} data-section={id} className="shrink-0 border-b border-panel-border">
      <div className="flex h-8 items-center gap-1 bg-panel-raised/40 pl-1 pr-3">
        <button
          type="button"
          aria-label={`Move ${title}`}
          title="Drag to move this section up or down"
          onPointerDown={startMove}
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            e.stopPropagation();
            const mine = e.currentTarget.closest<HTMLElement>("[data-section]")!;
            const rest = others(mine);
            const at = rest.filter((el) => mine.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING).length;
            const to = at + (e.key === "ArrowUp" ? -1 : 1);
            if (to < 0 || to > rest.length) return;
            const grip = e.currentTarget;
            place(rest[to]);
            requestAnimationFrame(() => grip.focus());
          }}
          className="cursor-grab touch-none rounded p-0.5 text-ink-faint hover:text-ink active:cursor-grabbing"
        >
          <GripVertical size={13} />
        </button>
        <button type="button" aria-expanded={open} onClick={() => toggleSection(id)} className="flex min-w-0 flex-1 items-center gap-1 self-stretch text-left text-[11px] font-semibold uppercase tracking-wide text-ink-faint hover:text-ink">
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {title}
        </button>
        {info && <span className="truncate text-[11px] text-ink-faint">{info}</span>}
      </div>
      <div className={cn(!open && "hidden", height !== null && "overflow-auto")} style={{ height: height ?? undefined }}>{children}</div>
      {open && <Resizer label={`Resize ${title}`} axis="y" panel="before" limits={LIMITS.section} value={height} onChange={(h) => setHeight(id, h)} onReset={() => setHeight(id, null)} />}
    </section>
  );
}
