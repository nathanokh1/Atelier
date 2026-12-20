"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { searchArchive, type ArchiveTake } from "@/components/home/archive";
import { PixelBox } from "@/components/home/PixelBox";
import { saveSlotPixels, setActiveTake } from "@/state/projects";
import { studioPath } from "@/state/studio";

export default function ArchivePage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState("");
  const [notice, setNotice] = useState("");
  const takes = useMemo(() => searchArchive(query), [query, notice]);
  const open = takes.find((take) => take.id === openId) ?? null;

  const makeDefault = (take: ArchiveTake) => {
    if (!take.projectId || !take.slotId) return;
    saveSlotPixels(take.projectId, { id: take.slotId, name: take.slotName }, take.grid, take.palette, take.prompt);
    setActiveTake(take.projectId, take.slotId, take.id);
    setNotice(`${take.slotName} now uses this version.`);
  };

  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex items-center gap-3 border-b border-panel-border bg-panel px-4 py-3">
        <Link href="/home" className="font-semibold">Atelier</Link>
        <Link href="/studio" className="text-sm text-ink-dim">Sprite Studio</Link>
        <span className="text-sm text-ink-faint">The Archive</span>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">The Archive</h1>
          <p className="mt-1 text-sm text-ink-dim">Every generated sprite stays here, with the prompt that made it. Search, then use one instead of drawing again.</p>
        </div>
        <input aria-label="Search the archive" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, project, or prompt" className="w-full rounded-lg border border-panel-border bg-panel px-3 py-2 text-sm" />
        {notice && <p className="text-sm text-ink">{notice}</p>}
        {takes.length === 0 && <p className="text-sm text-ink-dim">{query ? "Nothing matches." : "No generations yet. They land here as soon as a sprite is drawn."}</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {takes.map((take) => (
            <button key={take.id} type="button" onClick={() => setOpenId(take.id)} className={`rounded-xl border bg-panel p-3 text-left ${openId === take.id ? "border-[#ffb38a]" : "border-panel-border"}`}>
              <div className="flex items-center gap-3">
                <PixelBox width={take.width} height={take.height} grid={take.grid} palette={take.palette} label={take.slotName} max={56} />
                <div className="min-w-0">
                  <div className="font-semibold">{take.slotName}</div>
                  <div className="text-xs text-ink-faint">{take.projectName} · {take.category} · {take.width}×{take.height}</div>
                  <div className="text-[11px] text-ink-faint">{when(take.createdAt)}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
        {open && (
          <section className="rounded-xl border border-panel-border bg-panel p-4">
            <div className="flex flex-wrap items-start gap-4">
              <PixelBox width={open.width} height={open.height} grid={open.grid} palette={open.palette} label={`${open.slotName} archive`} max={96} />
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">{open.slotName}</h2>
                <p className="text-xs text-ink-faint">{open.projectName} · {when(open.createdAt)}</p>
                <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap text-xs text-ink-dim">{open.prompt}</pre>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="rounded-lg bg-[#ffb38a] px-3 py-2 text-sm font-semibold text-black" onClick={() => makeDefault(open)}>Use as default</button>
                  {open.slotId && (
                    <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" onClick={() => router.push(`${studioPath(open.projectId, "library")}?slot=${encodeURIComponent(open.slotId)}`)}>Open Generator</button>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
