// One project model (NOK-390, decision 25). A project is a plan (slots), a
// library (planned, coded and Atelier sprites, all as slots) and an optional
// linked game. The game's handshake is stored next to the project, not in it,
// because it carries every coded frame.
//
// Framework-agnostic: no React, DOM or storage here. The browser store is
// state/projects.ts.

import { slotSpec, type GameSlot, type SlotPlan, type SlotSequence, type SlotSpec, type SlotStatus } from "../game/types";
import type { OutputFormat } from "../game/developer-step";
import { normalizeRun, type GuidedRun } from "../game/guided";
import { normalizeLines, type UpgradeLine, type UpgradeRules } from "../game/upgrades";

export type SpriteSlot = GameSlot;

/** How a project talks to its game. Null on a project with no game linked. */
export interface GameLink {
  format: OutputFormat;
  /** Where the files go in the game repo, as the developer sees it (for ATELIER.md). */
  folderLabel: string;
  /** "game": draw with the game's palette. "atelier": Atelier's palette goes into the handshake. */
  paletteChoice: "game" | "atelier";
  exportOnSave: boolean;
  /** True once a handshake has been read for this project. */
  connected: boolean;
  /** What the game is made with, when it's linked without a sprite list: Atelier knows its folder but can't put art in it. */
  madeWith?: string;
  /** "owner/name" on GitHub, when the linked folder is a repo. */
  repo?: string;
  /** The user connected this project to GitHub, so Atelier may check it for changes. */
  github?: boolean;
  lastExport: { at: string; files: string[] } | null;
}

export interface SpriteProject {
  id: string;
  name: string;
  blurb: string;
  brief: string;
  /** Hex colors. For a connected game this is the handshake palette. */
  palette: string[];
  game: GameLink | null;
  slots: SpriteSlot[];
  /** Upgrade lines: which sprite is which look, and the levels that show it. */
  upgrades?: UpgradeLine[];
  /** Rules the upgrade checks read. Missing means all on. */
  upgradeRules?: UpgradeRules;
  /** The guided upgrades run, while there is one. */
  guided?: GuidedRun;
  /** The first-time setup step a new project is on. Missing once setup is finished or skipped. */
  setup?: number;
}

/** Steps in a new project's setup. */
export const SETUP_STEPS = 5;

export const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"] as const;

const PLANS: SlotPlan[] = ["keep", "replace-pixels", "replace-empty", "new"];
const STATUSES: SlotStatus[] = ["in-game-code", "planned", "in-progress", "ready", "exported", "changed"];
const SEQUENCES: SlotSequence[] = ["still", "animation", "upgrade", "state", "slices"];
const FORMATS: OutputFormat[] = ["swift", "pngAtlas", "unity", "pngJson"];

export function newGameLink(patch: Partial<GameLink> = {}): GameLink {
  return {
    format: "swift",
    folderLabel: "Art/Atelier",
    paletteChoice: "game",
    exportOnSave: false,
    connected: false,
    lastExport: null,
    ...patch,
  };
}

/** Fill in anything a stored slot is missing. */
export function normalizeSlot(raw: Partial<SpriteSlot> & { name: string }, makeId: () => string): SpriteSlot {
  const spec = raw.spec;
  const width = Number.isFinite(raw.width) ? raw.width! : spec?.width ?? 16;
  const height = Number.isFinite(raw.height) ? raw.height! : spec?.height ?? 16;
  return {
    ...raw,
    id: raw.id || makeId(),
    name: raw.name,
    category: raw.category || "Item",
    width,
    height,
    plan: PLANS.includes(raw.plan as SlotPlan) ? raw.plan! : "new",
    status: STATUSES.includes(raw.status as SlotStatus) ? raw.status! : "planned",
    sequence: SEQUENCES.includes(raw.sequence as SlotSequence) ? raw.sequence! : "still",
  };
}

export function normalizeProject(raw: Partial<SpriteProject> & { id: string }, makeId: () => string): SpriteProject {
  const guided = normalizeRun(raw.guided);
  const game = raw.game ? newGameLink({ ...raw.game, format: FORMATS.includes(raw.game.format) ? raw.game.format : "swift" }) : null;
  return {
    id: raw.id,
    name: raw.name || "Untitled",
    blurb: raw.blurb ?? "",
    brief: raw.brief ?? "",
    palette: Array.isArray(raw.palette) ? raw.palette : [],
    game,
    slots: (raw.slots ?? []).filter((s) => s && typeof s.name === "string").map((s) => normalizeSlot(s, makeId)),
    ...(Array.isArray(raw.upgrades) && raw.upgrades.length ? { upgrades: normalizeLines(raw.upgrades) } : {}),
    ...(raw.upgradeRules ? { upgradeRules: { sameSize: raw.upgradeRules.sameSize !== false, sameFrames: raw.upgradeRules.sameFrames !== false } } : {}),
    ...(guided ? { guided } : {}),
    ...(Number.isInteger(raw.setup) && raw.setup! >= 0 && raw.setup! < SETUP_STEPS ? { setup: raw.setup } : {}),
  };
}

// ---------------------------------------------------------------------------
// Migration from the two stores used before Dec 19, 2026
// ---------------------------------------------------------------------------

/** A planning project from Home's "+ New Project" (localStorage "atelier-sprite-projects"). */
export interface LegacyPlanProject {
  id: string;
  name?: string;
  blurb?: string;
  connected?: boolean;
  format?: "png-json" | "swift" | "unity";
  linkedFolder?: string;
  palette?: string[];
  brief?: string;
  slots?: (Partial<SpriteSlot> & { name: string })[];
}

/** A round-trip project from the gamepad's "Connect a game" (IndexedDB "active-project"). */
export interface LegacyGameProject {
  id: string;
  name: string;
  format: OutputFormat;
  folderLabel: string;
  paletteChoice: "game" | "atelier";
  exportOnSave: boolean;
  slots: {
    name: string;
    category?: string;
    spec: SlotSpec;
    status: "inGameCode" | "draft" | "ready" | "exported" | "changed";
    docId?: string;
    exportedFingerprint?: string;
  }[];
  handshake: unknown;
  lastExport: { at: string; files: string[] } | null;
}

export function fromLegacyPlanProject(raw: LegacyPlanProject, makeId: () => string): SpriteProject {
  const format: OutputFormat = raw.format === "swift" ? "swift" : raw.format === "unity" ? "unity" : "pngJson";
  const linked = Boolean(raw.connected || raw.linkedFolder);
  return normalizeProject(
    {
      id: raw.id,
      name: raw.name,
      blurb: raw.blurb,
      brief: raw.brief,
      palette: raw.palette,
      game: linked ? newGameLink({ format, folderLabel: raw.linkedFolder || "Art/Atelier", connected: Boolean(raw.connected) }) : null,
      slots: raw.slots as SpriteSlot[] | undefined,
    },
    makeId,
  );
}

export function fromLegacyGameProject(raw: LegacyGameProject, palette: string[], makeId: () => string): SpriteProject {
  const status = (s: LegacyGameProject["slots"][number]["status"]): SlotStatus =>
    s === "inGameCode" ? "in-game-code" : s === "draft" ? "in-progress" : s;
  return normalizeProject(
    {
      id: raw.id,
      name: raw.name,
      palette,
      game: newGameLink({
        format: raw.format,
        folderLabel: raw.folderLabel,
        paletteChoice: raw.paletteChoice,
        exportOnSave: raw.exportOnSave,
        connected: Boolean(raw.handshake),
        lastExport: raw.lastExport,
      }),
      slots: raw.slots.map((s) => ({
        id: makeId(),
        name: s.name,
        category: s.category ?? "Item",
        width: s.spec.width,
        height: s.spec.height,
        plan: s.status === "inGameCode" ? "keep" : "replace-pixels",
        status: status(s.status),
        sequence: s.spec.type === "frames" ? "animation" : s.spec.type === "states" ? "state" : s.spec.type === "nineSlice" ? "slices" : "still",
        spec: s.spec,
        docId: s.docId,
        exportedFingerprint: s.exportedFingerprint,
      })),
    },
    makeId,
  );
}

/** Spec for a slot, falling back to Fixed at its size. Re-exported for UI code. */
export { slotSpec };
