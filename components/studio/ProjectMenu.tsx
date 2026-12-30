"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Copy, Gamepad2, Github, Grid3x3, LayoutDashboard, Loader2, MoreHorizontal, Pencil, Share2, Trash2 } from "lucide-react";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { deleteProject, downloadProject, duplicateProject, renameProject } from "@/state/project-actions";
import type { SpriteProject } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

/** The "…" on a project: everything you can do with it without opening it. */
export function ProjectMenu({ project, onRemoved }: { project: SpriteProject; onRemoved?: () => void }) {
  const router = useRouter();
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<"rename" | "remove" | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const sandbox = project.id === SANDBOX_ID;
  const icon = 13;

  const work = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    setError("");
    try {
      await job();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const items: ContextMenuItem[] = [
    { label: "Open Library", icon: <Grid3x3 size={icon} />, onClick: () => router.push(studioPath(project.id, "library")) },
    { label: "Open Overview", icon: <LayoutDashboard size={icon} />, onClick: () => router.push(studioPath(project.id)) },
    ...(!sandbox && !project.game?.connected && !project.game?.madeWith ? [{ label: "Connect a game", icon: <Gamepad2 size={icon} />, onClick: () => router.push(studioPath(project.id)) }] : []),
    ...(sandbox ? [] : project.game?.github
      ? [{ label: "View on GitHub", icon: <Github size={icon} />, onClick: () => void window.open(`https://github.com/${project.game!.repo}`, "_blank", "noopener") }]
      : [{ label: "Connect GitHub", icon: <Github size={icon} />, onClick: () => router.push(`${studioPath(project.id)}?connect=github`) }]),
    ...(!sandbox ? [{ label: "Rename", icon: <Pencil size={icon} />, separator: true, onClick: () => setDialog("rename") }] : []),
    { label: "Duplicate", icon: <Copy size={icon} />, separator: sandbox, onClick: () => void work("Duplicating…", () => duplicateProject(project.id)) },
    { label: "Save a file to share", icon: <Share2 size={icon} />, onClick: () => void work("Saving…", () => downloadProject(project.id)) },
    ...(!sandbox ? [{ label: "Remove", icon: <Trash2 size={icon} />, danger: true, separator: true, onClick: () => setDialog("remove") }] : []),
  ];

  return (
    <span className="relative flex shrink-0 items-center">
      {busy && <span role="status" className="absolute right-full z-10 mr-1 flex items-center gap-1.5 whitespace-nowrap rounded-md bg-panel-raised px-2 py-1 text-xs text-ink-dim"><Loader2 size={13} className="animate-spin text-[#ffb38a]" /> {busy}</span>}
      {error && <span role="alert" className="absolute right-full z-10 mr-1 w-56 rounded-md border border-amber-500/30 bg-panel-raised px-2 py-1 text-xs text-amber-300">{error}</span>}
      <button
        ref={button}
        type="button"
        disabled={Boolean(busy)}
        aria-label={`More for ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        title="More"
        onClick={() => {
          const box = button.current!.getBoundingClientRect();
          setAt({ x: box.right - 184, y: box.bottom + 4 });
        }}
        className="rounded-md p-1.5 text-ink-dim hover:bg-panel-raised hover:text-ink disabled:opacity-40"
      >
        <MoreHorizontal size={16} />
      </button>
      {at && <ContextMenu x={at.x} y={at.y} items={items} onClose={() => setAt(null)} />}
      {dialog === "rename" && <RenameDialog project={project} onClose={() => setDialog(null)} />}
      {dialog === "remove" && (
        <Dialog label="Remove project" onClose={() => setDialog(null)}>
          <h2 className="text-lg font-bold">Remove {project.name}?</h2>
          <p className="mt-2 text-sm text-ink-dim">
            {project.slots.length ? `Its ${project.slots.length} ${project.slots.length === 1 ? "sprite leaves" : "sprites leave"} Atelier, and this can't be undone.` : "This can't be undone."} Nothing in your game&apos;s folder changes. To keep a copy, choose Save a file to share first.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setDialog(null)} className="px-3 py-2 text-sm text-ink-dim">Cancel</button>
            <button type="button" onClick={() => { setDialog(null); void work("Removing…", () => deleteProject(project.id)).then(onRemoved); }} className="rounded-lg bg-red-500/80 px-4 py-2 text-sm font-semibold text-white">Remove project</button>
          </div>
        </Dialog>
      )}
    </span>
  );
}

function RenameDialog({ project, onClose }: { project: SpriteProject; onClose: () => void }) {
  const [name, setName] = useState(project.name);
  const save = () => {
    if (!name.trim()) return;
    renameProject(project.id, name);
    onClose();
  };
  return (
    <Dialog label="Rename project" onClose={onClose}>
      <h2 className="text-lg font-bold">Rename project</h2>
      <input aria-label="New name" autoFocus value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} className="mt-3 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm" />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-3 py-2 text-sm text-ink-dim">Cancel</button>
        <button type="button" disabled={!name.trim()} onClick={save} className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40">Rename</button>
      </div>
    </Dialog>
  );
}

function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-panel-border bg-panel p-5 text-left text-ink">{children}</div>
    </div>,
    document.body,
  );
}
