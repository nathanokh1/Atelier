"use client";

import { create } from "zustand";
import { AdjustmentOptions, BlendMode, EditorEngine, FilterKind, Renderer, ToolId } from "@/core";
import { useSettings } from "./settings-store";
import { loadHandshake } from "./projects";
import {
  deleteDocBlob,
  loadDocBlob,
  loadGameArt,
  loadSession,
  saveDocBlob,
  saveDocThumb,
  saveGameArt,
  saveGamePreview,
  type GamePreview,
  saveSession,
} from "./persistence";
import { LayerGraph, loadProject } from "@/core";
import type { DocumentMeta, Palette } from "@/core";
import { HandshakeSprite, SharedArt, SlotSpec, compositeFrame, sharedPartImage, starterLayers } from "@/core/game";
import { readPixelImage } from "@/core/tools/pixel-draw-tool";

/** A single open document (tab). Engines are heavy/non-serializable, so they
 * live outside the reactive store; the store only mirrors id + name for the UI. */
interface DocEntry {
  id: string;
  name: string;
  engine: EditorEngine;
  viewport: { x: number; y: number; zoom: number } | null;
}

/** Open documents keyed by id. Kept out of the reactive store on purpose. */
const docEntries = new Map<string, DocEntry>();
let sharedRenderer: Renderer | null = null;
let sharedCanvas: HTMLCanvasElement | null = null;
let activeUnsub: (() => void) | null = null;
const autosaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Called after a game sprite autosaves, so Export on save can run (NOK-197). */
let gameSaveListener: ((projectId: string, slot: string) => void) | null = null;
export function setGameSaveListener(fn: ((projectId: string, slot: string) => void) | null): void {
  gameSaveListener = fn;
}

function gameOf(engine: EditorEngine): NonNullable<DocumentMeta["game"]> | null {
  return engine.graph.getMeta().game ?? null;
}

/** Frames bigger than this in all are read from the art when needed, not kept twice. */
const PREVIEW_PIXELS = 262_144;

/** The first frame, and all of them when they are small. */
export function previewOf(graph: LayerGraph): GamePreview | null {
  const frames = graph.getFrames();
  if (!frames.length) return null;
  const { width, height } = graph.getCanvasSize();
  const read = (id: string) => compositeFrame(graph, id, readPixelImage);
  const first = read(frames[0].id);
  if (width * height * frames.length > PREVIEW_PIXELS) return first;
  return { ...first, frames: frames.map((f, i) => ({ data: (i ? read(f.id) : first).data, durationMs: f.durationMs })) };
}

export async function storeGameArt(engine: EditorEngine, blob?: Blob): Promise<void> {
  const game = gameOf(engine);
  if (!game) return;
  await saveGameArt(game.projectId, game.slot, blob ?? (await engine.serialize()));
  // A small RGBA copy so the Library can show closed sprites and their frames.
  try {
    const preview = previewOf(engine.graph);
    if (preview) await saveGamePreview(game.projectId, game.slot, preview);
  } catch {
    // a preview is a nicety; the art itself is saved
  }
}

export interface GameSlotSource {
  projectId: string;
  slot: string;
  spec: SlotSpec;
  palette: Palette | null;
  coded?: HandshakeSprite;
  allCoded?: HandshakeSprite[];
}

/** A slot's sprite, not shown anywhere yet: its saved art, else the game's coded pixels or a blank one. */
export async function gameSlotEngine({ projectId, slot, spec, palette, coded, allCoded }: GameSlotSource): Promise<EditorEngine> {
  const engine = new EditorEngine({ width: spec.width, height: spec.height }, slot);
  const saved = await loadGameArt(projectId, slot);
  if (saved) {
    try {
      await engine.deserialize(saved);
      return engine;
    } catch {
      // unreadable saved art: start again from the coded pixels
    }
  }
  const starter = starterLayers(spec, coded, allCoded);
  engine.loadGameSprite({ name: slot, width: spec.width, height: spec.height, durations: starter.durations, layers: starter.layers, palette, game: { projectId, slot, spec } });
  return engine;
}

/** Open docs that are slots in a connected game. */
export function openGameDocs(): { docId: string; projectId: string; slot: string; engine: EditorEngine }[] {
  const out: { docId: string; projectId: string; slot: string; engine: EditorEngine }[] = [];
  for (const entry of docEntries.values()) {
    const game = gameOf(entry.engine);
    if (game) out.push({ docId: entry.id, projectId: game.projectId, slot: game.slot, engine: entry.engine });
  }
  return out;
}

/**
 * The current art for a slot: the open tab if there is one, otherwise the art
 * saved when its tab was last open. Null when the slot has never been drawn.
 */
export async function gameArtSnapshot(projectId: string, slot: string): Promise<{ graph: LayerGraph; blob: Blob } | null> {
  const open = openGameDocs().find((d) => d.projectId === projectId && d.slot === slot);
  if (open) return { graph: open.engine.graph, blob: await open.engine.serialize() };
  const blob = await loadGameArt(projectId, slot);
  if (!blob) return null;
  const graph = new LayerGraph();
  await loadProject(blob, graph);
  return { graph, blob };
}

/**
 * Current art for `slot`'s shared parts, in that sprite's own colors. Shared
 * sprites never drawn in Atelier are left out: the game's coded pixels are
 * already on the layer.
 */
export async function sharedArtFor(projectId: string, slot: string, spec: Pick<SlotSpec, "parts">): Promise<SharedArt> {
  const out: SharedArt = new Map();
  const parts = (spec.parts ?? []).filter((p) => p.shared);
  if (!parts.length) return out;
  const coded = (await loadHandshake(projectId))?.sprites ?? [];
  for (const part of parts) {
    const name = part.shared!;
    const open = openGameDocs().find((d) => d.projectId === projectId && d.slot === name);
    const graph = open ? open.engine.graph : (await gameArtSnapshot(projectId, name))?.graph;
    const frame = graph?.getFrames()[0];
    if (graph && frame) out.set(part.name, sharedPartImage(compositeFrame(graph, frame.id, readPixelImage), part, coded.find((s) => s.name === slot), coded));
  }
  return out;
}

function newId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Read-optimized view of a Layer for the Layers Panel (no full bitmaps). */
export interface LayerView {
  id: string;
  name: string;
  opacity: number;
  visible: boolean;
  locked: boolean;
  blendMode: BlendMode;
  thumbnailUrl: string | null;
  type: "raster" | "text" | "group";
  parentId: string | null;
  text: string | null;
  fontSize: number | null;
  fillColor: string | null;
  fontFamily: string | null;
  bold: boolean;
  italic: boolean;
  align: "left" | "center" | "right";
  strokeColor: string | null;
  strokeWidth: number;
  shadowColor: string | null;
  shadowBlur: number;
  hasMask: boolean;
  maskEnabled: boolean;
  clip: boolean;
}

interface EditorState {
  ready: boolean;
  /** Bumped each time a canvas finishes attaching and the active document is shown. */
  attachCount: number;
  /** Open documents (tabs), in tab order. */
  docs: { id: string; name: string; kind: "photo" | "sprite"; projectId?: string; slot?: string }[];
  activeDocId: string | null;
  documentKind: "photo" | "sprite";
  workspace: "photo" | "pixel";
  setWorkspace: (id: "photo" | "pixel") => void;
  setPalette: (palette: import("@/core").Palette, label?: string) => void;
  addFrame: () => void;
  showFrame: (frameId: string) => void;
  spriteReadout: {
    x: number | null;
    y: number | null;
    width: number;
    height: number;
    colorMode: string;
    frame: number;
    frameCount: number;
  } | null;
  toggleSpriteGrid: (which: "pixel" | "cell") => void;
  newTab: (opts?: {
    name?: string;
    width?: number;
    height?: number;
    background?: "transparent" | string;
    kind?: "photo" | "sprite";
  }) => Promise<void>;
  switchTab: (id: string) => void;
  closeTab: (id: string) => Promise<void>;
  /**
   * Open a game slot's sprite: its open tab, else its saved art, else a new
   * document started from the game's coded pixels. Returns the tab id.
   */
  openGameSlot: (opts: GameSlotSource) => Promise<string>;

  layers: LayerView[]; // top-most first (UI order)
  activeLayerId: string | null;
  /** Multi-select for grouping (Ctrl/Cmd+click in Layers panel). */
  selectedLayerIds: string[];
  activeTool: ToolId;
  canUndo: boolean;
  canRedo: boolean;
  /** Chronological command labels for the History panel. */
  historyLabels: string[];
  /** How many of `historyLabels` are currently applied (the timeline cursor). */
  historyApplied: number;
  zoom: number;
  docName: string;
  busy: string | null;
  /** A short message in the top bar: why something did not happen. Goes away by itself. */
  notice: string | null;
  say: (text: string) => void;
  /** Whether the pen tool has a usable path, and whether it's closed. */
  penHasPath: boolean;
  penClosed: boolean;

  attachCanvas: (canvas: HTMLCanvasElement) => Promise<void>;
  detach: () => void;
  refresh: () => void;

  setTool: (id: ToolId) => void;
  setLockAspect: (lock: boolean) => void;
  undo: () => void;
  redo: () => void;
  historyJump: (targetApplied: number) => void;
  copy: () => Promise<void>;
  cut: () => Promise<void>;
  paste: () => Promise<void>;
  pasteFromSystem: () => Promise<void>;
  importFiles: (files: FileList | File[]) => Promise<void>;
  importFromUrl: (url: string) => Promise<void>;
  exportGamePack: () => Promise<void>;
  exportAs: (
    format: "png" | "jpeg" | "webp",
    options?: { quality?: number; scale?: number; background?: string },
  ) => Promise<void>;
  exportLayers: (
    format: "png" | "jpeg" | "webp",
    options?: {
      quality?: number;
      scale?: number;
      visibleOnly?: boolean;
      trimToContent?: boolean;
      background?: string;
    },
  ) => Promise<number>;
  saveProject: () => Promise<void>;
  openProject: (file: File) => Promise<void>;
  newDocument: (opts: {
    name?: string;
    width: number;
    height: number;
    background?: "transparent" | string;
    kind?: "photo" | "sprite";
  }) => Promise<void>;

  selectLayer: (id: string, opts?: { additive?: boolean }) => void;
  deleteLayer: (id: string) => void;
  duplicateLayer: (id: string) => Promise<void>;
  groupSelectedLayers: () => Promise<void>;
  ungroupLayer: (id: string) => void;
  toggleVisibility: (id: string) => void;
  toggleLock: (id: string) => void;
  setOpacity: (id: string, opacity: number) => void;
  setBlendMode: (id: string, blend: BlendMode) => void;
  renameLayer: (id: string, name: string) => void;
  reorderLayer: (id: string, toUiIndex: number) => void;
  fitCanvasToActiveLayer: () => void;
  addEmptyLayer: () => Promise<void>;
  addTextLayer: () => Promise<void>;
  updateTextLayer: (opts: {
    text?: string;
    fontSize?: number;
    fillColor?: string;
    fontFamily?: string;
    bold?: boolean;
    italic?: boolean;
    align?: "left" | "center" | "right";
    strokeColor?: string;
    strokeWidth?: number;
    shadowColor?: string;
    shadowBlur?: number;
  }) => Promise<void>;
  addShapeLayer: (kind: "rect" | "ellipse") => Promise<void>;
  applyAdjustments: (opts: AdjustmentOptions) => Promise<void>;
  previewAdjustments: (opts: AdjustmentOptions | null) => void;
  applyFilter: (kind: FilterKind) => Promise<void>;
  autoEnhance: () => Promise<void>;
  removeBackground: () => Promise<void>;
  selectSubject: () => Promise<void>;
  autoLayers: (opts: {
    mode: "regions" | "grid";
    rows?: number;
    cols?: number;
    hideSource?: boolean;
    threshold?: number;
    group?: boolean;
    separation?: number;
    split?: boolean;
  }) => Promise<number>;
  nudge: (dx: number, dy: number) => void;
  flipSprite: (axis: "horizontal" | "vertical") => void;
  rotateSprite: (turns: 1 | 2) => void;
  setPaintStyle: (patch: {
    color?: string;
    size?: number;
    opacity?: number;
    hardness?: number;
    flow?: number;
    spacing?: number;
    tip?: HTMLCanvasElement | null;
    tipName?: string;
  }) => void;
  setShowGuides: (show: boolean) => void;

  setWandStyle: (patch: { tolerance?: number; feather?: number; contiguous?: boolean }) => void;
  getWandStyle: () => { tolerance: number; feather: number; contiguous: boolean };
  deselect: () => void;
  selectAll: () => void;
  invertSelection: () => void;
  deleteSelectionContents: () => Promise<void>;
  fillSelection: (color: string) => Promise<void>;

  /** Layer id whose mask is the active paint target, or null. */
  maskEditLayerId: string | null;
  addLayerMask: (mode?: "reveal" | "hide" | "selection") => Promise<void>;
  removeLayerMask: () => void;
  applyLayerMask: () => Promise<void>;
  setMaskEnabled: (enabled: boolean) => void;
  setMaskEditTarget: (layerId: string | null) => void;
  setClip: (clip: boolean) => void;

  rasterizePenPath: (opts: {
    stroke: boolean;
    strokeColor: string;
    strokeWidth: number;
    fill: boolean;
    fillColor: string;
  }) => Promise<void>;
  penPathToSelection: () => void;
  closePenPath: () => void;
  clearPenPath: () => void;

  zoomIn: () => void;
  zoomOut: () => void;
  fitToView: () => void;

  engine: EditorEngine | null;
}

/** The last copy was made in Atelier. Once the window loses focus, something newer may be on the computer's clipboard. */
let copiedHere = false;
let lastCopy: Promise<void> = Promise.resolve();
function copying(job: Promise<boolean> | undefined): Promise<void> {
  lastCopy = Promise.resolve(job).then((ok) => { if (ok) copiedHere = true; }, () => undefined);
  return lastCopy;
}
if (typeof window !== "undefined") window.addEventListener("blur", () => { copiedHere = false; });

const SMART_TOOL_FAILED = "That didn't work. The first use downloads a small model, so check your internet connection and try again.";

function makeThumbnail(bitmap: unknown, size = 40): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const img = bitmap as HTMLImageElement;
    const iw = img.naturalWidth || img.width || size;
    const ih = img.naturalHeight || img.height || size;
    const scale = Math.min(size / iw, size / ih);
    const w = iw * scale;
    const h = ih * scale;
    ctx.fillStyle = "#1a1d24";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

function toLayerViews(engine: EditorEngine): LayerView[] {
  return [...engine.graph.getLayersBottomUp()]
    .map((l) => ({
      id: l.id,
      name: l.name,
      opacity: l.opacity,
      visible: l.visible,
      locked: l.locked,
      blendMode: l.blendMode,
      thumbnailUrl: l.type === "group" ? null : makeThumbnail(l.source.bitmap),
      type: l.type,
      parentId: l.parentId ?? null,
      text: l.type === "text" ? (l.text ?? "Text") : null,
      fontSize: l.type === "text" ? (l.fontSize ?? 48) : null,
      fillColor: l.type === "text" ? (l.fillColor ?? "#ffffff") : null,
      fontFamily: l.type === "text" ? (l.fontFamily ?? "Inter, sans-serif") : null,
      bold: l.type === "text" ? !!l.bold : false,
      italic: l.type === "text" ? !!l.italic : false,
      align: l.type === "text" ? (l.align ?? "left") : "left",
      strokeColor: l.type === "text" ? (l.strokeColor ?? "") : null,
      strokeWidth: l.type === "text" ? (l.strokeWidth ?? 0) : 0,
      shadowColor: l.type === "text" ? (l.shadowColor ?? "") : null,
      shadowBlur: l.type === "text" ? (l.shadowBlur ?? 0) : 0,
      hasMask: !!l.mask,
      maskEnabled: l.maskEnabled !== false,
      clip: !!l.clip,
    }))
    .reverse();
}

export const useEditor = create<EditorState>((set, get) => {
  // ---- document manager (engines live in `docEntries`, outside the store) ----
  const rebuildDocsView = () => {
    set({
      docs: [...docEntries.values()].map((d) => {
        const game = gameOf(d.engine);
        return { id: d.id, name: d.name, kind: d.engine.graph.getKind() === "sprite" ? "sprite" : "photo", projectId: game?.projectId, slot: game?.slot };
      }),
    });
  };

  const persistSession = async () => {
    await saveSession({
      docs: [...docEntries.values()].map((d) => {
        const { width, height } = d.engine.graph.getCanvasSize();
        const game = gameOf(d.engine);
        return { id: d.id, name: d.name, kind: d.engine.graph.getKind() === "sprite" ? ("sprite" as const) : ("photo" as const), width, height, projectId: game?.projectId, slot: game?.slot };
      }),
      activeDocId: get().activeDocId,
      savedAt: Date.now(),
    });
  };

  /** Refresh the tab's picture on Home. A photo draws through the renderer, so only while it's on screen. */
  const saveThumb = async (id: string) => {
    const engine = docEntries.get(id)?.engine;
    if (!engine || (engine.graph.getKind() !== "sprite" && get().activeDocId !== id)) return;
    const url = await engine.thumbnail().catch(() => null);
    if (url && docEntries.has(id)) await saveDocThumb(id, url);
  };

  const scheduleAutosave = (id: string) => {
    const existing = autosaveTimers.get(id);
    if (existing) clearTimeout(existing);
    autosaveTimers.set(
      id,
      setTimeout(() => {
        autosaveTimers.delete(id);
        const entry = docEntries.get(id);
        if (!entry) return;
        void (async () => {
          try {
            const blob = await entry.engine.serialize();
            await saveDocBlob(id, blob);
            await persistSession();
            await saveThumb(id);
            const game = gameOf(entry.engine);
            if (game) {
              await storeGameArt(entry.engine, blob);
              gameSaveListener?.(game.projectId, game.slot);
            }
          } catch {
            // best-effort autosave; ignore storage failures
          }
        })();
      }, 1500),
    );
  };

  const createDoc = (engine: EditorEngine): string => {
    const id = newId();
    docEntries.set(id, { id, name: engine.graph.getMeta().name, engine, viewport: null });
    return id;
  };

  /** A Parts sprite always shows the current art of the sprites it shares. */
  const syncSharedParts = async (id: string) => {
    const engine = docEntries.get(id)?.engine;
    const game = engine && gameOf(engine);
    if (!engine || !game?.spec.parts?.some((p) => p.shared)) return;
    const art = await sharedArtFor(game.projectId, game.slot, game.spec).catch(() => null);
    if (!art || docEntries.get(id)?.engine !== engine) return;
    const parts = game.spec.parts.flatMap((p) => {
      const image = p.shared ? art.get(p.name) : undefined;
      return image ? [{ layer: p.name, image }] : [];
    });
    if (engine.updateSharedParts(parts)) scheduleAutosave(id);
  };

  const activateDoc = (id: string) => {
    const entry = docEntries.get(id);
    const renderer = sharedRenderer;
    if (!entry || !renderer) return;

    const prevId = get().activeDocId;
    if (prevId && prevId !== id) {
      const prev = docEntries.get(prevId);
      if (prev) prev.viewport = renderer.getViewport();
    }

    activeUnsub?.();
    activeUnsub = null;

    entry.engine.attachRenderer(renderer);
    renderer.setSelection(null);
    renderer.setSelectionMask(null);
    if (entry.viewport) renderer.setViewport(entry.viewport);
    else entry.engine.fitToView();
    entry.engine.setShowGuides(useSettings.getState().showGuides);
    entry.engine.setLockAspect(useSettings.getState().lockAspectRatio);

    const u1 = entry.engine.graph.subscribe(() => {
      get().refresh();
      const nm = entry.engine.graph.getMeta().name;
      if (entry.name !== nm) {
        entry.name = nm;
        rebuildDocsView();
      }
      scheduleAutosave(id);
    });
    const u2 = entry.engine.history.subscribe(() => get().refresh());
    activeUnsub = () => {
      u1();
      u2();
    };

    set({ engine: entry.engine, activeDocId: id });
    rebuildDocsView();
    get().refresh();
    get().setWorkspace(entry.engine.graph.getKind() === "sprite" ? "pixel" : "photo");
    void syncSharedParts(id);
  };

  return {
  ready: false,
  attachCount: 0,
  docs: [],
  activeDocId: null,
  layers: [],
  activeLayerId: null,
  selectedLayerIds: [],
  activeTool: "move",
  canUndo: false,
  canRedo: false,
  historyLabels: [],
  historyApplied: 0,
  zoom: 1,
  docName: "Untitled",
  documentKind: "photo",
  workspace: "photo",
  spriteReadout: null,
  busy: null,
  notice: null,
  say: (text) => {
    set({ notice: text });
    setTimeout(() => { if (get().notice === text) set({ notice: null }); }, 6000);
  },
  engine: null,

  attachCanvas: async (canvas) => {
    // If the canvas element changed (HMR / remount), rebuild the renderer.
    if (sharedRenderer && sharedCanvas !== canvas) {
      try {
        sharedRenderer.destroy();
      } catch {
        // ignore
      }
      sharedRenderer = null;
    }
    if (!sharedRenderer) {
      const renderer = new Renderer();
      await renderer.init(canvas, canvas.clientWidth || 800, canvas.clientHeight || 600);
      sharedRenderer = renderer;
      sharedCanvas = canvas;
    }

    // Restore a previous session from IndexedDB, or start a fresh document.
    if (docEntries.size === 0) {
      const session = await loadSession();
      if (session && session.docs.length) {
        for (const d of session.docs) {
          const engine = new EditorEngine({ width: 1280, height: 720 }, d.name);
          const blob = await loadDocBlob(d.id);
          if (blob) {
            try {
              await engine.deserialize(blob);
            } catch {
              // corrupt entry — keep the empty engine
            }
          }
          docEntries.set(d.id, {
            id: d.id,
            name: engine.graph.getMeta().name,
            engine,
            viewport: null,
          });
        }
        const activeId =
          session.activeDocId && docEntries.has(session.activeDocId)
            ? session.activeDocId
            : [...docEntries.keys()][0];
        set({ ready: true });
        activateDoc(activeId);
        set({ attachCount: get().attachCount + 1 });
        return;
      }
      const engine = new EditorEngine({ width: 1280, height: 720 }, "Untitled");
      const id = createDoc(engine);
      set({ ready: true });
      activateDoc(id);
      set({ attachCount: get().attachCount + 1 });
      void persistSession();
      return;
    }

    set({ ready: true });
    if (get().activeDocId) activateDoc(get().activeDocId!);
    set({ attachCount: get().attachCount + 1 });
  },

  newTab: async (opts) => {
    const engine = new EditorEngine(
      { width: opts?.width ?? 1280, height: opts?.height ?? 720 },
      opts?.name ?? "Untitled",
    );
    if (opts) await engine.newDocument({
      name: opts.name ?? "Untitled",
      width: opts.width ?? 1280,
      height: opts.height ?? 720,
      background: opts.background ?? "transparent",
      kind: opts.kind ?? "photo",
    });
    if (opts?.kind === "sprite") {
      engine.setTool("pencil");
      set({ workspace: "pixel", activeTool: "pencil" });
    }
    const id = createDoc(engine);
    rebuildDocsView();
    activateDoc(id);
    scheduleAutosave(id);
    void persistSession();
  },

  openGameSlot: async ({ projectId, slot, spec, palette, coded, allCoded }) => {
    const open = openGameDocs().find((d) => d.projectId === projectId && d.slot === slot);
    if (open) {
      activateDoc(open.docId);
      return open.docId;
    }
    const engine = await gameSlotEngine({ projectId, slot, spec, palette, coded, allCoded });
    const id = createDoc(engine);
    rebuildDocsView();
    activateDoc(id);
    scheduleAutosave(id);
    void persistSession();
    return id;
  },

  switchTab: (id) => {
    if (id === get().activeDocId) return;
    if (docEntries.has(id)) activateDoc(id);
  },

  closeTab: async (id) => {
    const entry = docEntries.get(id);
    if (!entry) return;
    const wasActive = get().activeDocId === id;
    const ids = [...docEntries.keys()];
    const idx = ids.indexOf(id);

    if (wasActive) {
      activeUnsub?.();
      activeUnsub = null;
    }
    const timer = autosaveTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      autosaveTimers.delete(id);
    }
    // A game slot's art outlives its tab: keep the latest copy before the doc blob goes.
    await storeGameArt(entry.engine).catch(() => undefined);
    docEntries.delete(id);
    // Note: don't call engine.destroy() — the renderer is shared across tabs.
    // Dropping the engine reference is enough; the renderer is re-pointed to the
    // next active document below (or reused by the remaining ones).
    await deleteDocBlob(id);

    if (docEntries.size === 0) {
      // Never leave zero tabs — open a fresh Untitled.
      const engine = new EditorEngine({ width: 1280, height: 720 }, "Untitled");
      const newIdv = createDoc(engine);
      rebuildDocsView();
      activateDoc(newIdv);
    } else if (wasActive) {
      const nextId = ids[Math.min(idx, ids.length - 1)] === id ? ids[idx + 1] : ids[Math.max(0, idx - 1)];
      const target = docEntries.has(nextId) ? nextId : [...docEntries.keys()][0];
      rebuildDocsView();
      activateDoc(target);
    } else {
      rebuildDocsView();
    }
    void persistSession();
  },

  detach: () => {
    activeUnsub?.();
    activeUnsub = null;
    set({ ready: false });
  },

  refresh: () => {
    const engine = get().engine;
    if (!engine) return;
    const renderer = engine.getRenderer();
    const pen = engine.penInfo();
    const timeline = engine.historyTimeline();
    set({
      layers: toLayerViews(engine),
      activeLayerId: engine.graph.getActiveLayerId(),
      canUndo: engine.history.canUndo(),
      canRedo: engine.history.canRedo(),
      historyLabels: timeline.labels,
      historyApplied: timeline.applied,
      docName: engine.graph.getMeta().name,
      documentKind: engine.graph.getKind(),
      spriteReadout: engine.spriteReadout(),
      zoom: renderer ? renderer.getViewport().zoom : 1,
      activeTool: engine.getTools().getActiveId(),
      penHasPath: pen.hasPath,
      penClosed: pen.closed,
    });
  },

  setWorkspace: (id) => {
    const pixelOnly = new Set(["line", "rect", "ellipse", "bucket", "eyedropper", "ellipse-select"]);
    const tool = get().activeTool;
    let next = tool;
    if (id === "pixel" && (tool === "brush" || tool === "pen" || tool === "clone" || tool === "heal" || tool === "crop" || tool === "transform")) {
      next = "pencil";
    }
    if (id === "photo" && pixelOnly.has(tool)) next = "move";
    get().engine?.setTool(next);
    set({ workspace: id, activeTool: next });
  },

  setPalette: (palette, label) => {
    get().engine?.setPalette(palette, label);
    get().refresh();
  },

  addFrame: () => {
    get().engine?.addFrame();
    get().refresh();
  },

  showFrame: (frameId) => {
    get().engine?.showFrame(frameId);
    get().refresh();
  },

  setTool: (id) => {
    const engine = get().engine;
    if (!engine) return;
    engine.setLockAspect(useSettings.getState().lockAspectRatio);
    engine.setTool(id);
    set({ activeTool: id });
  },

  setLockAspect: (lock) => {
    useSettings.getState().setLockAspectRatio(lock);
    get().engine?.setLockAspect(lock);
  },

  undo: () => get().engine?.undo(),
  redo: () => get().engine?.redo(),
  historyJump: (targetApplied) => get().engine?.historyJumpTo(targetApplied),

  copy: async () => {
    await copying(get().engine?.copy());
  },
  cut: async () => {
    await copying(get().engine?.cut());
  },
  paste: async () => {
    const engine = get().engine;
    if (!engine) return;
    await lastCopy; // a quick Paste right after Copy
    if (copiedHere && engine.paste()) return;
    if (!(await engine.pasteFromSystemClipboard()) && !engine.paste()) get().say("Nothing to paste yet. Copy a layer or an image first.");
  },
  pasteFromSystem: async () => {
    await get().engine?.pasteFromSystemClipboard();
  },

  importFiles: async (files) => {
    const engine = get().engine;
    if (!engine) return;
    set({ busy: "Importing…" });
    try {
      const fit = useSettings.getState().fitCanvasToFirstImport;
      for (const file of Array.from(files)) {
        await engine.importFile(file, { fitCanvasToImage: fit });
      }
    } catch {
      get().say("That file isn't a picture Atelier can open. Use PNG, JPG or WebP.");
    } finally {
      set({ busy: null });
    }
  },

  importFromUrl: async (url) => {
    const engine = get().engine;
    if (!engine) return;
    set({ busy: "Loading from ori-ops…" });
    try {
      const fit = useSettings.getState().fitCanvasToFirstImport;
      await engine.importFromUrl(url, { fitCanvasToImage: fit });
    } finally {
      set({ busy: null });
    }
  },

  exportGamePack: async () => {
    const engine = get().engine;
    if (!engine) return;
    set({ busy: "Packing…" });
    try {
      await engine.exportGamePack();
    } finally {
      set({ busy: null });
    }
  },

  exportAs: async (format, options) => {
    const engine = get().engine;
    if (!engine) return;
    set({ busy: "Exporting…" });
    try {
      await engine.exportAs(format, options);
    } finally {
      set({ busy: null });
    }
  },

  exportLayers: async (format, options) => {
    const engine = get().engine;
    if (!engine) return 0;
    set({ busy: "Exporting layers…" });
    try {
      return await engine.exportLayersBatch(format, options);
    } finally {
      set({ busy: null });
    }
  },

  saveProject: async () => {
    const engine = get().engine;
    if (!engine) return;
    set({ busy: "Saving…" });
    try {
      await engine.saveProjectFile();
    } finally {
      set({ busy: null });
    }
  },

  openProject: async (file) => {
    set({ busy: "Opening…" });
    try {
      // Open the project in its own tab so existing work stays put.
      await get().newTab();
      const engine = get().engine;
      const tab = get().activeDocId;
      try {
        if (engine) await engine.loadProjectFile(file);
      } catch {
        if (tab) await get().closeTab(tab);
        get().say("That isn't an Atelier project file.");
      }
      get().refresh();
    } finally {
      set({ busy: null });
    }
  },

  newDocument: async (opts) => {
    await get().newTab(opts);
  },

  selectLayer: (id, opts) => {
    const engine = get().engine;
    if (!engine) return;
    if (opts?.additive) {
      const selected = new Set(get().selectedLayerIds);
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      if (selected.size === 0) selected.add(id);
      engine.setActiveLayer(id);
      set({ selectedLayerIds: [...selected], activeLayerId: id });
      return;
    }
    engine.setActiveLayer(id);
    set({ selectedLayerIds: [id], activeLayerId: id });
  },
  deleteLayer: (id) => get().engine?.deleteLayer(id),
  duplicateLayer: async (id) => {
    await get().engine?.duplicateLayer(id);
  },
  groupSelectedLayers: async () => {
    const ids = get().selectedLayerIds;
    const fallback = get().activeLayerId;
    const target = ids.length ? ids : fallback ? [fallback] : [];
    await get().engine?.groupLayers(target);
    get().refresh();
  },
  ungroupLayer: (id) => {
    get().engine?.ungroupLayer(id);
  },
  toggleVisibility: (id) => {
    const engine = get().engine;
    const layer = engine?.graph.getLayer(id);
    if (engine && layer) engine.setLayerVisibility(id, !layer.visible);
  },
  toggleLock: (id) => {
    const engine = get().engine;
    const layer = engine?.graph.getLayer(id);
    if (engine && layer) engine.setLayerLocked(id, !layer.locked);
  },
  setOpacity: (id, opacity) => get().engine?.setLayerOpacity(id, opacity),
  setBlendMode: (id, blend) => get().engine?.setLayerBlendMode(id, blend),
  renameLayer: (id, name) => get().engine?.renameLayer(id, name),
  reorderLayer: (id, toUiIndex) => {
    const engine = get().engine;
    if (!engine) return;
    const count = engine.graph.getLayersBottomUp().length;
    const graphIndex = count - 1 - toUiIndex;
    engine.reorderLayer(id, graphIndex);
  },

  fitCanvasToActiveLayer: () => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (engine && id) engine.fitCanvasToLayer(id);
  },

  addEmptyLayer: async () => {
    await get().engine?.addEmptyLayer();
  },
  addTextLayer: async () => {
    await get().engine?.addTextLayer();
  },
  updateTextLayer: async (opts) => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (engine && id) await engine.updateTextLayer(id, opts);
  },
  addShapeLayer: async (kind) => {
    await get().engine?.addShapeLayer(kind);
  },
  applyAdjustments: async (opts) => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (engine && id) {
      engine.previewAdjustments(id, null);
      await engine.applyLayerAdjustments(id, opts);
    }
  },
  previewAdjustments: (opts) => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (engine && id) engine.previewAdjustments(id, opts);
  },
  applyFilter: async (kind) => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (engine && id) await engine.applyLayerFilter(id, kind);
  },
  autoEnhance: async () => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (engine && id) await engine.autoEnhanceLayer(id);
  },
  removeBackground: async () => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (!engine || !id) return;
    set({ busy: "Removing background…" });
    try {
      await engine.removeLayerBackground(id);
    } catch (e) {
      console.warn("Background removal failed", e);
      get().say(SMART_TOOL_FAILED);
    } finally {
      set({ busy: null });
      get().refresh();
    }
  },
  selectSubject: async () => {
    const engine = get().engine;
    const id = engine?.graph.getActiveLayerId();
    if (!engine || !id) return;
    set({ busy: "Selecting subject…" });
    try {
      if (!(await engine.selectSubject(id))) get().say("No subject found in this layer.");
    } catch (e) {
      console.warn("Select subject failed", e);
      get().say(SMART_TOOL_FAILED);
    } finally {
      set({ busy: null });
      get().refresh();
    }
  },
  autoLayers: async (opts) => {
    const engine = get().engine;
    if (!engine) return 0;
    set({ busy: "Slicing…" });
    try {
      const n = await engine.autoLayersFromActive(opts);
      get().refresh();
      return n;
    } finally {
      set({ busy: null });
    }
  },
  nudge: (dx, dy) => get().engine?.nudgeActiveLayer(dx, dy),
  flipSprite: (axis) => {
    get().engine?.flipActiveSprite(axis);
    get().refresh();
  },
  rotateSprite: (turns) => {
    get().engine?.rotateActiveSprite(turns);
    get().refresh();
  },
  toggleSpriteGrid: (which) => {
    get().engine?.toggleSpriteGrid(which);
    get().refresh();
  },
  setPaintStyle: (patch) => get().engine?.setPaintStyle(patch),
  setShowGuides: (show) => get().engine?.setShowGuides(show),

  setWandStyle: (patch) => get().engine?.setWandStyle(patch),
  getWandStyle: () =>
    get().engine?.getWandStyle() ?? { tolerance: 32, feather: 0, contiguous: true },
  deselect: () => {
    get().engine?.deselect();
    get().refresh();
  },
  selectAll: () => {
    get().engine?.selectAll();
    get().refresh();
  },
  invertSelection: () => {
    get().engine?.invertSelection();
    get().refresh();
  },
  deleteSelectionContents: async () => {
    if (!(await get().engine?.deleteSelectionContents())) get().say("Select something first, with Select, Lasso or the Magic wand.");
    get().refresh();
  },
  fillSelection: async (color) => {
    if (!(await get().engine?.fillSelection(color))) get().say("Select something first, with Select, Lasso or the Magic wand.");
    get().refresh();
  },

  maskEditLayerId: null,
  addLayerMask: async (mode = "reveal") => {
    if (!(await get().engine?.addLayerMask(mode)) && mode === "selection") get().say("Select something first, with Select, Lasso or the Magic wand.");
    get().refresh();
  },
  removeLayerMask: () => {
    const engine = get().engine;
    if (!engine) return;
    if (get().maskEditLayerId === engine.graph.getActiveLayerId()) {
      set({ maskEditLayerId: null });
    }
    engine.removeLayerMask();
    get().refresh();
  },
  applyLayerMask: async () => {
    const engine = get().engine;
    if (!engine) return;
    set({ maskEditLayerId: null });
    await engine.applyLayerMask();
    get().refresh();
  },
  setMaskEnabled: (enabled) => {
    get().engine?.setMaskEnabled(enabled);
    get().refresh();
  },
  setMaskEditTarget: (layerId) => {
    get().engine?.setMaskEditTarget(layerId);
    set({ maskEditLayerId: layerId });
  },
  setClip: (clip) => {
    get().engine?.setClip(clip);
    get().refresh();
  },

  penHasPath: false,
  penClosed: false,
  rasterizePenPath: async (opts) => {
    await get().engine?.rasterizePenPath(opts);
    get().refresh();
  },
  penPathToSelection: () => {
    get().engine?.penPathToSelection();
    get().refresh();
  },
  closePenPath: () => {
    get().engine?.closePenPath();
    get().refresh();
  },
  clearPenPath: () => {
    get().engine?.clearPenPath();
    get().refresh();
  },

  zoomIn: () => {
    const engine = get().engine;
    const r = engine?.getRenderer();
    if (!engine || !r) return;
    const v = r.getViewport();
    engine.zoomAt(v.x, v.y, 1.2);
    get().refresh();
  },
  zoomOut: () => {
    const engine = get().engine;
    const r = engine?.getRenderer();
    if (!engine || !r) return;
    const v = r.getViewport();
    engine.zoomAt(v.x, v.y, 1 / 1.2);
    get().refresh();
  },
  fitToView: () => {
    get().engine?.fitToView();
    get().refresh();
  },
  };
});
