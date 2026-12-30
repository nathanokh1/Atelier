"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDownToLine, LoaderCircle } from "lucide-react";
import { desktop } from "@/core/desktop";
import type { UpdateStatus } from "@/core/update";

const CHECK_MS = 15 * 60_000;
const GIVE_UP_MS = 15 * 60_000;

type Found = { how: "app" | "local" | "site"; version?: string };

async function look(): Promise<Found | null> {
  const app = desktop();
  if (app) {
    const update = await app.update?.check();
    return update?.available ? { how: "app", version: update.version } : null;
  }
  const res = await fetch("/api/update", { cache: "no-store" });
  if (!res.ok) return null;
  const status = (await res.json()) as UpdateStatus;
  if (status.kind === "site") return status.commit && process.env.ATELIER_COMMIT && status.commit !== process.env.ATELIER_COMMIT ? { how: "site" } : null;
  return status.available ? { how: "local", version: status.version } : null;
}

/** Shows only when there's a newer Atelier, in the top bar of every page. */
export function UpdateButton() {
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let live = true;
    let last = 0;
    const check = () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      void look().then((f) => { if (live) setFound(f); }, () => undefined);
    };
    check();
    const timer = window.setInterval(check, CHECK_MS);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, []);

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

  if (!found) return null;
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
