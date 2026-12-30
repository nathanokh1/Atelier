"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDownToLine, Check, LoaderCircle } from "lucide-react";
import { desktop } from "@/core/desktop";
import { placeOf } from "@/core/help/place";
import type { UpdateStatus } from "@/core/update";

const CHECK_MS = 15 * 60_000;
const GIVE_UP_MS = 15 * 60_000;

type Found = { how: "app" | "local" | "site"; available: boolean; checked: boolean; version?: string };

const VERSION = process.env.ATELIER_VERSION;
const WHERE = {
  app: ["Mac app", "This is the Atelier app on this computer."],
  local: ["This computer", "This is the Atelier installed on this computer."],
  live: ["Website", "This is the Atelier website. The Atelier on your computer is separate, with its own projects and updates."],
  preview: ["Preview", "This is a preview link of the Atelier website."],
} as const;

async function look(now: boolean): Promise<Found | null> {
  const app = desktop();
  if (app) {
    const update = await app.update?.check(now);
    return update ? { how: "app", available: update.available, checked: Boolean(update.checked), version: update.version } : null;
  }
  const res = await fetch(`/api/update${now ? "?now=1" : ""}`, { cache: "no-store" });
  if (!res.ok) return null;
  const status = (await res.json()) as UpdateStatus;
  if (status.kind === "site") return { how: "site", available: Boolean(status.commit && process.env.ATELIER_COMMIT && status.commit !== process.env.ATELIER_COMMIT), checked: Boolean(status.checked) };
  return { how: "local", available: status.available, checked: Boolean(status.checked), version: status.version };
}

/** In the top bar of every page: a button when there's a newer Atelier, else the version and which copy this is. */
export function UpdateButton() {
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [place, setPlace] = useState<keyof typeof WHERE | null>(null);
  const [looking, setLooking] = useState(true);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const check = useCallback((now = false) => {
    setLooking(true);
    return look(now).then(setFound, () => setFound(null)).finally(() => setLooking(false));
  }, []);

  useEffect(() => {
    setPlace(desktop() ? "app" : placeOf(window.location.hostname));
    let last = 0;
    const again = () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      void check();
    };
    again();
    const timer = window.setInterval(again, CHECK_MS);
    window.addEventListener("focus", again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", again);
    };
  }, [check]);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", away);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", away);
    };
  }, [open]);

  const update = async () => {
    if (!found) return;
    if (found.how === "site") return window.location.reload();
    setBusy("Getting the new version");
    try {
      if (found.how === "app") {
        // The app closes and opens again by itself, so an answer means it didn't work.
        const { ok, message } = await desktop()!.update!.install();
        if (!ok) throw new Error(message);
        return;
      }
      const res = await fetch("/api/update", { method: "POST" });
      const started = (await res.json()) as { id?: string; error?: string };
      if (!started.id) throw new Error(started.error || "The update didn't start. Try again.");
      const until = Date.now() + GIVE_UP_MS;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 1500));
        // No answer is normal: Atelier is off while it installs.
        const status = await fetch("/api/update", { cache: "no-store" }).then((r) => r.json() as Promise<UpdateStatus>).catch(() => null);
        if (status?.run?.id !== started.id) continue;
        if (status.run.state === "done") return window.location.reload();
        if (status.run.state === "failed") throw new Error(status.run.message);
        setBusy(status.run.message);
      }
      throw new Error("Atelier hasn't come back yet. Open it again the way you usually do. Your work is safe.");
    } catch (error) {
      setBusy("");
      setProblem((error as Error).message);
    }
  };

  if (!found?.available) {
    if (!place) return null;
    const [name, what] = WHERE[place];
    const state = looking && !found ? "" : found?.checked ? "Up to date" : "";
    return (
      <span ref={box} className="relative shrink-0">
        <button type="button" aria-expanded={open} aria-label={`Atelier version ${VERSION}, ${name}${state ? `, ${state}` : ""}`} onClick={() => { setOpen(!open); if (!open) void check(true); }} className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-panel-border px-2.5 py-1 text-xs text-ink-dim hover:text-ink">
          v{VERSION} · {name}{state && <span className="hidden items-center gap-1 text-[#6fd39a] md:flex"><Check size={12} /> {state}</span>}
        </button>
        {open && (
          <div role="dialog" aria-label="Atelier version" className="absolute right-0 top-full z-50 mt-2 w-72 whitespace-normal rounded-xl border border-panel-border bg-panel p-4 text-left text-xs text-ink-dim shadow-lg">
            <p className="text-sm font-semibold text-ink">Atelier {VERSION}</p>
            <p className="mt-1">{what}</p>
            <p role="status" className="mt-2 text-ink">{looking ? "Looking for a newer version…" : found?.checked ? "You have the latest version." : "Atelier couldn't check for a newer version."}</p>
            <p className="mt-2">When there&apos;s a newer one, an Update Atelier button shows here.</p>
          </div>
        )}
      </span>
    );
  }
  return (
    <>
      <button type="button" onClick={() => void update()} disabled={Boolean(busy)} title={found.version ? `Version ${found.version} is ready` : "A newer Atelier is ready"} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#ffb38a] px-3 py-1 text-xs font-semibold text-black hover:brightness-110">
        <ArrowDownToLine size={14} /> Update Atelier
      </button>
      {(busy || problem) && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3">
          <div role="dialog" aria-modal="true" aria-label="Update Atelier" className="w-full max-w-md rounded-2xl border border-panel-border bg-panel p-5 text-ink">
            <h2 className="flex items-center gap-2 text-lg font-bold">{busy && <LoaderCircle size={18} className="animate-spin text-[#ffb38a]" />}{busy ? "Updating Atelier" : "Atelier wasn't updated"}</h2>
            <p role="status" className="mt-2 text-sm text-ink-dim">{busy ? `${busy}…` : problem}</p>
            {busy && <p className="mt-2 text-sm text-ink-dim">{found.how === "app" ? "This takes a few minutes. Atelier closes and opens again by itself." : "This takes a minute or two. Keep this page open: it comes back by itself."} Your projects and keys stay.</p>}
            {problem && <div className="mt-4 flex justify-end"><button type="button" autoFocus onClick={() => setProblem("")} className="rounded-lg border border-panel-border px-3 py-1.5 text-sm">Close</button></div>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
