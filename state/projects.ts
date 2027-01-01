// The one project store (NOK-390). Home, the Library, the gamepad game panel,
// the wizard, Generate with AI and the agent bridge all read and write here.
//
// Project records (plan, slots, game link) live in localStorage so the many
// screens that read them can stay synchronous. Large or browser-only data
// lives in IndexedDB next to them, keyed by project id:
//   handshake:<id>  the game's full handshake (coded frames)
//   folder:<id>     the linked game folder handle
// Old stores are migrated once by ensureProjectsMigrated() and left in place
// as a backup.

import type { Handshake } from "@/core/game";
import {
  fromLegacyGameProject,
  fromLegacyPlanProject,
  newGameLink,
  normalizeProject,
  type GameLink,
  type LegacyGameProject,
  type LegacyPlanProject,
  type SpriteProject,
  type SpriteSlot,
} from "@/core/project/model";
import type { SlotPlan, SlotSequence, SlotStatus } from "@/core/game";
import { loadGameValue, saveGameValue } from "./persistence";

export type { GameLink, SlotPlan, SlotSequence, SlotStatus, SpriteProject, SpriteSlot };

const KEY = "atelier-projects-v2";
const LEGACY_KEY = "atelier-sprite-projects";
const ACTIVE_KEY = "atelier-active-project";
const GAME_MIGRATED_KEY = "atelier-projects-migrated-game";
/** The old gamepad store's single project (IndexedDB). */
const LEGACY_GAME_KEY = "active-project";
const HANDSHAKE_KEY = "handshake:";
/** Ids of removed projects, so the agent server's copy can't bring them back. */
const REMOVED_KEY = "atelier-removed-projects";

export function newId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function storage(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

const listeners = new Set<() => void>();

/** Called after every write, so open screens can re-read. Returns an unsubscribe. */
export function onProjectsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------------------------------------------------------------------------
// Read and write the list
// ---------------------------------------------------------------------------

export function loadProjects(): SpriteProject[] {
  const ls = storage();
  if (!ls) return [];
  try {
    const raw = ls.getItem(KEY);
    if (raw) return (JSON.parse(raw) as SpriteProject[]).map((p) => normalizeProject(p, newId));
    // First run after the update: bring over Home's planning projects.
    const legacy = ls.getItem(LEGACY_KEY);
    const projects = legacy ? (JSON.parse(legacy) as LegacyPlanProject[]).map((p) => fromLegacyPlanProject(p, newId)) : [];
    ls.setItem(KEY, JSON.stringify(projects));
    return projects;
  } catch {
    return [];
  }
}

export function saveProjects(projects: SpriteProject[]): void {
  storage()?.setItem(KEY, JSON.stringify(projects));
  for (const fn of listeners) fn();
}

export function getProject(id: string): SpriteProject | undefined {
  return loadProjects().find((p) => p.id === id);
}

/** Insert or replace one project, keeping its place in the list. */
export function saveProject(project: SpriteProject): void {
  const projects = loadProjects();
  const index = projects.findIndex((p) => p.id === project.id);
  if (index === -1) projects.unshift(project);
  else projects[index] = project;
  saveProjects(projects);
}

function mutate(projectId: string, fn: (project: SpriteProject) => void): SpriteProject | undefined {
  const projects = loadProjects();
  const project = projects.find((p) => p.id === projectId);
  if (!project) return undefined;
  fn(project);
  saveProjects(projects);
  return project;
}

export function createGameProject(input: Omit<SpriteProject, "id" | "blurb" | "brief" | "game" | "setup"> & Partial<Pick<SpriteProject, "blurb" | "brief" | "game" | "setup">>): SpriteProject {
  const project = normalizeProject(
    { blurb: "", brief: "", game: null, ...input, id: newId(), slots: input.slots.map((slot) => ({ ...slot, id: slot.id || newId() })) },
    newId,
  );
  saveProject(project);
  return project;
}

/** Move a new project's setup to a step, or finish it with null. */
export function setProjectSetup(projectId: string, step: number | null): void {
  mutate(projectId, (project) => {
    if (step === null) delete project.setup;
    else project.setup = step;
  });
}

export function removedProjectIds(): string[] {
  try {
    const ids = JSON.parse(storage()?.getItem(REMOVED_KEY) ?? "[]") as unknown;
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export async function removeProject(projectId: string): Promise<void> {
  storage()?.setItem(REMOVED_KEY, JSON.stringify([...removedProjectIds().filter((id) => id !== projectId), projectId].slice(-500)));
  saveProjects(loadProjects().filter((p) => p.id !== projectId));
  if (getActiveProjectId() === projectId) setActiveProjectId(null);
  await saveGameValue(HANDSHAKE_KEY + projectId, null);
}

// ---------------------------------------------------------------------------
// The project the game panel works on
// ---------------------------------------------------------------------------

export function getActiveProjectId(): string | null {
  return storage()?.getItem(ACTIVE_KEY) ?? null;
}

export function setActiveProjectId(id: string | null): void {
  const ls = storage();
  if (!ls) return;
  if (id) ls.setItem(ACTIVE_KEY, id);
  else ls.removeItem(ACTIVE_KEY);
  for (const fn of listeners) fn();
}

// ---------------------------------------------------------------------------
// Game link and handshake
// ---------------------------------------------------------------------------

export function setGameLink(projectId: string, patch: Partial<GameLink> | null): void {
  mutate(projectId, (project) => {
    project.game = patch === null ? null : newGameLink({ ...(project.game ?? {}), ...patch });
  });
}

export async function loadHandshake(projectId: string): Promise<Handshake | null> {
  return (await loadGameValue<Handshake | null>(HANDSHAKE_KEY + projectId).catch(() => null)) ?? null;
}

export async function saveHandshake(projectId: string, handshake: Handshake | null): Promise<void> {
  await saveGameValue(HANDSHAKE_KEY + projectId, handshake);
}

// ---------------------------------------------------------------------------
// One-time migration of the gamepad's project (IndexedDB)
// ---------------------------------------------------------------------------

let migration: Promise<void> | null = null;

/**
 * Bring the old gamepad project into the list once. Safe to call from every
 * screen; it runs at most once per page load and once per browser. The old
 * record stays in IndexedDB as a backup.
 */
export function ensureProjectsMigrated(): Promise<void> {
  if (migration) return migration;
  migration = (async () => {
    const ls = storage();
    if (!ls) return;
    loadProjects();
    if (ls.getItem(GAME_MIGRATED_KEY)) return;
    const legacy = await loadGameValue<LegacyGameProject | null>(LEGACY_GAME_KEY).catch(() => null);
    if (legacy?.id && !getProject(legacy.id)) {
      const handshake = (legacy.handshake as Handshake | null) ?? null;
      const palette = handshake?.palette.colors.map((c) => (c.startsWith("#") ? c : `#${c}`)) ?? [];
      saveProject(fromLegacyGameProject(legacy, palette, newId));
      if (handshake) await saveHandshake(legacy.id, handshake);
      if (!getActiveProjectId()) setActiveProjectId(legacy.id);
    }
    ls.setItem(GAME_MIGRATED_KEY, new Date().toISOString());
  })();
  return migration;
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

export function addSlot(projectId: string, slot: Omit<SpriteSlot, "id" | "plan" | "status" | "sequence"> & Partial<Pick<SpriteSlot, "plan" | "status" | "sequence">>): SpriteSlot {
  const saved: SpriteSlot = { plan: "new", status: "planned", sequence: "still", ...slot, id: newId() };
  mutate(projectId, (project) => project.slots.push(saved));
  return saved;
}

export function setSlotPlan(projectId: string, slotId: string, plan: SlotPlan): void {
  mutate(projectId, (project) => {
    const slot = project.slots.find((s) => s.id === slotId);
    if (!slot) return;
    slot.plan = plan;
    slot.status = plan === "keep" ? "in-game-code" : plan === "replace-pixels" ? "in-progress" : "planned";
    if (plan === "replace-empty") slot.grid = undefined;
  });
}

export function formatTarget(game: GameLink | null): string {
  if (!game) return "No game linked";
  if (game.format === "swift") return "Swift code · SpriteKit + SwiftUI";
  if (game.format === "unity") return "Unity · PNG + JSON";
  if (game.format === "pngAtlas") return "PNG atlas";
  return "PNG + JSON";
}

export function statusLabel(status: SlotStatus): string {
  if (status === "in-game-code") return "In game code";
  if (status === "in-progress") return "In progress";
  if (status === "planned") return "Planned";
  if (status === "ready") return "Ready";
  if (status === "exported") return "Exported";
  return "Changed";
}

export function updateProjectBrief(projectId: string, brief: string): void {
  mutate(projectId, (project) => {
    project.brief = brief;
  });
}

export function stampPrompt(description: string, note: string): string {
  const trimmed = note.trim();
  if (!trimmed) return description;
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return `${description.trim()}\n${stamp} — ${trimmed}`;
}

export function appendPromptToAll(projectId: string, note: string): number {
  const line = note.trim();
  if (!line) return 0;
  const project = mutate(projectId, (p) => {
    for (const slot of p.slots) slot.prompt = stampPrompt(slot.prompt || slot.name, line);
  });
  return project?.slots.length ?? 0;
}

/** What a bulk action did, and the way back. */
export interface BulkResult {
  changed: number;
  undo: () => void;
}

/**
 * Change several sprites in one go. Undo puts back only what this changed, and
 * only where nothing else has changed it since.
 */
export function updateSlots(projectId: string, ids: string[], fn: (slot: SpriteSlot) => void): BulkResult {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const steps: { id: string; key: keyof SpriteSlot; before: unknown; after: unknown }[] = [];
  mutate(projectId, (project) => {
    for (const slot of project.slots) {
      if (!ids.includes(slot.id)) continue;
      const before = structuredClone(slot);
      fn(slot);
      for (const key of new Set([...Object.keys(before), ...Object.keys(slot)]) as Set<keyof SpriteSlot>) {
        if (!same(before[key], slot[key])) steps.push({ id: slot.id, key, before: before[key], after: structuredClone(slot[key]) });
      }
    }
  });
  return {
    changed: new Set(steps.map((s) => s.id)).size,
    undo: () => void mutate(projectId, (project) => {
      for (const { id, key, before, after } of steps) {
        const slot = project.slots.find((s) => s.id === id);
        if (!slot || !same(slot[key], after)) continue;
        if (before === undefined) delete slot[key];
        else Object.assign(slot, { [key]: before });
      }
    }),
  };
}

/** A label as it is stored: lower case, dashes for spaces. */
export const cleanLabel = (label: string) => label.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 32);

function mutateSlot(projectId: string, slotId: string, fn: (slot: SpriteSlot) => void): void {
  mutate(projectId, (project) => {
    const slot = project.slots.find((s) => s.id === slotId);
    if (slot) fn(slot);
  });
}

export function setActiveTake(projectId: string, slotId: string, takeId: string): void {
  mutateSlot(projectId, slotId, (slot) => {
    slot.activeTakeId = takeId;
  });
}

export function updateSlotPrompt(projectId: string, slotId: string, prompt: string): void {
  mutateSlot(projectId, slotId, (slot) => {
    slot.prompt = prompt;
  });
}

/** Nothing is drawn or opened yet, so its size is still only a plan. */
export const canResize = (slot: SpriteSlot): boolean =>
  slot.status === "planned" && !slot.grid && !slot.docId && !slot.spec;

export function setSlotSize(projectId: string, slotId: string, width: number, height: number): void {
  const side = (n: number) => Math.min(512, Math.max(1, Math.round(n)));
  mutateSlot(projectId, slotId, (slot) => {
    if (!canResize(slot)) return;
    slot.width = side(width);
    slot.height = side(height);
  });
}

export function saveSlotPixels(projectId: string, match: { id?: string; name: string }, grid: number[][], palette: string[], prompt?: string): boolean {
  let saved = false;
  mutate(projectId, (project) => {
    const slot = project.slots.find((item) => (match.id ? item.id === match.id : item.name === match.name));
    if (!slot) return;
    slot.grid = grid;
    slot.pendingGrid = true;
    slot.status = slot.status === "ready" || slot.status === "exported" || slot.status === "changed" ? "changed" : "in-progress";
    if (prompt) slot.prompt = prompt;
    if (palette.length) slot.palette = palette;
    saved = true;
  });
  return saved;
}

export function rememberPalette(projectId: string, palette: string[]): void {
  if (!palette.length) return;
  mutate(projectId, (project) => {
    if (!project.palette.length) project.palette = palette;
  });
}

export function setSlotStatus(projectId: string, slotId: string, status: SlotStatus): void {
  mutateSlot(projectId, slotId, (slot) => {
    slot.status = status;
  });
}

export function markSlotOpened(projectId: string, slotId: string): void {
  mutateSlot(projectId, slotId, (slot) => {
    if ((slot.status === "planned" || slot.status === "in-game-code") && slot.plan !== "keep") slot.status = "in-progress";
  });
}

export function keepAgentResult(item: {
  projectId: string;
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: SpriteSlot["sequence"];
  prompt?: string;
  grid?: number[][];
}): void {
  mutate(item.projectId, (project) => {
    const existing = project.slots.find((slot) => slot.name === item.name);
    if (existing?.status === "ready" || existing?.status === "exported") return;
    if (existing) {
      if (item.grid) existing.grid = item.grid;
      if (item.prompt) existing.prompt = item.prompt;
      if (item.grid) existing.status = "in-progress";
      return;
    }
    project.slots.push({
      id: newId(),
      name: item.name,
      category: item.category,
      width: item.width,
      height: item.height,
      plan: "new",
      status: item.grid ? "in-progress" : "planned",
      sequence: item.sequence,
      prompt: item.prompt,
      grid: item.grid,
    });
  });
}

/** Add a free label to a slot (trimmed, lower case, no duplicates). */
export function addSlotLabel(projectId: string, slotId: string, label: string): void {
  const clean = cleanLabel(label);
  if (!clean) return;
  mutate(projectId, (project) => {
    const slot = project.slots.find((s) => s.id === slotId);
    if (!slot) return;
    const labels = slot.labels ?? [];
    if (!labels.includes(clean)) slot.labels = [...labels, clean];
  });
}

export function removeSlotLabel(projectId: string, slotId: string, label: string): void {
  mutate(projectId, (project) => {
    const slot = project.slots.find((s) => s.id === slotId);
    if (!slot?.labels) return;
    slot.labels = slot.labels.filter((l) => l !== label);
    if (!slot.labels.length) delete slot.labels;
  });
}

/** Archive hides a slot from the Library and keeps it out of exports; restore brings it back. */
export function setSlotArchived(projectId: string, slotId: string, archived: boolean): void {
  mutate(projectId, (project) => {
    const slot = project.slots.find((s) => s.id === slotId);
    if (!slot) return;
    if (archived) slot.archived = true;
    else delete slot.archived;
  });
}
