"use client";

import { Check } from "lucide-react";
import { useLearned } from "./progress";

export function DoneButton({ slug }: { slug: string }) {
  const [done, toggle] = useLearned();
  const on = done.has(slug);
  return (
    <button type="button" aria-pressed={on} onClick={() => toggle(slug)} className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${on ? "border border-emerald-400/50 text-emerald-300" : "bg-[#ffb38a] text-black"}`}>
      <Check size={16} /> {on ? "Done" : "Mark as done"}
    </button>
  );
}
