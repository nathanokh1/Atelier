"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileImage, FolderOpen, Gamepad2, Image as ImageIcon, LayoutTemplate, Plus, Puzzle, Sparkles } from "lucide-react";
import { loadSession, loadGameValue, type SessionRecord } from "@/state/persistence";
import type { GameProject } from "@/state/game-store";
import { setHomeIntent, type HomeIntent } from "@/state/home-intent";

/** Home (NOK-183): what are you making, what's open in this browser, and the connected game. */
export default function HomePage() {
  const router = useRouter();
  const openRef = useRef<HTMLInputElement>(null);
  const [session, setSession] = useState<SessionRecord | null>(null);
  const [game, setGame] = useState<GameProject | null>(null);

  useEffect(() => {
    void loadSession().then((s) => setSession(s ?? null));
    void loadGameValue<GameProject>("active-project").then((p) => setGame(p ?? null));
  }, []);

  const go = (intent: HomeIntent) => {
    setHomeIntent(intent);
    router.push("/editor");
  };

  const recent = session?.docs ?? [];
  const sprites = game?.slots.length ?? 0;

  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex h-16 items-center justify-between border-b border-panel-border bg-panel px-6">
        <Link href="/" className="flex items-center gap-2" title="About Atelier">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-fuchsia-500 text-white shadow-glow">
            <Sparkles size={16} />
          </div>
          <span className="text-sm font-semibold">Atelier</span>
        </Link>
        <input
          ref={openRef}
          type="file"
          accept=".atelier,.cpe,image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) go({ kind: "open", file });
          }}
        />
        <button
          type="button"
          onClick={() => openRef.current?.click()}
          className="flex items-center gap-2 rounded-lg border border-panel-border px-3 py-2 text-sm text-ink-dim transition-colors hover:text-ink"
        >
          <FolderOpen size={16} /> Open file
        </button>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-20 pt-12">
        <h1 className="text-3xl font-bold tracking-tight">What are you making?</h1>
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card
            icon={<ImageIcon size={20} />}
            title="Photo"
            body="Edit photos with layers, masks, retouch and adjustments."
            hint="Opens the Photo workspace"
            onClick={() => go({ kind: "new", mode: "photo" })}
          />
          <Card
            icon={<LayoutTemplate size={20} />}
            title="Design"
            body="Posters, social posts and graphics from size presets."
            hint="Opens the Photo workspace"
            onClick={() => go({ kind: "new", mode: "photo" })}
          />
          <Card
            pixel
            icon={<Puzzle size={20} />}
            title="Sprite"
            body="Pixel art and animation for games, saved to a game Project."
            hint="Opens Sprite setup, then the Pixel workspace"
            onClick={() => go({ kind: "new", mode: "sprite" })}
          />
        </div>

        <section className="mt-12">
          <div className="flex items-baseline gap-3">
            <h2 className="text-base font-semibold">Recent</h2>
            <span className="text-xs text-ink-faint">Autosaved in this browser</span>
          </div>
          {recent.length === 0 ? (
            <p className="mt-4 text-sm text-ink-dim">Nothing yet. What you make here is kept in this browser.</p>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {recent.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => go({ kind: "tab", id: d.id })}
                  className="flex items-center gap-3 rounded-xl border border-panel-border bg-panel p-4 text-left transition-colors hover:border-accent/60"
                >
                  <FileImage size={18} className="shrink-0 text-ink-dim" />
                  <span className="truncate text-sm">{d.name}</span>
                  {session?.activeDocId === d.id && (
                    <span className="ml-auto shrink-0 text-[11px] text-ink-faint">last open</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="mt-12">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Game Projects</h2>
            {!game && (
              <button
                type="button"
                onClick={() => go({ kind: "game" })}
                className="flex items-center gap-2 rounded-lg border border-panel-border px-3 py-1.5 text-sm text-ink-dim transition-colors hover:text-ink"
              >
                <Plus size={15} /> Connect a game
              </button>
            )}
          </div>
          {game ? (
            <button
              type="button"
              onClick={() => go({ kind: "game" })}
              className="mt-4 grid w-full grid-cols-3 gap-4 rounded-xl border border-panel-border bg-panel px-5 py-4 text-left text-sm transition-colors hover:border-[#ffb38a]/60"
            >
              <span>
                <span className="block font-medium">{game.name || "Untitled game"}</span>
                <span className="text-xs text-ink-faint">{game.handshake ? "Connected" : "Not connected yet"}</span>
              </span>
              <span className="text-ink-dim">{sprites} {sprites === 1 ? "sprite" : "sprites"}</span>
              <span className="truncate font-mono text-xs text-ink-dim">{game.folderLabel || "Not linked"}</span>
            </button>
          ) : (
            <p className="mt-4 flex items-center gap-2 text-sm text-ink-dim">
              <Gamepad2 size={16} /> No game connected. Connect one to draw its sprites and export them back.
            </p>
          )}
        </section>
      </main>
    </div>
  );
}

function Card(props: {
  icon: React.ReactNode;
  title: string;
  body: string;
  hint: string;
  pixel?: boolean;
  onClick: () => void;
}) {
  const { pixel } = props;
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={
        "flex flex-col items-start rounded-2xl border p-6 text-left transition-colors " +
        (pixel
          ? "border-[#ffb38a]/50 bg-[#3a2a20]/60 hover:border-[#ffb38a]"
          : "border-panel-border bg-panel hover:border-accent/60")
      }
    >
      <span
        className={
          "flex h-11 w-11 items-center justify-center rounded-xl " +
          (pixel ? "text-[#ffb38a]" : "bg-accent/15 text-accent")
        }
      >
        {props.icon}
      </span>
      <span className="mt-4 text-lg font-semibold">{props.title}</span>
      <span className="mt-2 text-sm text-ink-dim">{props.body}</span>
      <span className={"mt-4 text-xs " + (pixel ? "text-[#ffb38a]" : "text-accent")}>{props.hint}</span>
    </button>
  );
}
