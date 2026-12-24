import { Loader2 } from "lucide-react";
import { cn } from "./cn";

/** Something is on its way. Waits a moment before showing, so quick things don't flash. */
export function Loading({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" className={cn("flex animate-loading items-center justify-center gap-2.5 p-6 text-sm text-ink-dim", className)}>
      <Loader2 size={18} className="animate-spin text-[#ffb38a]" /> {label}
    </div>
  );
}
