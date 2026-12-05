"use client";

import { create } from "zustand";
import { readPixelImage } from "@/core/tools/pixel-draw-tool";
import type { Palette } from "@/core";
import {
  ART_JSON_FILE,
  ExportEntry,
  GameSlot,
  HANDSHAKE_FILE,
  HEARTBEAT_FILE,
  Handshake,
  HandshakeError,
  OutputFormat,
  SlotSpec,
  SlotStatus,
  buildArtSprite,
  buildExportBatch,
  exportableStatus,
  mergeSlots,
  paletteToRgba32,
  parseHandshake,
  spriteFingerprint,
  statusForFingerprint,
  statusesAfterExport,
} from "@/core/game";
import { gameArtSnapshot, openGameDocs, setGameSaveListener, useEditor } from "./editor-store";
import { loadGameValue, saveGameValue } from "./persistence";
import { canLinkFolders, downloadBatch, ensureWritable, hasWritePermission, pickGameFolder, readFolderFile, writeBatch } from "./game-folder";

export interface GameProject {
  id: string;
  name: string;
  format: OutputFormat;
  /** Where the folder sits in the game repo, as the developer sees it (for ATELIER.md). */
  folderLabel: string;
  /** "game": draw with the game's palette. "atelier": Atelier's palette goes into the handshake. */
  paletteChoice: "game" | "atelier";
  exportOnSave: boolean;
  slots: GameSlot[];
  handshake: Handshake | null;
  lastExport: { at: string; files: string[] } | null;
}

export interface ExportProblem {
  slot: string;
  errors: string[];
}

interface GameState {
  loaded: boolean;
  project: GameProject | null;
  /** Linked game folder. Null on browsers without folder access, or before linking. */
  folder: FileSystemDirectoryHandle | null;
  folderWritable: boolean;
  /** Last time a DEBUG build touched the heartbeat file (ms), or null. */
  heartbeatAt: number | null;
  connectionError: string | null;
  exporting: boolean;
  exportProblems: ExportProblem[];
  exportWarnings: string[];
  exportMessage: string | null;
  panelOpen: boolean;
  panelTab: "sprites" | "connect" | "export";

  load: () => Promise<void>;
  openPanel: (tab?: GameState["panelTab"]) => void;
  closePanel: () => void;
  createProject: (opts: { name: string; format: OutputFormat; folderLabel: string; paletteChoice: "game" | "atelier" }) => Promise<void>;
  updateProject: (patch: Partial<Pick<GameProject, "name" | "format" | "folderLabel" | "paletteChoice" | "exportOnSave">>) => Promise<void>;
  disconnect: () => Promise<void>;
  linkFolder: () => Promise<void>;
  checkHandshake: () => Promise<void>;
  loadHandshakeText: (text: string) => Promise<void>;
  openSlot: (name: string) => Promise<void>;
  setSlotStatus: (name: string, status: SlotStatus) => Promise<void>;
  updateSlotSpec: (name: string, spec: SlotSpec) => Promise<void>;
  refreshChanged: () => Promise<void>;
  exportToGame: (opts?: { quiet?: boolean }) => Promise<boolean>;
  pollHeartbeat: () => Promise<void>;
}

const PROJECT_KEY = "active-project";
const FOLDER_KEY = "folder:";
/** A heartbeat newer than this means a Simulator is watching. */
export const WATCH_WINDOW_MS = 6000;

function newId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `game_${Date.now()}`;
}

export function gamePalette(project: GameProject | null): Palette | null {
  const p = project?.handshake?.palette;
  if (!p) return null;
  return { id: `game-${project!.id}`, name: p.name, colors: [...p.colors], ramps: p.ramps.map((r) => ({ name: r.name, indexes: [...r.indexes] })) };
}

export function isWatching(heartbeatAt: number | null): boolean {
  return heartbeatAt !== null && Date.now() - heartbeatAt < WATCH_WINDOW_MS;
}

let exportOnSaveTimer: ReturnType<typeof setTimeout> | null = null;

export const useGame = create<GameState>((set, get) => {
  const persist = async (project: GameProject | null) => {
    set({ project });
    await saveGameValue(PROJECT_KEY, project);
  };

  const patchSlots = async (fn: (slots: GameSlot[]) => GameSlot[]) => {
    const project = get().project;
    if (!project) return;
    await persist({ ...project, slots: fn(project.slots) });
  };

  return {
    loaded: false,
    project: null,
    folder: null,
    folderWritable: false,
    heartbeatAt: null,
    connectionError: null,
    exporting: false,
    exportProblems: [],
    exportWarnings: [],
    exportMessage: null,
    panelOpen: false,
    panelTab: "sprites",

    load: async () => {
      if (get().loaded) return;
      const project = (await loadGameValue<GameProject>(PROJECT_KEY)) ?? null;
      const folder = project ? (await loadGameValue<FileSystemDirectoryHandle>(FOLDER_KEY + project.id)) ?? null : null;
      set({ loaded: true, project, folder, folderWritable: folder ? await hasWritePermission(folder).catch(() => false) : false });
      setGameSaveListener((projectId) => {
        const { project: p, heartbeatAt } = get();
        if (!p || p.id !== projectId) return;
        void get().refreshChanged();
        if (!p.exportOnSave || !isWatching(heartbeatAt)) return;
        if (exportOnSaveTimer) clearTimeout(exportOnSaveTimer);
        exportOnSaveTimer = setTimeout(() => void get().exportToGame({ quiet: true }), 300);
      });
      if (folder && get().folderWritable) void get().checkHandshake();
    },

    openPanel: (tab) => set({ panelOpen: true, panelTab: tab ?? (get().project ? "sprites" : "connect") }),
    closePanel: () => set({ panelOpen: false }),

    createProject: async ({ name, format, folderLabel, paletteChoice }) => {
      const project: GameProject = {
        id: newId(),
        name: name.trim() || "Game",
        format,
        folderLabel: folderLabel.trim() || "Art/Atelier",
        paletteChoice,
        exportOnSave: false,
        slots: [],
        handshake: null,
        lastExport: null,
      };
      set({ folder: null, folderWritable: false, heartbeatAt: null, connectionError: null });
      await persist(project);
    },

    updateProject: async (patch) => {
      const project = get().project;
      if (project) await persist({ ...project, ...patch });
    },

    disconnect: async () => {
      set({ folder: null, folderWritable: false, heartbeatAt: null, connectionError: null });
      await persist(null);
    },

    linkFolder: async () => {
      const project = get().project;
      if (!project) return;
      try {
        const folder = await pickGameFolder();
        await saveGameValue(FOLDER_KEY + project.id, folder);
        set({ folder, folderWritable: true, connectionError: null });
        await get().checkHandshake();
      } catch (err) {
        if ((err as Error).name !== "AbortError") set({ connectionError: (err as Error).message });
      }
    },

    checkHandshake: async () => {
      const { folder, project } = get();
      if (!folder || !project) return;
      if (!get().folderWritable) {
        const ok = await ensureWritable(folder).catch(() => false);
        set({ folderWritable: ok });
        if (!ok) {
          set({ connectionError: "Atelier needs permission to use the game folder again." });
          return;
        }
      }
      const file = await readFolderFile(folder, HANDSHAKE_FILE);
      if (!file) {
        set({ connectionError: `No ${HANDSHAKE_FILE} in this folder yet. Finish the developer step, then check again.` });
        return;
      }
      await get().loadHandshakeText(file.text);
    },

    loadHandshakeText: async (text) => {
      const project = get().project;
      if (!project) return;
      try {
        const handshake = parseHandshake(text);
        const slots = mergeSlots(project.slots, handshake);
        set({ connectionError: null });
        await persist({ ...project, handshake, slots, name: project.name || handshake.game.name });
      } catch (err) {
        set({ connectionError: err instanceof HandshakeError ? err.message : `Could not read the handshake: ${(err as Error).message}` });
      }
    },

    openSlot: async (name) => {
      const project = get().project;
      const slot = project?.slots.find((s) => s.name === name);
      if (!project || !slot || slot.spec.type === "code") return;
      const all = project.handshake?.sprites ?? [];
      const docId = await useEditor.getState().openGameSlot({
        projectId: project.id,
        slot: name,
        spec: slot.spec,
        palette: gamePalette(project),
        coded: all.find((s) => s.name === name),
        allCoded: all,
      });
      await patchSlots((slots) =>
        slots.map((s) => (s.name === name ? { ...s, docId, status: s.status === "inGameCode" ? "draft" : s.status } : s)),
      );
      set({ panelOpen: false });
    },

    setSlotStatus: async (name, status) => {
      await patchSlots((slots) => slots.map((s) => (s.name === name ? { ...s, status } : s)));
    },

    updateSlotSpec: async (name, spec) => {
      await patchSlots((slots) => slots.map((s) => (s.name === name ? { ...s, spec } : s)));
    },

    /** Recompute "Changed since export" for slots whose tab is open. */
    refreshChanged: async () => {
      const project = get().project;
      if (!project?.handshake) return;
      const palette = paletteToRgba32(project.handshake.palette);
      const updates = new Map<string, SlotStatus>();
      for (const doc of openGameDocs()) {
        if (doc.projectId !== project.id) continue;
        const slot = project.slots.find((s) => s.name === doc.slot);
        if (!slot || !slot.exportedFingerprint) continue;
        const spec = doc.engine.graph.getMeta().game?.spec ?? slot.spec;
        const built = buildArtSprite(doc.engine.graph, spec, project.handshake.palette, readPixelImage);
        const next = statusForFingerprint(slot, built.sprite ? spriteFingerprint(built.sprite, palette) : null);
        if (next !== slot.status) updates.set(slot.name, next);
      }
      if (updates.size) await patchSlots((slots) => slots.map((s) => (updates.has(s.name) ? { ...s, status: updates.get(s.name)! } : s)));
    },

    exportToGame: async (opts) => {
      const project = get().project;
      if (!project?.handshake || get().exporting) return false;
      if (project.format !== "swift") {
        set({ exportMessage: "Only Swift export is available so far." });
        return false;
      }
      set({ exporting: true, exportProblems: [], exportWarnings: [], exportMessage: null });
      try {
        const handshake = project.handshake;
        const entries: ExportEntry[] = [];
        const problems: ExportProblem[] = [];
        const warnings: string[] = [];
        for (const slot of project.slots) {
          if (!exportableStatus(slot.status) || slot.spec.type === "code") continue;
          const snap = await gameArtSnapshot(project.id, slot.name);
          if (!snap) {
            problems.push({ slot: slot.name, errors: ["No art drawn yet"] });
            continue;
          }
          const spec = snap.graph.getMeta().game?.spec ?? slot.spec;
          const built = buildArtSprite(snap.graph, spec, handshake.palette, readPixelImage);
          warnings.push(...built.warnings.map((w) => `${slot.name}: ${w}`));
          if (!built.sprite) {
            problems.push({ slot: slot.name, errors: built.errors });
            continue;
          }
          entries.push({ slot, sprite: built.sprite, source: new Uint8Array(await snap.blob.arrayBuffer()) });
        }
        set({ exportWarnings: warnings });
        if (problems.length) {
          set({ exportProblems: problems, exportMessage: "Nothing was written. Fix these sprites or set them back to Draft." });
          return false;
        }
        if (!entries.length) {
          set({ exportMessage: "No sprites are Ready. Mark a sprite Ready to send it to the game." });
          return false;
        }
        const batch = buildExportBatch({ game: handshake.game.name, palette: paletteToRgba32(handshake.palette), entries });
        const folder = get().folder;
        let written: string[];
        if (folder && canLinkFolders()) {
          if (!(await ensureWritable(folder))) throw new Error("Atelier needs permission to write to the game folder.");
          written = await writeBatch(folder, batch.files);
        } else {
          await downloadBatch(handshake.game.name, batch.files);
          written = [...batch.files.keys()];
        }
        const latest = get().project!;
        await persist({
          ...latest,
          slots: statusesAfterExport(latest.slots, batch.fingerprints),
          lastExport: { at: new Date().toISOString(), files: written },
        });
        set({ exportMessage: opts?.quiet ? null : `Sent ${entries.length} sprite${entries.length === 1 ? "" : "s"} to ${handshake.game.name}.` });
        return true;
      } catch (err) {
        set({ exportMessage: (err as Error).message });
        return false;
      } finally {
        set({ exporting: false });
      }
    },

    pollHeartbeat: async () => {
      const folder = get().folder;
      if (!folder || !get().folderWritable) return;
      const beat = await readFolderFile(folder, "atelier-heartbeat.json");
      let at: number | null = null;
      if (beat) {
        try {
          const parsed = JSON.parse(beat.text) as { at?: string };
          at = parsed.at ? Date.parse(parsed.at) : beat.lastModified;
        } catch {
          at = beat.lastModified;
        }
      }
      if (at !== get().heartbeatAt) set({ heartbeatAt: at });
    },
  };
});

export const GAME_FILES = { handshake: HANDSHAKE_FILE, artJson: ART_JSON_FILE, heartbeat: HEARTBEAT_FILE };
