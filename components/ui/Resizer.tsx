"use client";

import { useRef } from "react";
import { cn } from "./cn";

/** Sent on the window when a panel edge is let go. */
export const RESIZE_END = "atelier:resize-end";
/** True while a panel edge is being dragged. */
export const isResizing = () => document.body.dataset.resizing === "1";

interface ResizerProps {
  label: string;
  /** Which way the edge moves: "x" for a side panel, "y" for a stacked one. */
  axis: "x" | "y";
  /** The panel being sized: the element just before this handle, or just after it. */
  panel: "before" | "after";
  limits: readonly [number, number];
  /** The most of the window it may take, 0 to 1. */
  share?: number;
  /** null when the panel is fitting its contents. */
  value: number | null;
  onChange: (size: number) => void;
  onReset: () => void;
}

/** A panel's edge. Drag it, or focus it and use the arrow keys. Double-click puts it back. */
export function Resizer({ label, axis, panel, limits, share = 1, value, onChange, onReset }: ResizerProps) {
  const drag = useRef<{ at: number; size: number } | null>(null);
  const x = axis === "x";
  const sign = panel === "before" ? 1 : -1;

  const measure = (el: Element) => {
    const box = (panel === "before" ? el.previousElementSibling : el.nextElementSibling)!.getBoundingClientRect();
    return x ? box.width : box.height;
  };
  const apply = (size: number) => {
    const room = (x ? window.innerWidth : window.innerHeight) * share;
    onChange(Math.max(limits[0], Math.min(limits[1], room, size)));
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={x ? "vertical" : "horizontal"}
      aria-valuemin={limits[0]}
      aria-valuemax={limits[1]}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value === null ? "Fits its contents" : undefined}
      title="Drag to resize. Double-click to put it back."
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { at: x ? e.clientX : e.clientY, size: measure(e.currentTarget) };
        document.body.dataset.resizing = "1";
      }}
      onPointerMove={(e) => {
        const from = drag.current;
        // The first few pixels don't count, so a double-click never nudges the panel.
        const moved = from ? (x ? e.clientX : e.clientY) - from.at : 0;
        if (from && Math.abs(moved) > 2) apply(from.size + sign * moved);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
        delete document.body.dataset.resizing;
        window.dispatchEvent(new Event(RESIZE_END));
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.key === (x ? "ArrowRight" : "ArrowDown") ? 1 : e.key === (x ? "ArrowLeft" : "ArrowUp") ? -1 : 0;
        if (!step && e.key !== "Enter") return;
        e.preventDefault();
        e.stopPropagation(); // the canvas uses these keys too
        if (step) apply(measure(e.currentTarget) + sign * step * (e.shiftKey ? 88 : 44));
        else onReset();
      }}
      className={cn(
        "group relative z-20 shrink-0 touch-none select-none outline-none",
        x ? "-mx-1 w-2 cursor-col-resize" : "-my-1 h-2 cursor-row-resize",
      )}
    >
      <span className={cn("absolute rounded-full bg-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-active:opacity-100", x ? "inset-y-0 left-[3px] w-0.5" : "inset-x-0 top-[3px] h-0.5")} />
    </div>
  );
}
