import Link from "next/link";

export function HelpHeader() {
  return (
    <header className="flex items-center gap-4 border-b border-panel-border bg-panel px-4 py-3 text-sm">
      <Link href="/home" className="text-base font-semibold">Atelier</Link>
      <Link href="/help" className="text-ink-dim hover:text-ink">Learning Center</Link>
      <Link href="/studio" className="ml-auto text-ink-dim hover:text-ink">Sprite Studio</Link>
    </header>
  );
}
