import Link from "next/link";
import { AskAtelier } from "@/components/assist/AskAtelier";
import { UpdateButton } from "@/components/update/UpdateButton";

export function HelpHeader() {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-panel-border bg-panel px-4 py-3 text-sm">
      <Link href="/home" className="text-base font-semibold">Atelier</Link>
      <Link href="/help" className="text-ink-dim hover:text-ink">Learning Center</Link>
      <Link href="/studio" className="ml-auto text-ink-dim hover:text-ink">Sprite Studio</Link>
      <UpdateButton /><AskAtelier />
    </header>
  );
}
