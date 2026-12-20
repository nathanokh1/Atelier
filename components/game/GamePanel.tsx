"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, FolderOpen, RefreshCw, Send, X } from "lucide-react";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import {
  ART_JSON_FILE,
  ART_SWIFT_FILE,
  DEVELOPER_CHECKLIST,
  GameSlot,
  HANDSHAKE_FILE,
  HandshakeSprite,
  MANIFEST_FILE,
  OUTPUT_FORMAT_LABEL,
  OUTPUT_FORMAT_READY,
  OutputFormat,
  SLOT_STATUS_LABEL,
  SPRITE_TYPES,
  SPRITE_TYPE_LABEL,
  SlotStatus,
  SpriteType,
  base64ToBytes,
  codedParts,
  developerInstructions,
  exportableStatus,
  slotSpec,
  sourceFileName,
} from "@/core/game";
import { loadProjects } from "@/state/projects";
import { openGameDocs } from "@/state/editor-store";
import { canLinkFolders } from "@/state/game-folder";
import { isWatching, useGame } from "@/state/game-store";
import { cn } from "@/components/ui/cn";
import { PixelPreview, fitScale } from "./PixelPreview";
import { StatusChip, TypeBadge } from "./badges";
import { codedThumb } from "./thumbs";

export function GamePanel() {
  const open = useGame((s) => s.panelOpen);
  const tab = useGame((s) => s.panelTab);
  const project = useGame((s) => s.project);
  const handshake = useGame((s) => s.handshake);
  const close = useGame((s) => s.closePanel);
  if (!open) return null;
  const tabs: { id: typeof tab; label: string; disabled?: boolean }[] = [
    { id: "sprites", label: "Sprites", disabled: !handshake },
    { id: "connect", label: "Connect a game" },
    { id: "export", label: "Export", disabled: !handshake },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={close}>
      <div className="flex max-h-[88vh] w-full max-w-4xl animate-fade-in flex-col rounded-2xl border border-panel-border bg-panel shadow-panel" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-panel-border px-5 py-3">
          <h2 className="text-base font-semibold text-ink">{project?.name ?? "Game"}</h2>
          <ConnectionPill />
          <div className="ml-4 flex gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                disabled={t.disabled}
                onClick={() => useGame.setState({ panelTab: t.id })}
                className={cn("rounded-md px-3 py-1 text-xs", tab === t.id ? "bg-[#3a2a20] text-[#ffb38a]" : "text-ink-dim hover:text-ink", t.disabled && "opacity-40")}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button onClick={close} className="ml-auto text-ink-dim hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === "sprites" && <SpritesTab />}
          {tab === "connect" && <ConnectTab />}
          {tab === "export" && <ExportTab />}
        </div>
      </div>
    </div>
  );
}

export function ConnectionPill() {
  const project = useGame((s) => s.project);
  const handshake = useGame((s) => s.handshake);
  const heartbeatAt = useGame((s) => s.heartbeatAt);
  if (!project) return null;
  if (!handshake) return <span className="rounded-full bg-zinc-600/30 px-2 py-0.5 text-[10px] text-zinc-300">Not connected</span>;
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-[#6fd39a]">
      Connected
      {isWatching(heartbeatAt) && <span className="flex items-center gap-1 text-[#ffd36b]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ffd36b]" />Simulator watching</span>}
    </span>
  );
}

// ---- Sprites (library view of the game's slots) ----------------------------

function SpritesTab() {
  const project = useGame((s) => s.project)!;
  const handshake = useGame((s) => s.handshake);
  const openSlot = useGame((s) => s.openSlot);
  const setSlotStatus = useGame((s) => s.setSlotStatus);
  const refreshChanged = useGame((s) => s.refreshChanged);
  const [type, setType] = useState<SpriteType | "all">("all");
  const [status, setStatus] = useState<SlotStatus | "all">("all");
  useEffect(() => {
    void refreshChanged();
  }, [refreshChanged]);
  const all = handshake?.sprites ?? [];
  const openDocs = openGameDocs();
  const slots = project.slots.filter((s) => (type === "all" || slotSpec(s).type === type) && (status === "all" || s.status === status));
  const count = (t: SpriteType) => project.slots.filter((s) => slotSpec(s).type === t).length;
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-[11px] text-ink-faint">Type</span>
        <FilterChip on={type === "all"} onClick={() => setType("all")}>All {project.slots.length}</FilterChip>
        {SPRITE_TYPES.filter((t) => count(t) > 0).map((t) => (
          <FilterChip key={t} on={type === t} onClick={() => setType(t)}>{SPRITE_TYPE_LABEL[t]} {count(t)}</FilterChip>
        ))}
        <span className="ml-4 mr-1 text-[11px] text-ink-faint">Status</span>
        <select value={status} onChange={(e) => setStatus(e.target.value as SlotStatus | "all")} className="rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink">
          <option value="all">Any</option>
          {(Object.keys(SLOT_STATUS_LABEL) as SlotStatus[]).map((s) => <option key={s} value={s}>{SLOT_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      {slots.length === 0 && <p className="text-sm text-ink-dim">No sprites match.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {slots.map((slot) => {
          const doc = openDocs.find((d) => d.projectId === project.id && d.slot === slot.name);
          const img = doc ? doc.engine.readFramePixels(doc.engine.graph.getFrames()[0].id) : codedThumb(all.find((s) => s.name === slot.name), all);
          return <SlotCard key={slot.name} slot={slot} image={img} onOpen={() => void openSlot(slot.name)} onStatus={(s) => void setSlotStatus(slot.name, s)} />;
        })}
      </div>
    </div>
  );
}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cn("rounded-full px-2.5 py-0.5 text-[11px]", on ? "bg-[#3a2a20] text-[#ffb38a]" : "bg-panel-sunken text-ink-dim hover:text-ink")}>
      {children}
    </button>
  );
}

function SlotCard({ slot, image, onOpen, onStatus }: { slot: GameSlot; image: PixelImage | null; onOpen: () => void; onStatus: (s: SlotStatus) => void }) {
  const spec = slotSpec(slot);
  const code = spec.type === "code";
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-panel-border bg-panel-raised p-3">
      <div className="flex h-20 items-center justify-center rounded-lg bg-panel-sunken">
        {image ? <PixelPreview image={image} scale={fitScale(image.width, image.height, 120, 64)} /> : <span className="text-[11px] text-ink-faint">{code ? "Drawn in code" : "No pixels yet"}</span>}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink" title={slot.name}>{slot.name}</span>
        <TypeBadge type={spec.type} />
      </div>
      <div className="flex items-center gap-1">
        <StatusChip status={slot.status} />
        <span className="ml-auto font-mono text-[10px] text-ink-faint">{spec.width}×{spec.height}</span>
      </div>
      {!code && (
        <div className="flex gap-1">
          <button onClick={onOpen} className="flex-1 rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink hover:bg-panel">Open</button>
          <select
            value={slot.status === "changed" || slot.status === "exported" ? "" : slot.status === "planned" ? "in-progress" : slot.status}
            onChange={(e) => e.target.value && onStatus(e.target.value as SlotStatus)}
            className="rounded-md bg-panel-sunken px-1 py-1 text-[11px] text-ink-dim"
            title="Keep the coded art, or send Atelier's"
          >
            {(slot.status === "changed" || slot.status === "exported") && <option value="">{SLOT_STATUS_LABEL[slot.status]}</option>}
            <option value="in-game-code">Keep in game code</option>
            <option value="in-progress">In progress</option>
            <option value="ready">Ready</option>
          </select>
        </div>
      )}
    </div>
  );
}

// ---- Connect a game --------------------------------------------------------

/**
 * Connect a game. In the Sprite Studio (forProject set) it always works on that
 * project: no picker, and the steps follow that project's own game link.
 */
export function ConnectTab({ forProject }: { forProject?: string } = {}) {
  const gameProject = useGame((s) => s.project);
  const project = forProject ? (gameProject?.id === forProject ? gameProject : null) : gameProject;
  const createProject = useGame((s) => s.createProject);
  const updateProject = useGame((s) => s.updateProject);
  const linkFolder = useGame((s) => s.linkFolder);
  const checkHandshake = useGame((s) => s.checkHandshake);
  const loadHandshakeText = useGame((s) => s.loadHandshakeText);
  const disconnect = useGame((s) => s.disconnect);
  const folder = useGame((s) => s.folder);
  const error = useGame((s) => s.connectionError);
  const handshake = useGame((s) => s.handshake);
  const selectProject = useGame((s) => s.selectProject);
  const ownName = () => (forProject ? loadProjects().find((p) => p.id === forProject)?.name ?? "" : "");
  const [name, setName] = useState(project?.name ?? ownName());
  const [format, setFormat] = useState<OutputFormat>(project?.game.format ?? "swift");
  const [folderLabel, setFolderLabel] = useState(project?.game.folderLabel ?? "Art/Atelier");
  const [paletteChoice, setPaletteChoice] = useState<"game" | "atelier">(project?.game.paletteChoice ?? "game");
  // Which project to link: an existing one from Home, or a new one.
  const [linkTo, setLinkTo] = useState<string>(project?.id ?? forProject ?? "");
  const [others, setOthers] = useState(() => loadProjects());
  useEffect(() => {
    setName(project?.name ?? ownName());
    setFormat(project?.game.format ?? "swift");
    setFolderLabel(project?.game.folderLabel ?? "Art/Atelier");
    setPaletteChoice(project?.game.paletteChoice ?? "game");
    setLinkTo(project?.id ?? forProject ?? "");
    setOthers(loadProjects());
  }, [project?.id, forProject]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string) => {
    setLinkTo(id);
    const chosen = others.find((p) => p.id === id);
    if (chosen?.game) void selectProject(id);
    else if (chosen) setName(chosen.name);
  };
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const md = useMemo(() => developerInstructions({ game: name || "Your game", folder: folderLabel || "Art/Atelier" }), [name, folderLabel]);

  const save = async () => {
    if (!project || linkTo !== project.id) await createProject({ name, format, folderLabel, paletteChoice, projectId: linkTo || undefined });
    else await updateProject({ name, format, folderLabel, paletteChoice });
  };
  const dirty = !project || linkTo !== project.id || project.name !== name || project.game.format !== format || project.game.folderLabel !== folderLabel || project.game.paletteChoice !== paletteChoice;

  return (
    <div className="grid gap-6 p-5 md:grid-cols-2">
      <section className="space-y-4">
        <Step n={1} title="Game">
          {!forProject && others.length > 0 && (
            <Field label="Project">
              <select value={linkTo} onChange={(e) => pick(e.target.value)} className="w-full rounded-md bg-panel-sunken px-2 py-1.5 text-sm text-ink">
                <option value="">New project</option>
                {others.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}{p.game ? " · game linked" : ` · ${p.slots.length} planned`}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bap" className="w-full rounded-md bg-panel-sunken px-2 py-1.5 text-sm text-ink" /></Field>
          <Field label="Output">
            <div className="grid grid-cols-2 gap-1">
              {(Object.keys(OUTPUT_FORMAT_LABEL) as OutputFormat[]).map((f) => (
                <button key={f} aria-pressed={format === f} disabled={!OUTPUT_FORMAT_READY[f]} onClick={() => setFormat(f)} className={cn("rounded-md px-2 py-1.5 text-left text-xs", format === f ? "bg-[#3a2a20] text-[#ffb38a]" : "bg-panel-sunken text-ink-dim", !OUTPUT_FORMAT_READY[f] && "opacity-40")}>
                  {OUTPUT_FORMAT_LABEL[f]}{!OUTPUT_FORMAT_READY[f] && <span className="block text-[10px]">Later</span>}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Where files go (path in the game repo)">
            <input value={folderLabel} onChange={(e) => setFolderLabel(e.target.value)} className="w-full rounded-md bg-panel-sunken px-2 py-1.5 font-mono text-xs text-ink" />
          </Field>
          <Field label="Palette">
            <div className="space-y-1 text-xs">
              <label className="flex gap-2 text-ink-dim"><input type="radio" checked={paletteChoice === "game"} onChange={() => setPaletteChoice("game")} /> Use the game&apos;s palette (from the handshake)</label>
              <label className="flex gap-2 text-ink-dim"><input type="radio" checked={paletteChoice === "atelier"} onChange={() => setPaletteChoice("atelier")} /> Give the game Atelier&apos;s palette (it reads AtelierArt.palette)</label>
            </div>
            <PaletteSwatches choice={paletteChoice} />
          </Field>
          <div className="flex gap-2">
            <button disabled={!dirty || !name.trim()} onClick={() => void save()} className="rounded-md bg-[#ffb38a] px-3 py-1.5 text-xs font-medium text-black disabled:opacity-40">{project && linkTo === project.id ? "Save" : linkTo ? "Link game to project" : "Create project"}</button>
            {project && <button onClick={() => void disconnect()} className="rounded-md px-3 py-1.5 text-xs text-ink-dim hover:text-red-300" title="The project and its sprites stay; only the game link is removed">Disconnect game</button>}
          </div>
        </Step>

        {project && (
          <Step n={2} title="Link the folder">
            {canLinkFolders() ? (
              <button onClick={() => void linkFolder()} className="flex items-center gap-2 rounded-md bg-panel-sunken px-3 py-1.5 text-xs text-ink hover:bg-panel-raised">
                <FolderOpen size={14} /> {folder ? `Linked: ${folder.name}` : `Choose ${project.game.folderLabel}`}
              </button>
            ) : (
              <p className="text-[11px] text-ink-faint">This browser can&apos;t link folders. Load the handshake by hand below; exports download as a zip.</p>
            )}
          </Step>
        )}
      </section>

      <section className="space-y-4">
        <Step n={3} title="Developer step (required)">
          <p className="text-xs text-ink-dim">Give these instructions to the game&apos;s developer, or their AI. Until Atelier finds <code className="font-mono">{HANDSHAKE_FILE}</code> the project shows Not connected; exports still work.</p>
          <ul className="space-y-1">
            {DEVELOPER_CHECKLIST.map((c) => <li key={c} className="flex gap-2 text-xs text-ink-dim"><Check size={12} className="mt-0.5 shrink-0 text-ink-faint" />{c}</li>)}
          </ul>
          <pre className="max-h-48 overflow-auto rounded-lg bg-panel-sunken p-3 font-mono text-[10px] leading-relaxed text-ink-dim">{md}</pre>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => void navigator.clipboard.writeText(md).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })} className="flex items-center gap-1 rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink hover:bg-panel-raised">
              <Copy size={12} /> {copied ? "Copied" : "Copy ATELIER.md"}
            </button>
            <button onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" })); a.download = "ATELIER.md"; a.click(); }} className="flex items-center gap-1 rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink hover:bg-panel-raised">
              <Download size={12} /> Download
            </button>
          </div>
          {project && (
            <div className="space-y-2 rounded-lg border border-panel-border p-3">
              <div className="flex items-center gap-2">
                <ConnectionPill />
                {handshake && <span className="text-[11px] text-ink-faint">{handshake.sprites.length} sprites from {handshake.game.name}</span>}
              </div>
              <ConnectionDetails />
              <div className="flex flex-wrap gap-2">
                {folder && <button onClick={() => void checkHandshake()} className="flex items-center gap-1 rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink hover:bg-panel-raised"><RefreshCw size={12} /> Check for {HANDSHAKE_FILE}</button>}
                <button onClick={() => fileRef.current?.click()} className="rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink-dim hover:text-ink">Load handshake file…</button>
                <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(loadHandshakeText); e.target.value = ""; }} />
              </div>
              {error && <p className="text-[11px] text-amber-300">{error}</p>}
            </div>
          )}
        </Step>
      </section>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-xl border border-panel-border bg-panel-raised p-4">
      <p className="text-sm font-medium text-ink"><span className="mr-2 font-mono text-[#ffb38a]">{n}</span>{title}</p>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-1 text-[11px] text-ink-faint">{label}</p>{children}</div>;
}

// ---- Export ----------------------------------------------------------------

export function ExportTab() {
  const project = useGame((s) => s.project)!;
  const handshake = useGame((s) => s.handshake);
  const folder = useGame((s) => s.folder);
  const exporting = useGame((s) => s.exporting);
  const problems = useGame((s) => s.exportProblems);
  const warnings = useGame((s) => s.exportWarnings);
  const message = useGame((s) => s.exportMessage);
  const heartbeatAt = useGame((s) => s.heartbeatAt);
  const exportToGame = useGame((s) => s.exportToGame);
  const updateProject = useGame((s) => s.updateProject);
  const outgoing = project.slots.filter((s) => !s.archived && exportableStatus(s.status) && slotSpec(s).type !== "code");
  const kept = project.slots.filter((s) => s.status === "in-game-code" || slotSpec(s).type === "code").length;
  const drafts = project.slots.filter((s) => s.status === "in-progress" || s.status === "planned").length;
  return (
    <div className="grid gap-6 p-5 md:grid-cols-2">
      <section className="space-y-3">
        <p className="text-sm font-medium text-ink">Send art to {handshake?.game.name}</p>
        <ul className="space-y-1">
          {outgoing.map((s) => (
            <li key={s.name} className="flex items-center gap-2 rounded-md bg-panel-sunken px-2 py-1.5 text-xs">
              <span className="font-mono text-ink">{s.name}</span>
              <TypeBadge type={slotSpec(s).type} />
              <span className="ml-auto"><StatusChip status={s.status} /></span>
            </li>
          ))}
          {outgoing.length === 0 && <li className="text-xs text-ink-dim">No sprites are Ready yet.</li>}
        </ul>
        <p className="text-[11px] text-ink-faint">{kept} kept in game code · {drafts} in progress or planned (not sent)</p>
        <button disabled={exporting || outgoing.length === 0} onClick={() => void exportToGame()} className="flex items-center gap-2 rounded-md bg-[#ffb38a] px-3 py-1.5 text-xs font-medium text-black disabled:opacity-40">
          <Send size={14} /> {exporting ? "Exporting…" : folder ? `Export to ${folder.name}` : "Download export (.zip)"} <span className="font-mono opacity-60">⌘E</span>
        </button>
        {message && <p className="text-xs text-ink-dim">{message}</p>}
        {problems.map((p) => (
          <div key={p.slot} className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
            <p className="font-mono">{p.slot}</p>
            {p.errors.map((e) => <p key={e}>· {e}</p>)}
          </div>
        ))}
        {warnings.length > 0 && <details className="text-[11px] text-ink-faint"><summary>{warnings.length} warning(s)</summary>{warnings.map((w) => <p key={w}>{w}</p>)}</details>}
      </section>
      <section className="space-y-3">
        <p className="text-sm font-medium text-ink">Files written</p>
        <ul className="space-y-1 font-mono text-[11px] text-ink-dim">
          <li>{project.game.folderLabel}/{ART_SWIFT_FILE} <span className="text-ink-faint">· compiled into the app</span></li>
          <li>{project.game.folderLabel}/{ART_JSON_FILE} <span className="text-ink-faint">· read live by DEBUG builds</span></li>
          <li>{project.game.folderLabel}/{MANIFEST_FILE} <span className="text-ink-faint">· names, fingerprints, overrides</span></li>
          {outgoing.map((s) => <li key={s.name}>{project.game.folderLabel}/Source/{sourceFileName(s.name)}</li>)}
        </ul>
        <p className="text-[11px] text-ink-faint">All files or none. After writing, Ready sprites become Exported.</p>
        <div className="rounded-lg border border-panel-border p-3">
          <div className="flex items-center gap-2 text-xs">
            <span className={cn("h-2 w-2 rounded-full", isWatching(heartbeatAt) ? "animate-pulse bg-[#ffd36b]" : "bg-zinc-600")} />
            <span className="text-ink">{isWatching(heartbeatAt) ? "Simulator watching" : "No Simulator watching"}</span>
          </div>
          <label className="mt-2 flex gap-2 text-xs text-ink-dim">
            <input type="checkbox" checked={project.game.exportOnSave} onChange={(e) => void updateProject({ exportOnSave: e.target.checked })} />
            Export on every save while the Simulator is watching
          </label>
        </div>
        {project.game.lastExport && <p className="text-[11px] text-ink-faint">Last export {new Date(project.game.lastExport.at).toLocaleString()} · {project.game.lastExport.files.length} files</p>}
      </section>
    </div>
  );
}

/** The palette the game will draw with: the handshake's, or the project's own (Atelier's). */
function PaletteSwatches({ choice }: { choice: "game" | "atelier" }) {
  const handshake = useGame((s) => s.handshake);
  const project = useGame((s) => s.project);
  const colors = choice === "game" ? handshake?.palette.colors ?? [] : project?.palette ?? [];
  if (!colors.length) {
    return <p className="mt-2 text-[11px] text-ink-faint">{choice === "game" ? "Swatches appear once Atelier reads the game's handshake." : "This project has no palette yet. Sprites use the editor's palette until one is set."}</p>;
  }
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-1" aria-label="Palette swatches">
        {colors.map((c, i) => <span key={`${c}-${i}`} title={c} className="h-5 w-5 rounded-sm border border-black/30" style={{ background: c }} />)}
      </div>
      {choice === "game" && handshake && handshake.palette.ramps.length > 0 && (
        <div className="space-y-1">
          {handshake.palette.ramps.map((r) => (
            <div key={r.name} className="flex items-center gap-2 text-[11px] text-ink-faint">
              <span className="w-14 truncate">{r.name}</span>
              <span className="flex gap-0.5">{r.indexes.map((i, k) => <span key={k} className="h-3.5 w-3.5 rounded-sm" style={{ background: handshake.palette.colors[i] }} />)}</span>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-ink-faint">{choice === "game" ? `${handshake?.palette.name ?? "Game palette"} · ${colors.length} colors` : `${colors.length} colors from this project`}</p>
    </div>
  );
}

/** Folder, Simulator and last export, under the connection pill. */
function ConnectionDetails() {
  const project = useGame((s) => s.project);
  const folder = useGame((s) => s.folder);
  const writable = useGame((s) => s.folderWritable);
  const heartbeatAt = useGame((s) => s.heartbeatAt);
  if (!project) return null;
  const watching = isWatching(heartbeatAt);
  const last = project.game.lastExport;
  return (
    <ul className="space-y-0.5 text-[11px] text-ink-faint">
      <li>Folder: {folder ? `${folder.name}${writable ? "" : " (read only until you allow writing)"}` : "not linked (exports download as a zip)"}</li>
      <li className="flex items-center gap-1.5">
        <span className={cn("h-1.5 w-1.5 rounded-full", watching ? "animate-pulse bg-[#ffd36b]" : "bg-zinc-600")} />
        {watching ? "Simulator watching" : "No Simulator watching (run the game's DEBUG build with ATELIER_ART_PATH)"}
      </li>
      <li>Last export: {last ? `${new Date(last.at).toLocaleString()} · ${last.files.length} files` : "never"}</li>
    </ul>
  );
}
