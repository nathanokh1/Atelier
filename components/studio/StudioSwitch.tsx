import Link from "next/link";
import { cn } from "@/components/ui/cn";

/** Photo | Studio: the one switch between Atelier's two apps (decision 24). */
export function StudioSwitch({ current }: { current: "photo" | "studio" }) {
  const item = (on: boolean) => cn("rounded-md px-3 py-1 text-xs font-semibold", on ? "bg-accent text-white" : "text-ink-dim hover:text-ink");
  return (
    <div role="group" aria-label="Workspace" className="flex gap-0.5 rounded-lg border border-panel-border bg-panel-sunken p-0.5">
      <Link href="/editor" aria-current={current === "photo" ? "page" : undefined} className={item(current === "photo")}>Photo</Link>
      <Link href="/studio" aria-current={current === "studio" ? "page" : undefined} className={item(current === "studio")}>Studio</Link>
    </div>
  );
}
