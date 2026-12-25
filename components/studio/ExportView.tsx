"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { ART_JSON_FILE, ART_SWIFT_FILE, MANIFEST_FILE, OUTPUT_FORMAT_LABEL, SLOT_STATUS_LABEL, SPRITE_TYPES, resolveLook, rowLabel, slotSpec, sourceFileName, tierLabel, type GameSlot, type SpriteType, type UpgradeLook } from "@/core/game";
import { ConnectionPill } from "@/components/game/ConnectionPill";
import { TypeBadge } from "@/components/game/badges";
import { cn } from "@/components/ui/cn";
import type { SpriteProject } from "@/state/projects";
import { isWatching, useGame } from "@/state/game-store";

type Filter = "all" | "ready" | "code" | "exported";
const tickable = (s: GameSlot) => (s.status === "ready" || s.status === "changed") && slotSpec(s).type !== "code";

/**
 * "Send art to <game>" (NOK-393). Ready and Changed sprites have tick boxes,
 * ticked by default; Exported sprites always go along so the game keeps them.
 * Everything is written together or not at all.
 */
export function ExportView() {
  const project = useGame((s) => s.project)!;
  const handshake = useGame((s) => s.handshake)!;
  const folder = useGame((s) => s.folder);
  const exporting = useGame((s) => s.exporting);
  const problems = useGame((s) => s.exportProblems);
  const warnings = useGame((s) => s.exportWarnings);
  const message = useGame((s) => s.exportMessage);
  const heartbeatAt = useGame((s) => s.heartbeatAt);
  const exportToGame = useGame((s) => s.exportToGame);
  const updateProject = useGame((s) => s.updateProject);
  const refreshChanged = useGame((s) => s.refreshChanged);
  const [filter, setFilter] = useState<Filter>("all");
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [whereOpen, setWhereOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void refreshChanged();
    useGame.setState({ exportMessage: null, exportProblems: [], exportWarnings: [] });
  }, [refreshChanged]);
  // "Export only these" from the Library: everything else starts unticked.
  useEffect(() => {
    const only = new URLSearchParams(window.location.search).get("only")?.split(",");
    if (only) setUnticked(new Set(project.slots.filter((s) => !only.includes(s.id)).map((s) => s.name)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const slots = project.slots.filter((s) => !s.archived);
  const ticked = slots.filter((s) => tickable(s) && !unticked.has(s.name));
  const carried = slots.filter((s) => s.status === "exported" && slotSpec(s).type !== "code");
  const fresh = ticked.filter((s) => !s.exportedFingerprint).length;
  const changed = ticked.length - fresh;
  const inCode = slots.filter((s) => s.status === "in-game-code").length;
  const outgoing = [...ticked, ...carried];
  const skip = slots.filter((s) => tickable(s) && unticked.has(s.name)).map((s) => s.name);

  // Sent before, but not this time: the game would go back to its own art for these.
  const dropped = slots.filter((s) => skip.includes(s.name) && s.exportedFingerprint);

  const run = () => {
    if (exporting || ticked.length === 0) return;
    void exportToGame({ skip });
  };
  // ⌘E on this page exports what's ticked.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
        e.preventDefault();
        run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const show = (s: GameSlot) =>
    filter === "all" || (filter === "ready" && tickable(s)) || (filter === "code" && s.status === "in-game-code") || (filter === "exported" && s.status === "exported");
  const groups = useMemo(
    () => SPRITE_TYPES.map((t) => ({ type: t as SpriteType, rows: slots.filter((s) => slotSpec(s).type === t && show(s)) })).filter((g) => g.rows.length),
    [slots, filter], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const watching = isWatching(heartbeatAt);
  const last = project.game.lastExport;
  const counts = { all: slots.length, ready: slots.filter(tickable).length, code: inCode, exported: slots.filter((s) => s.status === "exported").length };

  return (
    <div className="p-5">
      <h1 className="text-2xl font-bold">Send art to {handshake.game.name}</h1>
      <p className="mt-1 text-sm text-ink-dim">Tick the Ready sprites to send. {handshake.game.name} uses each one in place of its coded version as soon as it&apos;s exported.</p>
      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="rounded-xl border border-panel-border bg-panel">
          <div className="flex flex-wrap gap-1.5 border-b border-panel-border p-3">
            {(["all", "ready", "code", "exported"] as Filter[]).map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", filter === f ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border text-ink-dim")}>
                {f === "all" ? "All" : f === "ready" ? "Ready" : f === "code" ? "In game code" : "Exported"} {counts[f]}
              </button>
            ))}
          </div>
          {groups.length === 0 && <p className="p-4 text-sm text-ink-dim">No sprites here.</p>}
          {groups.map((g) => (
            <div key={g.type}>
              <div className="flex items-center gap-2 px-3 pb-1 pt-3"><TypeBadge type={g.type} /><span className="text-[11px] text-ink-faint">{g.rows.length}</span></div>
              {g.rows.map((s) => {
                const can = tickable(s);
                const on = can && !unticked.has(s.name);
                return (
                  <label key={s.id} className={cn("flex items-center gap-3 border-t border-panel-border px-3 py-2 text-sm", on && "bg-[#3a2a20]/60", can ? "cursor-pointer" : "cursor-default")}>
                    <input
                      type="checkbox"
                      aria-label={`Send ${s.name}`}
                      disabled={!can}
                      checked={on}
                      onChange={() => setUnticked((prev) => { const next = new Set(prev); if (next.has(s.name)) next.delete(s.name); else next.add(s.name); return next; })}
                      className={cn("h-4 w-4 accent-[#ffb38a]", !can && "invisible")}
                    />
                    <span className="min-w-0 flex-1 truncate font-mono">{s.name}</span>
                    <span className={cn("text-xs", s.status === "exported" ? "text-[#6fd39a]" : can ? "text-[#ffb38a]" : "text-ink-faint")}>
                      {can ? `Ready · ${s.exportedFingerprint ? "changed" : "new"}` : SLOT_STATUS_LABEL[s.status]}
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
        </section>

        <div className="space-y-4">
          <section className="rounded-xl border border-panel-border bg-panel p-4">
            <div className="flex items-center gap-2"><h2 className="font-semibold">Export to {handshake.game.name}</h2><ConnectionPill /></div>
            <p className="mt-1 text-xs text-ink-dim">
              {folder ? <>Folder <span className="font-mono text-ink">{folder.name}</span> ({project.game.folderLabel})</> : <>No folder linked, so it downloads a .zip for <span className="font-mono text-ink">{project.game.folderLabel}</span></>} · {OUTPUT_FORMAT_LABEL[project.game.format]} · palette {handshake.palette.name}
            </p>
            <div className="mt-3 flex gap-6">
              {[["going out", ticked.length], ["new", fresh], ["changed", changed], ["still in code", inCode]].map(([label, n]) => (
                <div key={label as string}><div className="text-2xl font-bold">{n}</div><div className="text-[11px] text-ink-faint">{label}</div></div>
              ))}
            </div>
            <p className="mt-4 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">Files it writes</p>
            <ul className="mt-1 divide-y divide-panel-border text-xs">
              <FileRow name={ART_SWIFT_FILE} note={`${outgoing.length} sprites as palette numbers, compiled into the app`} />
              <FileRow name={ART_JSON_FILE} note="same data, read live by DEBUG builds" />
              <FileRow name={MANIFEST_FILE} note={outgoing.length ? `overrides: ${outgoing.map((s) => s.name).slice(0, 4).join(", ")}${outgoing.length > 4 ? "…" : ""}` : "names and fingerprints"} />
              {ticked.map((s) => <FileRow key={s.name} name={`Source/${sourceFileName(s.name)}`} note="your source file, for next time" plus />)}
            </ul>
            <p className="mt-2 text-[11px] text-ink-faint">Ticked and already-exported sprites go out together; unticked ones are left out. Sprites still in code are untouched, so the game keeps drawing them itself.</p>
          </section>

          <UpgradeSummary project={project} going={new Set(outgoing.map((s) => s.id))} unticked={unticked} setUnticked={setUnticked} />

          <section className="rounded-xl border border-panel-border bg-panel p-4">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold">Live preview</h2>
              <span className={cn("rounded-full px-2 py-0.5 text-[10px]", watching ? "bg-emerald-500/15 text-[#6fd39a]" : "bg-zinc-600/30 text-zinc-300")}>{watching ? "Simulator watching" : "No Simulator watching"}</span>
            </div>
            <p className="mt-1 text-xs text-ink-dim">
              {heartbeatAt ? `${handshake.game.name} (Debug) last checked in ${Math.max(0, Math.round((now - heartbeatAt) / 1000))} s ago.` : folder ? `Run ${handshake.game.name}'s DEBUG build with ATELIER_ART_PATH pointing at this folder.` : "Link the game folder on Overview to see the Simulator here."}
            </p>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={project.game.exportOnSave} onChange={(e) => void updateProject({ exportOnSave: e.target.checked })} className="h-4 w-4 accent-[#ffb38a]" />
              Export on every save while the Simulator is watching
            </label>
            <p className="mt-1 text-[11px] text-ink-faint">Debug builds only. A release build never reads this file.</p>
          </section>

          {dropped.length > 0 && (
            <p role="note" className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-200">
              {dropped.map((s) => s.name).slice(0, 4).join(", ")}{dropped.length > 4 ? ` and ${dropped.length - 4} more` : ""} {dropped.length === 1 ? "is" : "are"} in the game now but unticked, so {handshake.game.name} goes back to its own art for {dropped.length === 1 ? "it" : "them"}. Tick {dropped.length === 1 ? "it" : "them"} to keep Atelier&apos;s.
            </p>
          )}
          {(message || problems.length > 0) && (
            <section className="space-y-2" aria-live="polite">
              {message && <p className="text-sm text-ink">{message}</p>}
              {problems.map((p) => (
                <div key={p.slot} className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                  <p className="font-mono">{p.slot}</p>
                  {p.errors.map((e) => <p key={e}>· {e}</p>)}
                </div>
              ))}
            </section>
          )}
          {warnings.length > 0 && <details className="text-[11px] text-ink-faint"><summary>{warnings.length} warning(s)</summary>{warnings.map((w) => <p key={w}>{w}</p>)}</details>}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink-faint">{last ? `Last export ${new Date(last.at).toLocaleString()} · ${last.files.length} files` : "Not exported yet"}</span>
            <button type="button" onClick={() => setWhereOpen((v) => !v)} className="ml-auto rounded-lg border border-panel-border px-3 py-1.5 text-sm">Show in Finder</button>
            <button type="button" disabled={exporting || ticked.length === 0} onClick={run} className="flex items-center gap-2 rounded-lg bg-[#ffb38a] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-40">
              {exporting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {exporting ? "Exporting…" : folder ? `Export ${ticked.length} sprite${ticked.length === 1 ? "" : "s"}` : `Download ${ticked.length} sprite${ticked.length === 1 ? "" : "s"} (.zip)`} <span className="font-mono opacity-60">⌘E</span>
            </button>
          </div>
          {whereOpen && (
            <p className="rounded-lg bg-panel-sunken p-3 text-xs text-ink-dim">
              {folder
                ? <>The files go in the folder you linked, <span className="font-mono text-ink">{folder.name}</span>, which is <span className="font-mono text-ink">{project.game.folderLabel}</span> in the game repo. A browser can&apos;t open Finder; the desktop app will (NOK-231).</>
                : <>No folder is linked, so exports download as a .zip. Unzip it into <span className="font-mono text-ink">{project.game.folderLabel}</span> in the game repo, or link the folder on Overview.</>}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Upgrade lines in this export: tick a whole line, and see which tiers show another one. */
function UpgradeSummary({ project, going, unticked, setUnticked }: { project: SpriteProject; going: Set<string>; unticked: Set<string>; setUnticked: (s: Set<string>) => void }) {
  if (!project.upgrades?.length) return null;
  return (
    <section aria-label="Upgrades" className="rounded-xl border border-panel-border bg-panel p-4">
      <h2 className="font-semibold">Upgrades</h2>
      <ul className="mt-1 space-y-2 text-xs">
        {project.upgrades.map((line) => {
          const mine = project.slots.filter((s) => tickable(s) && !s.archived && line.looks.some((l) => l.slot === s.id));
          const on = mine.length > 0 && mine.every((s) => !unticked.has(s.name));
          const has = (l: UpgradeLook) => going.has(l.slot);
          const sent = line.looks.filter(has).length;
          const back = line.tiers.flatMap((t) => line.rows.flatMap((r) => {
            const look = resolveLook(line, { ...r, tier: t.id }, has);
            return look?.tier === t.id ? [] : [`${tierLabel(line, t.id)}${line.rows.length > 1 ? ` ${rowLabel(r)}` : ""} shows ${look ? tierLabel(line, look.tier) : "the game's own art"}`];
          }));
          return (
            <li key={line.id}>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" aria-label={`Send all of ${line.name}`} disabled={!mine.length} checked={on} onChange={() => { const next = new Set(unticked); for (const s of mine) if (on) next.add(s.name); else next.delete(s.name); setUnticked(next); }} className="h-4 w-4 accent-[#ffb38a] disabled:invisible" />
                {line.name}<span className="text-xs text-ink-faint">{sent} of {line.looks.length} looks go out</span>
              </label>
              {sent > 0 && back.length > 0 && <p className="ml-6 text-ink-dim">{back.join(". ")}.</p>}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-ink-faint">The levels are written to {MANIFEST_FILE}. The game needs code that reads them before tiers change on their own.</p>
    </section>
  );
}

function FileRow({ name, note, plus }: { name: string; note: string; plus?: boolean }) {
  return (
    <li className="flex items-center gap-2 py-1.5">
      <span className="w-3 text-[#ffb38a]">{plus ? "+" : "~"}</span>
      <span className="font-mono text-ink">{name}</span>
      <span className="ml-auto truncate pl-3 text-ink-faint">{note}</span>
    </li>
  );
}
