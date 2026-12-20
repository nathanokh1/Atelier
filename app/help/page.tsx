"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

const ARTICLES = [
  { title: "New sprite", body: "On Home pick Sprite, choose a size and a project (or Sandbox), and the Sprite Studio opens it in the Sprite editor." },
  { title: "Pixel tools", body: "In the Sprite editor, B is the pencil, E erases, L draws a line, G fills, and I picks a color. Photo keeps its own keys." },
  { title: "Palette", body: "A sprite can be limited to its palette. Click a swatch to paint with it. Right-click removes it. Presets are DB16, DB32, and PICO-8." },
  { title: "Frames", body: "The frame strip under the layers adds cels. Each frame is one undoable step. This is not a video timeline." },
  { title: "Export", body: "A sprite exports PNG at 1×, 2×, 4×, and 8× with nearest-neighbor scaling so the pixels stay square. Photos still use smooth scaling." },
  { title: "Draft", body: "Draft asks your own Anthropic key, shows a cost line, and writes an indexed grid onto the active layer. The key is not saved." },
  { title: "Save", body: "Save writes an .atelier file. Older .cpe files still open." },
  { title: "Sprite handoff", body: "Download the sheet. The Sprites page is the list. The Readme page tells a chat how to fill the columns. Give the file to the chat with the game's sprite list." },
];

export default function HelpPage() {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ARTICLES;
    return ARTICLES.filter((a) => `${a.title} ${a.body}`.toLowerCase().includes(q));
  }, [query]);

  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex items-center gap-3 border-b border-panel-border px-6 py-3">
        <Link href="/" className="font-semibold">Atelier</Link>
        <Link href="/home" className="text-sm text-ink-dim">Home</Link>
      </header>
      <main className="mx-auto max-w-2xl px-6 py-8">
        <h1 className="text-2xl font-bold">Help</h1>
        <input
          aria-label="Search help"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          className="mt-4 w-full rounded-lg border border-panel-border bg-panel px-3 py-2 text-sm"
        />
        <div className="mt-6 flex flex-col gap-4">
          {shown.map((article) => (
            <article key={article.title} className="rounded-xl border border-panel-border bg-panel p-4">
              <h2 className="font-semibold">{article.title}</h2>
              <p className="mt-1 text-sm text-ink-dim">{article.body}</p>
              {article.title === "Sprite handoff" && (
                <p className="mt-2 flex flex-wrap gap-3 text-sm">
                  <a className="text-accent underline" href="/handoff/atelier-sprite-sheet.xlsx" download>Download the sheet</a>
                </p>
              )}
            </article>
          ))}
          {shown.length === 0 && <p className="text-sm text-ink-dim">No articles match.</p>}
        </div>
      </main>
    </div>
  );
}
