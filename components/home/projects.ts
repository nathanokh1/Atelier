import type { SlotPlan, SlotSequence, SlotStatus } from "@/core/game/plan-source";

export type { SlotPlan, SlotSequence, SlotStatus };

export interface SpriteSlot {
  id: string;
  name: string;
  category: string;
  width: number;
  height: number;
  plan: SlotPlan;
  status: SlotStatus;
  sequence: SlotSequence;
  prompt?: string;
  grid?: number[][];
  palette?: string[];
  activeTakeId?: string;
}

export interface SpriteProject {
  id: string;
  name: string;
  blurb: string;
  connected: boolean;
  format: "png-json" | "swift" | "unity";
  linkedFolder: string;
  palette: string[];
  brief: string;
  slots: SpriteSlot[];
}

const KEY = "atelier-sprite-projects";

export function loadProjects(): SpriteProject[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as SpriteProject[]) : [];
    return parsed.map(normalizeProject);
  } catch {
    return [];
  }
}

export function saveProjects(projects: SpriteProject[]): void {
  localStorage.setItem(KEY, JSON.stringify(projects));
}

export function createGameProject(input: Omit<SpriteProject, "id">): SpriteProject {
  const projects = loadProjects();
  const project: SpriteProject = { ...input, id: crypto.randomUUID(), slots: input.slots.map((slot) => ({ ...slot, id: slot.id || crypto.randomUUID() })) };
  saveProjects([project, ...projects]);
  return project;
}

export function addSlot(projectId: string, slot: Omit<SpriteSlot, "id" | "plan" | "status" | "sequence"> & Partial<Pick<SpriteSlot, "plan" | "status" | "sequence">>): SpriteSlot {
  const projects = loadProjects();
  const project = projects.find((p) => p.id === projectId);
  const saved: SpriteSlot = {
    plan: "new",
    status: "planned",
    sequence: "still",
    ...slot,
    id: crypto.randomUUID(),
  };
  if (project) {
    project.slots.push(saved);
    saveProjects(projects);
  }
  return saved;
}

export function setSlotPlan(projectId: string, slotId: string, plan: SlotPlan): void {
  const projects = loadProjects();
  const slot = projects.find((p) => p.id === projectId)?.slots.find((s) => s.id === slotId);
  if (!slot) return;
  slot.plan = plan;
  slot.status = plan === "keep" ? "in-game-code" : plan === "replace-pixels" ? "in-progress" : "planned";
  if (plan === "replace-empty") slot.grid = undefined;
  saveProjects(projects);
}

export function formatTarget(format: SpriteProject["format"]): string {
  if (format === "swift") return "Swift code · SpriteKit + SwiftUI";
  if (format === "unity") return "Unity · PNG + JSON";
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

export function updateProjectLink(projectId: string, patch: { linkedFolder?: string; connected?: boolean; palette?: string[] }): void {
  const projects = loadProjects();
  const project = projects.find((item) => item.id === projectId);
  if (!project) return;
  if (patch.linkedFolder !== undefined) project.linkedFolder = patch.linkedFolder;
  if (patch.connected !== undefined) project.connected = patch.connected;
  if (patch.palette?.length) project.palette = patch.palette;
  saveProjects(projects);
}

export function updateProjectBrief(projectId: string, brief: string): void {
  const projects = loadProjects();
  const project = projects.find((item) => item.id === projectId);
  if (!project) return;
  project.brief = brief;
  saveProjects(projects);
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
  const projects = loadProjects();
  const project = projects.find((item) => item.id === projectId);
  if (!project) return 0;
  for (const slot of project.slots) slot.prompt = stampPrompt(slot.prompt || slot.name, line);
  saveProjects(projects);
  return project.slots.length;
}

export function setActiveTake(projectId: string, slotId: string, takeId: string): void {
  const projects = loadProjects();
  const slot = projects.find((item) => item.id === projectId)?.slots.find((item) => item.id === slotId);
  if (!slot) return;
  slot.activeTakeId = takeId;
  saveProjects(projects);
}

export function updateSlotPrompt(projectId: string, slotId: string, prompt: string): void {
  const projects = loadProjects();
  const slot = projects.find((item) => item.id === projectId)?.slots.find((item) => item.id === slotId);
  if (!slot) return;
  slot.prompt = prompt;
  saveProjects(projects);
}

export function saveSlotPixels(projectId: string, match: { id?: string; name: string }, grid: number[][], palette: string[], prompt?: string): boolean {
  const projects = loadProjects();
  const project = projects.find((item) => item.id === projectId);
  const slot = project?.slots.find((item) => (match.id ? item.id === match.id : item.name === match.name));
  if (!project || !slot) return false;
  slot.grid = grid;
  slot.status = slot.status === "ready" || slot.status === "exported" || slot.status === "changed" ? "changed" : "in-progress";
  if (prompt) slot.prompt = prompt;
  if (palette.length) slot.palette = palette;
  saveProjects(projects);
  return true;
}

export function rememberPalette(projectId: string, palette: string[]): void {
  if (!palette.length) return;
  const projects = loadProjects();
  const project = projects.find((item) => item.id === projectId);
  if (project && !project.palette.length) project.palette = palette;
  saveProjects(projects);
}

export function setSlotStatus(projectId: string, slotId: string, status: SlotStatus): void {
  const projects = loadProjects();
  const slot = projects.find((item) => item.id === projectId)?.slots.find((item) => item.id === slotId);
  if (!slot) return;
  slot.status = status;
  saveProjects(projects);
}

export function markSlotOpened(projectId: string, slotId: string): void {
  const projects = loadProjects();
  const slot = projects.find((p) => p.id === projectId)?.slots.find((s) => s.id === slotId);
  if (slot && (slot.status === "planned" || slot.status === "in-game-code") && slot.plan !== "keep") slot.status = "in-progress";
  saveProjects(projects);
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
  const projects = loadProjects();
  const project = projects.find((entry) => entry.id === item.projectId);
  if (!project) return;
  const existing = project.slots.find((slot) => slot.name === item.name);
  if (existing?.status === "ready" || existing?.status === "exported") return;
  if (existing) {
    if (item.grid) existing.grid = item.grid;
    if (item.prompt) existing.prompt = item.prompt;
    if (item.grid) existing.status = "in-progress";
  } else {
    project.slots.push({
      id: crypto.randomUUID(),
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
  }
  saveProjects(projects);
}

function normalizeProject(raw: SpriteProject): SpriteProject {
  return {
    id: raw.id,
    name: raw.name || "Untitled",
    blurb: raw.blurb ?? "",
    connected: raw.connected ?? false,
    format: raw.format ?? "png-json",
    linkedFolder: raw.linkedFolder ?? "",
    palette: raw.palette ?? [],
    brief: raw.brief ?? "",
    slots: (raw.slots ?? []).map((slot) => ({
      id: slot.id,
      name: slot.name,
      category: slot.category || "Item",
      width: Number.isFinite(slot.width) ? slot.width : 16,
      height: Number.isFinite(slot.height) ? slot.height : 16,
      plan: slot.plan ?? "new",
      status: slot.status ?? "planned",
      sequence: slot.sequence ?? "still",
      prompt: slot.prompt,
      grid: slot.grid,
      palette: slot.palette,
      activeTakeId: slot.activeTakeId,
    })),
  };
}
