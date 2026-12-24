"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mergeSlots } from "@/core/game";
import { readSource } from "@/core/game/plan-source";
import { getProject, saveHandshake, saveProject, setGameLink, type SpriteProject } from "@/state/projects";

export function ConnectionStatus({ project, onOpen }: { project: SpriteProject; onOpen: () => void }) {
  if (project.game?.connected) return <span>Sprite list found</span>;
  return (
    <StatusHint
      label="Not connected"
      title="No sprite list from your game yet"
      body="A connected game writes a list of its sprites, with their pixels, for Atelier to read. Connect your game on Overview and Atelier finds it, or load the file here (atelier-handshake.json)."
      action="Load the sprite list"
      onAction={onOpen}
    />
  );
}

export function FolderStatus({ project, onOpen }: { project: SpriteProject; onOpen: () => void }) {
  if (project.game?.folderLabel) return <span className="truncate">{project.game.folderLabel}</span>;
  return (
    <StatusHint
      label="Not linked"
      title="No game folder saved"
      body="This project has no folder path. The sprite sheet has no folder column, so it stayed empty. The path is a reminder of where the game lives on this computer. Settings does not fill it in."
      action="Set the folder"
      onAction={onOpen}
    />
  );
}

export function ProjectLinkDialog({
  project,
  onClose,
  onSaved,
}: {
  project: SpriteProject;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [folder, setFolder] = useState(project.game?.folderLabel ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const saveFolder = () => {
    setGameLink(project.id, { folderLabel: folder.trim() || "Art/Atelier" });
    onSaved();
    setError("");
    setNote(folder.trim() ? "Folder saved on this project." : "Folder cleared.");
  };

  const applyHandshakeFile = async (file: File) => {
    const read = readSource(await file.text());
    if (read.kind === "error") {
      setError(read.message);
      setNote("");
      return;
    }
    if (read.kind !== "handshake") {
      setError("That file is notes. The sprite list from your game is called atelier-handshake.json.");
      setNote("");
      return;
    }
    const current = getProject(project.id);
    if (!current) return;
    const before = current.slots.length;
    await saveHandshake(project.id, read.full);
    saveProject({
      ...current,
      palette: read.handshake.palette,
      slots: mergeSlots(current.slots, read.full),
      game: { ...(current.game ?? { format: "swift", folderLabel: "Art/Atelier", paletteChoice: "game", exportOnSave: false, lastExport: null }), connected: true },
    });
    onSaved();
    setError("");
    const added = (getProject(project.id)?.slots.length ?? before) - before;
    setNote(`Sprite list found: ${read.full.sprites.length} sprites from ${read.full.game.name}. ${added} new ones were added to this project; the rest were already here.`);
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div role="dialog" aria-label={`Link ${project.name}`} className="w-full max-w-lg rounded-2xl border border-panel-border bg-panel p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold">Link {project.name}</h2>
          <button type="button" className="ml-auto text-sm text-ink-dim" onClick={onClose}>Close</button>
        </div>
        <p className="mt-2 text-sm text-ink-dim">Anthropic and the agent server stay in Settings. This screen saves the game folder and your game&apos;s sprite list on this project.</p>
        <label className="mt-4 block text-xs text-ink-faint">Game folder
          <input aria-label="Game folder" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="C:\path\to\the\game" className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
        </label>
        <div className="mt-2 flex justify-end">
          <button type="button" className="rounded-lg bg-[#ffb38a] px-3 py-1.5 text-sm font-semibold text-black" onClick={saveFolder}>Save folder</button>
        </div>
        <label className="mt-4 block text-xs text-ink-faint">Sprite list from your game
          <input aria-label="Sprite list from your game" type="file" accept=".json,application/json" className="mt-1 block w-full text-xs" onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) await applyHandshakeFile(file);
          }} />
        </label>
        <p className="mt-2 text-xs text-ink-faint">Drop atelier-handshake.json when the game can write one. The sprite list you already imported stays.</p>
        {note && <p className="mt-3 text-sm text-ink">{note}</p>}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      </div>
    </div>
  );
}

function StatusHint({
  label,
  title,
  body,
  action,
  onAction,
}: {
  label: string;
  title: string;
  body: string;
  action: string;
  onAction: () => void;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [box, setBox] = useState({ x: 8, y: 8 });

  useEffect(() => setMounted(true), []);
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const place = () => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 288;
    setBox({
      x: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      y: rect.bottom + 6,
    });
  };

  const show = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    place();
    setOpen(true);
  };

  const hide = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 160);
  };

  return (
    <span ref={wrapRef} className="inline-flex max-w-full" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      <button
        type="button"
        className="truncate underline decoration-dotted underline-offset-2 hover:text-ink"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else show();
        }}
      >
        {label}
      </button>
      {mounted && open && createPortal(
        <div
          role="tooltip"
          style={{ left: box.x, top: box.y, width: 288 }}
          className="fixed z-[80] rounded-lg border border-panel-border bg-panel p-3 text-left shadow-lg"
          onMouseEnter={show}
          onMouseLeave={hide}
        >
          <div className="text-xs font-semibold text-ink">{title}</div>
          <p className="mt-1 text-xs leading-snug text-ink-dim">{body}</p>
          <button
            type="button"
            className="mt-2 text-xs text-accent underline"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
              onAction();
            }}
          >
            {action}
          </button>
        </div>,
        document.body,
      )}
    </span>
  );
}
