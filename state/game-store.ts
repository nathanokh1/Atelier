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
  readHandshake,
  slotSpec,
  spriteFingerprint,
  statusForFingerprint,
  statusesAfterExport,
} from "@/core/game";
import { newGameLink, type GameLink, type SpriteProject } from "@/core/project/model";
import { gameArtSnapshot, openGameDocs, sharedArtFor, setGameSaveListener, useEditor } from "./editor-store";
import { loadGameValue, saveGameValue } from "./persistence";
import {
  createGameProject,
  ensureProjectsMigrated,
  getActiveProjectId,
  getProject,
  loadHandshake,
  onProjectsChange,
  saveHandshake,
  saveProject,
  setActiveProjectId,
} from "./projects";
import { canLinkFolders, downloadBatch, ensureWritable, hasWritePermission, pickGameFolder, readFolderFile, writeBatch } from "./game-folder";

/** The project the game panel works on: a project from the one store, with its game link. */
export type GameProject = SpriteProject & { game: GameLink };

export interface ExportProblem {
  slot: string;
  errors: string[];
}

interface GameState {
  loaded: boolean;
  project: GameProject | null;
  /** The game's handshake for the active project (stored next to it). */
  handshake: Handshake | null;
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
  /** Link a game to a project: an existing one (projectId) or a new one. */
  createProject: (opts: { name: string; format: OutputFormat; folderLabel: string; paletteChoice: "game" | "atelier"; projectId?: string }) => Promise<void>;
  /** Switch the game panel to another project that has a game linked. */
  selectProject: (projectId: string) => Promise<void>;
  updateProject: (patch: { name?: string } & Partial<Pick<GameLink, "format" | "folderLabel" | "paletteChoice" | "exportOnSave">>) => Promise<void>;
  disconnect: () => Promise<void>;
  linkFolder: () => Promise<void>;
  checkHandshake: () => Promise<void>;
  loadHandshakeText: (text: string) => Promise<void>;
  openSlot: (name: string) => Promise<void>;
  setSlotStatus: (name: string, status: SlotStatus) => Promise<void>;
  updateSlotSpec: (name: string, spec: SlotSpec) => Promise<void>;
  refreshChanged: () => Promise<void>;
  /** skip: Ready or Changed sprites to leave out of this export (the Export page's unticked boxes). */
  exportToGame: (opts?: { quiet?: boolean; skip?: string[] }) => Promise<boolean>;
  pollHeartbeat: () => Promise<void>;
}

const FOLDER_KEY = "folder:";
/** A heartbeat newer than this means a Simulator is watching. */
export const WATCH_WINDOW_MS = 6000;

export function gamePalette(project: { id: string } | null, handshake: Handshake | null): Palette | null {
  const p = handshake?.palette;
  if (!project || !p) return null;
  return { id: `game-${project.id}`, name: p.name, colors: [...p.colors], ramps: p.ramps.map((r) => ({ name: r.name, indexes: [...r.indexes] })) };
}

function asGameProject(project: SpriteProject | undefined | null): GameProject | null {
  return project?.game ? (project as GameProject) : null;
}

export function isWatching(heartbeatAt: number | null): boolean {
  return heartbeatAt !== null && Date.now() - heartbeatAt < WATCH_WINDOW_MS;
}

let exportOnSaveTimer: ReturnType<typeof setTimeout> | null = null;
let loading: Promise<void> | null = null;

export const useGame = create<GameState>((set, get) => {
  const persist = async (project: GameProject) => {
    set({ project });
    saveProject(project);
  };

  const patchSlots = async (fn: (slots: GameSlot[]) => GameSlot[]) => {
    const project = get().project;
    if (!project) return;
    await persist({ ...project, slots: fn(project.slots) });
  };

  async function loadOnce(): Promise<void> {
      await ensureProjectsMigrated();
      const id = getActiveProjectId();
      const project = id ? asGameProject(getProject(id)) : null;
      const handshake = project ? await loadHandshake(project.id) : null;
      const folder = project ? (await loadGameValue<FileSystemDirectoryHandle>(FOLDER_KEY + project.id)) ?? null : null;
      set({ loaded: true, project, handshake, folder, folderWritable: folder ? await hasWritePermission(folder).catch(() => false) : false });
      // Other screens (Library, wizard, agents) write to the same store: keep the panel in step.
      onProjectsChange(() => {
        const current = get().project;
        if (!current) return;
        const fresh = asGameProject(getProject(current.id));
        if (fresh !== null && JSON.stringify(fresh) !== JSON.stringify(current)) set({ project: fresh });
        if (fresh === null) set({ project: null, handshake: null, folder: null, folderWritable: false });
      });
      setGameSaveListener((projectId) => {
        const { project: p, heartbeatAt } = get();
        if (!p || p.id !== projectId) return;
        void get().refreshChanged();
        if (!p.game.exportOnSave || !isWatching(heartbeatAt)) return;
        if (exportOnSaveTimer) clearTimeout(exportOnSaveTimer);
        exportOnSaveTimer = setTimeout(() => void get().exportToGame({ quiet: true }), 300);
      });
      if (folder && get().folderWritable) void get().checkHandshake();
  }

  return {
    loaded: false,
    project: null,
    handshake: null,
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

    load: () => {
      if (get().loaded) return Promise.resolve();
      loading ??= loadOnce();
      return loading;
    },

    openPanel: (tab) => set({ panelOpen: true, panelTab: tab ?? (get().project ? "sprites" : "connect") }),
    closePanel: () => set({ panelOpen: false }),

    createProject: async ({ name, format, folderLabel, paletteChoice, projectId }) => {
      const link = newGameLink({ format, folderLabel: folderLabel.trim() || "Art/Atelier", paletteChoice });
      const existing = projectId ? getProject(projectId) : undefined;
      const project = existing
        ? ({ ...existing, name: name.trim() || existing.name, game: link } as GameProject)
        : (createGameProject({ name: name.trim() || "Game", palette: [], slots: [], game: link }) as GameProject);
      setActiveProjectId(project.id);
      set({ handshake: null, folder: null, folderWritable: false, heartbeatAt: null, connectionError: null });
      await persist(project);
    },

    selectProject: async (projectId) => {
      const project = asGameProject(getProject(projectId));
      if (!project) return;
      setActiveProjectId(project.id);
      const handshake = await loadHandshake(project.id);
      const folder = (await loadGameValue<FileSystemDirectoryHandle>(FOLDER_KEY + project.id)) ?? null;
      set({ project, handshake, folder, folderWritable: folder ? await hasWritePermission(folder).catch(() => false) : false, heartbeatAt: null, connectionError: null });
    },

    updateProject: async ({ name, ...link }) => {
      const project = get().project;
      if (!project) return;
      await persist({ ...project, name: name ?? project.name, game: { ...project.game, ...link } });
    },

    disconnect: async () => {
      const project = get().project;
      set({ project: null, handshake: null, folder: null, folderWritable: false, heartbeatAt: null, connectionError: null });
      setActiveProjectId(null);
      if (project) saveProject({ ...project, game: null });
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
        const handshake = readHandshake(text);
        const slots = mergeSlots(project.slots, handshake);
        const palette = handshake.palette.colors.map((c) => (c.startsWith("#") ? c : `#${c}`));
        set({ connectionError: null, handshake });
        await saveHandshake(project.id, handshake);
        await persist({ ...project, slots, palette, name: project.name || handshake.game.name, game: { ...project.game, connected: true } });
      } catch (err) {
        set({ connectionError: err instanceof HandshakeError ? err.message : `Could not read the handshake: ${(err as Error).message}` });
      }
    },

    openSlot: async (name) => {
      const { project, handshake } = get();
      const slot = project?.slots.find((s) => s.name === name);
      if (!project || !slot) return;
      const spec = slotSpec(slot);
      if (spec.type === "code") return;
      const all = handshake?.sprites ?? [];
      const docId = await useEditor.getState().openGameSlot({
        projectId: project.id,
        slot: name,
        spec,
        palette: gamePalette(project, handshake),
        coded: all.find((s) => s.name === name),
        allCoded: all,
      });
      await patchSlots((slots) =>
        slots.map((s) =>
          s.name === name
            ? {
                ...s,
                docId,
                status: s.status === "in-game-code" || s.status === "planned" ? "in-progress" : s.status,
                plan: s.plan === "keep" ? "replace-pixels" : s.plan,
              }
            : s,
        ),
      );
      set({ panelOpen: false });
    },

    setSlotStatus: async (name, status) => {
      await patchSlots((slots) => slots.map((s) => (s.name === name ? { ...s, status } : s)));
    },

    updateSlotSpec: async (name, spec) => {
      await patchSlots((slots) => slots.map((s) => (s.name === name ? { ...s, spec } : s)));
    },

    /** Recompute "Changed since export" for open sprites, and for the ones that share a part with an open sprite. */
    refreshChanged: async () => {
      const { project, handshake } = get();
      if (!project || !handshake) return;
      const palette = paletteToRgba32(handshake.palette);
      const updates = new Map<string, SlotStatus>();
      const open = new Map(openGameDocs().filter((d) => d.projectId === project.id).map((d) => [d.slot, d.engine.graph]));
      for (const slot of project.slots) {
        if (!slot.exportedFingerprint) continue;
        const sharesOpen = slot.spec?.parts?.some((p) => p.shared && open.has(p.shared));
        const graph = open.get(slot.name) ?? (sharesOpen ? (await gameArtSnapshot(project.id, slot.name))?.graph : undefined);
        if (!graph) continue;
        const spec = graph.getMeta().game?.spec ?? slotSpec(slot);
        const built = buildArtSprite(graph, spec, handshake.palette, readPixelImage, await sharedArtFor(project.id, slot.name, spec));
        const next = statusForFingerprint(slot, built.sprite ? spriteFingerprint(built.sprite, palette) : null);
        if (next !== slot.status) updates.set(slot.name, next);
      }
      if (updates.size) await patchSlots((slots) => slots.map((s) => (updates.has(s.name) ? { ...s, status: updates.get(s.name)! } : s)));
    },

    exportToGame: async (opts) => {
      const { project, handshake } = get();
      if (!project || !handshake || get().exporting) return false;
      if (project.game.format !== "swift") {
        set({ exportMessage: "Only Swift export is available so far." });
        return false;
      }
      set({ exporting: true, exportProblems: [], exportWarnings: [], exportMessage: null });
      try {
        const entries: ExportEntry[] = [];
        const problems: ExportProblem[] = [];
        const warnings: string[] = [];
        for (const slot of project.slots) {
          if (slot.archived || !exportableStatus(slot.status) || slotSpec(slot).type === "code") continue;
          if (opts?.skip?.includes(slot.name)) continue;
          const snap = await gameArtSnapshot(project.id, slot.name);
          if (!snap) {
            problems.push({ slot: slot.name, errors: ["No art drawn yet"] });
            continue;
          }
          const spec = snap.graph.getMeta().game?.spec ?? slotSpec(slot);
          const built = buildArtSprite(snap.graph, spec, handshake.palette, readPixelImage, await sharedArtFor(project.id, slot.name, spec));
          warnings.push(...built.warnings.map((w) => `${slot.name}: ${w}`));
          if (!built.sprite) {
            problems.push({ slot: slot.name, errors: built.errors });
            continue;
          }
          entries.push({ slot, sprite: built.sprite, source: new Uint8Array(await snap.blob.arrayBuffer()) });
        }
        set({ exportWarnings: warnings });
        if (problems.length) {
          set({ exportProblems: problems, exportMessage: "Nothing was written. Fix these sprites or set them back to In progress." });
          return false;
        }
        if (!entries.length) {
          set({ exportMessage: opts?.skip?.length ? "No sprites are ticked." : "No sprites are Ready. Mark a sprite Ready to send it to the game." });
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
          game: { ...latest.game, lastExport: { at: new Date().toISOString(), files: written } },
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
