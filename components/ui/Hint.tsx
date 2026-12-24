"use client";

import { useId, useState } from "react";
import { CircleHelp } from "lucide-react";

/** A "?" that explains the thing beside it, on hover, focus or click. */
export function Hint({ about, children }: { about: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={`What is ${about}?`} aria-expanded={open} aria-describedby={open ? id : undefined} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={(e) => { e.stopPropagation(); setOpen(true); }} className="text-ink-faint hover:text-ink"><CircleHelp size={14} /></button>
      {open && <span id={id} role="tooltip" className="absolute right-0 top-full z-40 mt-1 w-60 rounded-lg border border-panel-border bg-panel-raised p-2.5 text-left text-xs font-normal leading-snug text-ink-dim shadow-lg">{children}</span>}
    </span>
  );
}
