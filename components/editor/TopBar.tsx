"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Download,
  FilePlus,
  FileUp,
  FolderOpen,
  History as HistoryIcon,
  Image as ImageIcon,
  Redo2,
  Save,
  Settings,
  Undo2,
} from "lucide-react";
import { useEditor } from "@/state/editor-store";
import { shortcut } from "@/core/shortcut";
import { desktop } from "@/core/desktop";
import { IconButton } from "@/components/ui/IconButton";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/components/ui/cn";
import { NewDocumentDialog } from "./NewDocumentDialog";
import { ExportDialog } from "./ExportDialog";
import { HistoryPanel } from "./HistoryPanel";
import { useGame } from "@/state/game-store";
import { UpdateButton } from "@/components/update/UpdateButton";
import { StudioSwitch } from "@/components/studio/StudioSwitch";

/**
 * The editor's action bar. "photo": the photo editor's full bar (decision 26: no
 * Pixel toggle, no game panel; a Studio link instead). "sprite": the compact bar
 * inside the Sprite Studio, which supplies its own logo, breadcrumb and switch.
 */
export function TopBar({ onOpenSettings, variant = "photo" }: { onOpenSettings: () => void; variant?: "photo" | "sprite" }) {
  const photo = variant === "photo";
  const importFiles = useEditor((s) => s.importFiles);
  const openProject = useEditor((s) => s.openProject);
  const saveProject = useEditor((s) => s.saveProject);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const docName = useEditor((s) => s.docName);
  const zoom = useEditor((s) => s.zoom);
  const busy = useEditor((s) => s.busy);

  const importRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [newDocOpen, setNewDocOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const gameMessage = useGame((s) => s.exportMessage);
  const notice = useEditor((s) => s.notice);
  const router = useRouter();
  const openFile = async (file: File) => {
    await openProject(file);
    // A photo opened from the Sprite editor belongs in the photo editor. (The other way round is EditorShell's.)
    if (!photo && useEditor.getState().documentKind === "photo") router.push("/editor");
  };
  useEffect(() => {
    const open = () => setExportOpen(true);
    const openNew = () => setNewDocOpen(true);
    const pickImage = () => importRef.current?.click();
    const pickProject = () => openRef.current?.click();
    window.addEventListener("atelier:open-export", open);
    window.addEventListener("atelier:new-document", openNew);
    window.addEventListener("atelier:import-image", pickImage);
    window.addEventListener("atelier:open-project", pickProject);
    return () => {
      window.removeEventListener("atelier:open-export", open);
      window.removeEventListener("atelier:new-document", openNew);
      window.removeEventListener("atelier:import-image", pickImage);
      window.removeEventListener("atelier:open-project", pickProject);
    };
  }, []);

  return (
    <header className={cn("flex items-center gap-2 border-b border-panel-border bg-panel px-3", photo ? "h-14" : "h-11")}>
      {photo && <div className="flex items-center gap-2 pr-2">
        <Link
          href="/home"
          title="Home"
          aria-label="Home"
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-fuchsia-500 text-white shadow-glow transition-opacity hover:opacity-80"
        >
          <ImageIcon size={18} />
        </Link>
        <div className="leading-tight">
          <p className="text-sm font-semibold text-ink">Atelier</p>
          <p className="-mt-0.5 text-[11px] text-ink-faint">{docName}</p>
        </div>
      </div>}

      {photo && <div className="mx-1 h-7 w-px bg-panel-border" />}

      <input
        ref={importRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={openRef}
        type="file"
        accept=".cpe,.atelier,application/zip"
        hidden
        onChange={(e) => {
          if (e.target.files?.[0]) void openFile(e.target.files[0]);
          e.target.value = "";
        }}
      />

      {photo && (
        <>
      <IconButton
        icon={<FilePlus size={18} />}
        label="New document"
        description="Start a fresh document with a custom size and background."
        shortcut={shortcut(desktop() ? "mod+N" : "alt+N")}
        tooltipSide="bottom"
        onClick={() => setNewDocOpen(true)}
      />
      <IconButton
        icon={<FileUp size={18} />}
        label="Import image"
        description="Bring a PNG, JPG or WebP in as a new layer. You can also drag & drop onto the canvas."
        shortcut="I"
        tooltipSide="bottom"
        onClick={() => importRef.current?.click()}
      />
        </>
      )}
      <IconButton
        icon={<FolderOpen size={18} />}
        label="Open project"
        description="Open a saved .atelier or .cpe project file, restoring all its layers and edits."
        tooltipSide="bottom"
        onClick={() => openRef.current?.click()}
      />
      <IconButton
        icon={<Save size={18} />}
        label="Save project"
        description="Save your work as a .atelier file you can reopen later with all layers intact."
        shortcut={shortcut("mod+S")}
        tooltipSide="bottom"
        onClick={() => void saveProject()}
      />

      <IconButton
        icon={<Download size={18} />}
        label="Export"
        description="Export a flattened image or each layer separately, with background and size options."
        shortcut={shortcut("mod+E")}
        tooltipSide="bottom"
        active={exportOpen}
        onClick={() => setExportOpen(true)}
      />

      <div className="mx-1 h-7 w-px bg-panel-border" />

      <IconButton
        icon={<Undo2 size={18} />}
        label="Undo"
        description="Step backward through your edit history."
        shortcut={shortcut("mod+Z")}
        tooltipSide="bottom"
        disabled={!canUndo}
        onClick={undo}
      />
      <IconButton
        icon={<Redo2 size={18} />}
        label="Redo"
        description="Step forward again after undoing."
        shortcut={shortcut("mod+Y")}
        tooltipSide="bottom"
        disabled={!canRedo}
        onClick={redo}
      />
      <div className="relative">
        <IconButton
          icon={<HistoryIcon size={18} />}
          label="History"
          description="Jump to any point in your edit history."
          tooltipSide="bottom"
          active={historyOpen}
          onClick={() => setHistoryOpen((v) => !v)}
        />
        {historyOpen && <HistoryPanel onClose={() => setHistoryOpen(false)} />}
      </div>

      <div className="ml-auto flex items-center gap-3">
        {gameMessage && !busy && (
          <button onClick={() => useGame.setState({ exportMessage: null })} className="animate-fade-in rounded-full border border-panel-border bg-panel-raised px-3 py-1 text-xs text-ink-dim" title="Dismiss">
            {gameMessage}
          </button>
        )}
        {photo && <UpdateButton />}
        {notice && !busy && <span role="status" className="animate-fade-in rounded-full border border-amber-500/30 bg-panel-raised px-3 py-1 text-xs text-amber-200">{notice}</span>}
        {photo && <StudioSwitch current="photo" />}
        {busy && (
          <span className="animate-fade-in rounded-full border border-panel-border bg-panel-raised px-3 py-1 text-xs text-ink-dim">
            {busy}
          </span>
        )}
        <Tooltip label="Zoom level" description="Current canvas magnification." side="bottom">
          <span className="min-w-[3.5rem] rounded-md border border-panel-border bg-panel-sunken px-2 py-1 text-center text-xs tabular-nums text-ink-dim">
            {Math.round(zoom * 100)}%
          </span>
        </Tooltip>
        <IconButton
          icon={<Settings size={18} />}
          label="Settings"
          description="Toggle info tooltips, adjust hover delay, and more."
          tooltipSide="bottom"
          onClick={onOpenSettings}
          className={cn("bg-transparent")}
        />
      </div>

      <NewDocumentDialog open={newDocOpen} onClose={() => setNewDocOpen(false)} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
    </header>
  );
}
