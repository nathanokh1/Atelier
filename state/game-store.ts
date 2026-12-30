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
  SlotSpec,
  SlotStatus,
  buildArtSprite,
  buildExportBatch,
  developerInstructions,
  setupPrompt,
  exportableStatus,
  levelProblems,
  mergeSlots,
  paletteToRgba32,
  readHandshake,
  slotSpec,
  spriteFingerprint,
  statusForFingerprint,
  statusesAfterExport,
} from "@/core/game";
import { desktop, type SetupResult } from "@/core/desktop";
import { newGameLink, type GameLink, type SpriteProject } from "@/core/project/model";
import { gameArtSnapshot, openGameDocs, sharedArtFor, setGameSaveListener, useEditor } from "./editor-store";
import { saveGameValue } from "./persistence";
import { loadFolder, rememberFolder, saveFolder } from "./app-folder";
import { readGuideFile } from "./guides";
import {
  ensureProjectsMigrated,
  getActiveProjectId,
  getProject,
  loadHandshake,
  onProjectsChange,
  saveHandshake,
  saveProject,
  setActiveProjectId,
} from "./projects";
import { canLinkFolders, downloadBatch, ensureWritable, hasWritePermission, pickGameFolder, readFolderFile, writeBatch, writeFile } from "./game-folder";
import { NOTES_KEY, readGameNotes, scanGame, type GameKind } from "./game-finder";

/** The project the game panel works on: a project from the one store, with its game link. */
export type GameProject = SpriteProject & { game: GameLink };

export interface ExportProblem {
  slot: string;
  errors: string[];
}

export const CONNECT_STEPS = ["Finding your game's art", "Reading its sprites and colors", "Checking Atelier can save there", "Filling your Library"] as const;

/** A connection in progress. Null when nothing is happening. */
export interface Connecting {
  projectId: string;
  phase: "running" | "setup" | "failed";
  /** Index into CONNECT_STEPS. */
  step: number;
  /** What each finished step found. */
  notes: string[];
  error?: string;
  root?: FileSystemDirectoryHandle;
  kind?: GameKind;
  repo?: string | null;
}

/** Claude Code at work on a game (desktop app only). */
export interface SetupRun {
  startedAt: number;
  /** What it has done, newest last. */
  lines: string[];
}

interface GameState {
  loaded: boolean;
  setupRun: SetupRun | null;
  /** How the last setup ended, until it is dismissed. */
  setupReport: (SetupResult & { projectId: string }) | null;
  connecting: Connecting | null;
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

  load: () => Promise<void>;
  /** Switch the game panel to another project that has a game linked. */
  selectProject: (projectId: string) => Promise<void>;
  updateProject: (patch: { name?: string } & Partial<Pick<GameLink, "exportOnSave">>) => Promise<void>;
  disconnect: () => Promise<void>;
  /** Pick (or drop) a game's folder and do the rest. Must start from a click or a drop. */
  connectGame: (projectId: string, dropped?: Promise<FileSystemDirectoryHandle | null>) => Promise<void>;
  /** The same, for a folder already in hand. */
  connectFolder: (projectId: string, root: FileSystemDirectoryHandle) => Promise<void>;
  /** Connect from a handshake file alone, with no folder. */
  connectFile: (projectId: string, text: string) => Promise<void>;
  /** While a game is being set up by an AI: look for its handshake again. */
  recheckSetup: () => Promise<void>;
  /** Put ATELIER.md in the game, and return what to paste into an AI. */
  prepareSetup: (withInstructions: boolean) => Promise<string>;
  /** Let Claude Code do the setup. The desktop app asks the user first. */
  runSetup: () => Promise<void>;
  cancelConnect: () => void;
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

  /** A project's folder. The desktop app is told about folders linked before it kept track. */
  async function openFolder(projectId: string): Promise<FileSystemDirectoryHandle | null> {
    const folder = await loadFolder(projectId);
    const app = desktop();
    if (folder && app && !(await app.games.known(projectId).catch(() => null)) && (await hasWritePermission(folder).catch(() => false))) await rememberFolder(projectId, folder, "");
    return folder;
  }

  async function loadOnce(): Promise<void> {
      await ensureProjectsMigrated();
      const id = getActiveProjectId();
      const project = id ? asGameProject(getProject(id)) : null;
      const handshake = project ? await loadHandshake(project.id) : null;
      const folder = project && !project.game.madeWith ? await openFolder(project.id) : null;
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

  /** Every step does real work; the pause only keeps a fast one readable. */
  const pace = () => new Promise((r) => setTimeout(r, 350));

  async function connectFrom(projectId: string, root: FileSystemDirectoryHandle): Promise<void> {
    const show = (patch: Partial<Connecting>) => set({ connecting: { projectId, phase: "running", step: 0, notes: [], ...get().connecting, root, ...patch } });
    const fail = (error: string) => show({ phase: "failed", error });
    set({ connecting: null });
    show({});
    try {
      await Promise.all([get().load(), pace()]);
      const scan = await scanGame(root);
      const target = getProject(projectId);
      if (!target) return set({ connecting: null });
      // Chosen on GitHub, so it's the right game even when Atelier can't put art in it.
      const chosen = target.game?.github && target.game.repo?.toLowerCase() === scan.repo?.toLowerCase();
      if (!scan.art.length && scan.kind !== "swift" && chosen) return await linkOnly(projectId, root, scan.kind);
      if (!scan.art.length) return show({ phase: "setup", kind: scan.kind, repo: scan.repo });
      if (scan.art.length > 1) return fail(`"${root.name}" holds more than one game (${scan.art.slice(0, 3).map((a) => a.path || root.name).join(", ")}). Choose one game's own folder.`);
      const [art] = scan.art;
      show({ step: 1, notes: [`Found in ${art.path || root.name}`] });

      const file = await readFolderFile(art.dir, HANDSHAKE_FILE);
      await pace();
      if (!file) return fail(`${HANDSHAKE_FILE} could not be opened.`);
      const handshake = readHandshake(file.text);
      show({ step: 2, notes: [...get().connecting!.notes, `${handshake.sprites.length} sprites, ${handshake.palette.colors.length} colors`] });

      const [writable] = await Promise.all([ensureWritable(art.dir).catch(() => false), pace()]);
      show({ step: 3, notes: [...get().connecting!.notes, writable ? "It can" : "Not yet. You can allow it later"] });

      // Nothing about the project changes until everything above has worked.
      await saveFolder(projectId, art.dir);
      await rememberFolder(projectId, root, art.path);
      await saveGameValue(NOTES_KEY + projectId, await readGameNotes(root).catch(() => null));
      await adopt(projectId, { folderLabel: art.path || target.game?.folderLabel, repo: scan.repo ?? undefined }, art.dir, writable);
      await get().loadHandshakeText(file.text);
      await readGuideFile(projectId, art.dir).catch(() => 0);
      await pace();
      set({ connecting: null });
    } catch (err) {
      fail(err instanceof HandshakeError ? err.message : `Atelier couldn't read that folder: ${(err as Error).message}`);
    }
  }

  /** A game that can't have a sprite list yet (Unity, Godot…): keep its folder, its notes and its GitHub. */
  async function linkOnly(projectId: string, root: FileSystemDirectoryHandle, kind: GameKind): Promise<void> {
    await saveFolder(projectId, root);
    await saveGameValue(NOTES_KEY + projectId, await readGameNotes(root).catch(() => null));
    await saveHandshake(projectId, null);
    const project = getProject(projectId)!;
    setActiveProjectId(projectId);
    set({ handshake: null, folder: null, folderWritable: false, heartbeatAt: null, connectionError: null, connecting: null });
    await persist({ ...project, game: { ...(project.game ?? newGameLink()), connected: false, madeWith: kind } });
  }

  /** Make this the project the game screens work on, with a game link. */
  async function adopt(projectId: string, link: { folderLabel?: string; repo?: string }, folder: FileSystemDirectoryHandle | null, writable: boolean): Promise<void> {
    const project = getProject(projectId)!;
    // Another folder may not be the repo that was connected.
    const same = project.game?.github && link.repo?.toLowerCase() === project.game.repo?.toLowerCase();
    const game = { ...(project.game ?? newGameLink()), repo: link.repo, github: same || undefined, madeWith: undefined };
    if (link.folderLabel) game.folderLabel = link.folderLabel;
    setActiveProjectId(projectId);
    set({ handshake: null, folder, folderWritable: writable, heartbeatAt: null, connectionError: null });
    await persist({ ...project, game });
  }

  return {
    loaded: false,
    connecting: null,
    setupRun: null,
    setupReport: null,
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

    load: () => {
      if (get().loaded) return Promise.resolve();
      loading ??= loadOnce();
      return loading;
    },

    selectProject: async (projectId) => {
      const project = asGameProject(getProject(projectId));
      if (!project) return;
      setActiveProjectId(project.id);
      const handshake = await loadHandshake(project.id);
      const folder = project.game.madeWith ? null : await openFolder(project.id);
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

    connectGame: async (projectId, dropped) => {
      let root: FileSystemDirectoryHandle | null;
      try {
        root = await (dropped ?? pickGameFolder());
      } catch (err) {
        // Closing the folder window isn't an error. A refused drop is.
        const closed = (err as Error).name === "AbortError";
        if (!closed || dropped) set({ connecting: { projectId, phase: "failed", step: 0, notes: [], error: closed ? "Atelier isn't allowed to use that folder. Choose your game's own folder." : (err as Error).message } });
        return;
      }
      if (!root) return set({ connecting: { projectId, phase: "failed", step: 0, notes: [], error: "That wasn't a folder. Drop your game's whole folder here." } });
      await connectFrom(projectId, root);
    },

    connectFolder: connectFrom,

    connectFile: async (projectId, text) => {
      try {
        readHandshake(text);
      } catch (err) {
        set({ connecting: { projectId, phase: "failed", step: 1, notes: [], error: (err as Error).message } });
        return;
      }
      await get().load();
      await saveFolder(projectId, null);
      await adopt(projectId, {}, null, false);
      await get().loadHandshakeText(text);
      set({ connecting: null });
    },

    recheckSetup: async () => {
      const now = get().connecting;
      // Claude is still checking its work after the file appears, so let it finish.
      if (now?.phase !== "setup" || !now.root || get().setupRun) return;
      const [art] = (await scanGame(now.root)).art;
      const file = art && (await readFolderFile(art.dir, HANDSHAKE_FILE));
      if (!file) return;
      try {
        readHandshake(file.text);
      } catch {
        return; // still being written
      }
      if (get().connecting === now) await connectFrom(now.projectId, now.root);
    },

    prepareSetup: async (withInstructions) => {
      const { root, projectId } = get().connecting!;
      const project = getProject(projectId);
      const game = project?.name ?? root!.name;
      const folder = project?.game?.folderLabel ?? "Art/Atelier";
      const md = developerInstructions({ game, folder });
      const path = `${folder}/ATELIER.md`;
      if (!(await readFolderFile(root!, path))) {
        if (!(await ensureWritable(root!))) throw new Error("Atelier needs permission to add its instructions to that folder.");
        await writeFile(root!, path, md);
      }
      return setupPrompt(game, folder) + (withInstructions ? `\n\nIf you can't open that file, here it is:\n\n${md}` : "");
    },

    runSetup: async () => {
      const now = get().connecting;
      const app = desktop();
      if (!now?.root || !app || get().setupRun) return;
      const project = getProject(now.projectId);
      set({ setupRun: { startedAt: Date.now(), lines: [] }, setupReport: null });
      const off = app.setup.onProgress((line) => {
        const run = get().setupRun;
        if (run && run.lines.at(-1) !== line) set({ setupRun: { ...run, lines: [...run.lines, line] } });
      });
      try {
        await hasWritePermission(now.root); // lets the app note which folder this is
        const result = await app.setup.start(now.root.name, project?.name ?? now.root.name, project?.game?.folderLabel ?? "Art/Atelier");
        set({ setupRun: null, setupReport: result.cancelled ? null : { ...result, projectId: now.projectId } });
        if (result.ok) await connectFrom(now.projectId, now.root);
      } finally {
        off();
        set({ setupRun: null });
      }
    },

    cancelConnect: () => set({ connecting: null, setupReport: null }),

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
        set({ connectionError: `No ${HANDSHAKE_FILE} in this folder yet. Run the game's setup step again, then check again.` });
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
        await persist({ ...project, slots, palette, name: project.name || handshake.game.name, game: { ...project.game, connected: true, madeWith: undefined } });
      } catch (err) {
        set({ connectionError: err instanceof HandshakeError ? err.message : `Atelier couldn't read the sprite list: ${(err as Error).message}` });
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
        const muddled = (project.upgrades ?? []).flatMap((line) => levelProblems(line).filter((p) => p.error).map((p) => ({ slot: line.name, errors: [p.text] })));
        if (muddled.length) {
          set({ exportProblems: muddled, exportMessage: "Nothing was written. Fix these levels on the Upgrades page." });
          return false;
        }
        const entries: ExportEntry[] = [];
        const problems: ExportProblem[] = [];
        const warnings: string[] = [];
        for (const slot of project.slots) {
          if (slot.archived || !exportableStatus(slot.status) || slotSpec(slot).type === "code") continue;
          if (opts?.skip?.includes(slot.name)) continue;
          if (slot.pendingGrid || slot.pendingFrames?.length) await (await import("./studio")).settlePending(project.id, slot.name);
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
        const batch = buildExportBatch({ game: handshake.game.name, palette: paletteToRgba32(handshake.palette), entries, upgrades: project.upgrades });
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
