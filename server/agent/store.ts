import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { MAX_DRAW_SIDE, type PendingTag } from "../../core/game/redraw";
import type { SpriteProject, SpriteSlot } from "../../state/projects";

export interface AgentPermissions {
  createSlots: boolean;
  agentDraw: boolean;
  atelierDraw: boolean;
}

export interface ReviewItem {
  id: string;
  source: string;
  projectId: string;
  projectName: string;
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: string;
  prompt: string;
  grid?: number[][];
  /** Every frame of an animation. `grid` is the first. */
  frames?: number[][][];
  durations?: number[];
  tags?: PendingTag[];
  palette?: string[];
  note: string;
  createdAt: string;
}

export interface AgentKeys {
  anthropicKey: string;
  openaiKey: string;
  useAnthropic: boolean;
  useOpenai: boolean;
  capBlocked: boolean;
  model: "haiku" | "sonnet";
}

interface Disk {
  projects: SpriteProject[];
  inbox: ReviewItem[];
  permissions: AgentPermissions;
  enabled: boolean;
}

const ROOT = process.env.ATELIER_AGENT_HOME || join(process.cwd(), ".atelier-agent");
const STATE = join(ROOT, "state.json");
const TOKEN = join(ROOT, "token");

const DEFAULT_PERMISSIONS: AgentPermissions = {
  createSlots: true,
  agentDraw: true,
  atelierDraw: false,
};

let keys: AgentKeys = {
  anthropicKey: "",
  openaiKey: "",
  useAnthropic: false,
  useOpenai: false,
  capBlocked: false,
  model: "haiku",
};
let appOrigin = "http://127.0.0.1:3000";

function empty(): Disk {
  return { projects: [], inbox: [], permissions: { ...DEFAULT_PERMISSIONS }, enabled: true };
}

export function readState(): Disk {
  try {
    const parsed = JSON.parse(readFileSync(STATE, "utf8")) as Disk;
    return {
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      inbox: Array.isArray(parsed.inbox) ? parsed.inbox : [],
      permissions: { ...DEFAULT_PERMISSIONS, ...parsed.permissions },
      enabled: parsed.enabled !== false,
    };
  } catch {
    return empty();
  }
}

function writeState(state: Disk): void {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(STATE, JSON.stringify(state, null, 2));
}

/** A file of the helper's own, next to its token. */
export function dataFile(name: string): string {
  mkdirSync(ROOT, { recursive: true });
  return join(ROOT, name);
}

export function readToken(): string {
  mkdirSync(ROOT, { recursive: true });
  if (!existsSync(TOKEN)) {
    writeFileSync(TOKEN, randomId());
  }
  return readFileSync(TOKEN, "utf8").trim();
}

export function bearerOk(header: string | undefined, url: URL): boolean {
  const token = readToken();
  const fromHeader = header?.replace(/^Bearer\s+/i, "").trim();
  const fromQuery = url.searchParams.get("token")?.trim();
  return fromHeader === token || fromQuery === token;
}

export function rememberKeys(next: AgentKeys): void {
  keys = {
    anthropicKey: next.anthropicKey || "",
    openaiKey: next.openaiKey || "",
    useAnthropic: Boolean(next.useAnthropic),
    useOpenai: Boolean(next.useOpenai),
    capBlocked: Boolean(next.capBlocked),
    model: next.model === "sonnet" ? "sonnet" : "haiku",
  };
}

export function rememberOrigin(origin: string): void {
  if (origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1")) appOrigin = origin;
}

export function draftTarget(): { origin: string; provider: "anthropic" | "openai"; apiKey: string; model: string } | undefined {
  const claude = keys.useAnthropic && keys.anthropicKey.startsWith("sk-ant-");
  if (claude) {
    return {
      origin: appOrigin,
      provider: "anthropic",
      apiKey: keys.anthropicKey,
      model: keys.model === "sonnet" ? "claude-sonnet-5-5" : "claude-haiku-4-5",
    };
  }
  const openai = keys.useOpenai && keys.openaiKey.startsWith("sk-") && !keys.openaiKey.startsWith("sk-ant-");
  if (openai) return { origin: appOrigin, provider: "openai", apiKey: keys.openaiKey, model: "gpt-4o-mini" };
  return undefined;
}

export function currentKeys(): AgentKeys {
  return keys;
}

export function setEnabled(enabled: boolean): Disk {
  const state = readState();
  state.enabled = enabled;
  writeState(state);
  return state;
}

export function setPermissions(patch: Partial<AgentPermissions>): Disk {
  const state = readState();
  state.permissions = { ...state.permissions, ...patch };
  writeState(state);
  return state;
}

export function mergeProjects(client: SpriteProject[], current: SpriteProject[]): SpriteProject[] {
  const currentById = new Map(current.map((project) => [project.id, project]));
  const seen = new Set<string>();
  const merged = client.map((project) => {
    seen.add(project.id);
    const existing = currentById.get(project.id);
    if (!existing) return project;
    const ids = new Set(project.slots.map((slot) => slot.id));
    const names = new Set(project.slots.map((slot) => slot.name));
    const extra = existing.slots.filter((slot) => !ids.has(slot.id) && !names.has(slot.name));
    return { ...project, slots: [...project.slots, ...extra] };
  });
  for (const project of current) {
    if (!seen.has(project.id)) merged.push(project);
  }
  return merged;
}

/** `removed`: projects deleted in this copy of Atelier, which the kept list must drop too. */
export function syncProjects(client: SpriteProject[], removed: string[] = []): SpriteProject[] {
  const state = readState();
  const gone = new Set(removed);
  state.projects = mergeProjects(client, state.projects.filter((project) => !gone.has(project.id)));
  writeState(state);
  return state.projects;
}

export function listProjects(): { id: string; name: string; palette: number; slots: number }[] {
  return readState().projects.map((project) => ({
    id: project.id,
    name: project.name,
    palette: project.palette.length,
    slots: project.slots.length,
  }));
}

export function library(projectRef: string): SpriteProject | undefined {
  const state = readState();
  return findProject(state, projectRef);
}

export function planNames(description: string): { name: string; prompt: string }[] {
  const found = namesFrom(description);
  const list = found.length ? found : ["sprite"];
  return list.map((name) => ({
    name,
    prompt: `${description} Sprite: ${name.replaceAll("_", " ")}.`,
  }));
}

export interface SlotInput {
  name: string;
  category?: string;
  width?: number;
  height?: number;
  sequence?: string;
  prompt?: string;
}

export function createSlots(projectRef: string, slots: SlotInput[], source: string): { created: SpriteSlot[]; error?: string } {
  const state = readState();
  if (!state.enabled) return { created: [], error: "The agent server is stopped." };
  if (!state.permissions.createSlots) return { created: [], error: "Creating slots is turned off in Settings → Connections." };
  const project = findProject(state, projectRef);
  if (!project) return { created: [], error: "That project is not open in Atelier. Open Atelier in this browser first." };
  const created: SpriteSlot[] = [];
  for (const input of slots) {
    const name = slug(input.name);
    if (!name) continue;
    const existing = project.slots.find((slot) => slot.name === name);
    if (existing?.status === "ready" || existing?.status === "exported") {
      return { created, error: `${name} is ${existing.status}. Agents cannot change it.` };
    }
    if (existing) {
      created.push(existing);
      continue;
    }
    const slot: SpriteSlot = {
      id: randomId(),
      name,
      category: input.category || "Item",
      width: clampSize(input.width),
      height: clampSize(input.height),
      plan: "new",
      status: "planned",
      sequence: input.sequence === "animation" || input.sequence === "upgrade" || input.sequence === "state" ? input.sequence : "still",
      prompt: input.prompt,
    };
    project.slots.push(slot);
    created.push(slot);
    state.inbox.unshift(reviewFrom(project, slot, source, "Planned slot. Nothing is drawn yet."));
  }
  writeState(state);
  return { created };
}

export function writePixels(input: {
  project: string;
  name: string;
  source: string;
  grid?: number[][];
  frames?: number[][][];
  durations?: number[];
  tags?: PendingTag[];
  note?: string;
}): { item?: ReviewItem; error?: string } {
  const state = readState();
  if (!state.enabled) return { error: "The agent server is stopped." };
  if (!state.permissions.agentDraw) return { error: "Drawing with the agent's own model is turned off in Settings → Connections." };
  const project = findProject(state, input.project);
  if (!project) return { error: "That project is not open in Atelier." };
  const slot = project.slots.find((item) => item.name === slug(input.name));
  if (!slot) return { error: "Create the slot first. Agents do not invent sprites that are not planned." };
  if (slot.status === "ready" || slot.status === "exported") return { error: `${slot.name} is ${slot.status}. Agents cannot change it.` };
  const frames = input.frames?.length ? input.frames : input.grid ? [input.grid] : [];
  const error = frames.length ? validateFrames(slot, project.palette, frames, input) : "Send a grid, or a list of frames.";
  if (error) return { error };
  const item = reviewFrom(project, slot, input.source, input.note || "Pixels from the agent's own model.");
  item.grid = frames[0];
  if (frames.length > 1) Object.assign(item, { sequence: "animation", frames, durations: input.durations, tags: input.tags });
  state.inbox.unshift(item);
  writeState(state);
  return { item };
}

export function queueDraft(input: {
  project: string;
  name: string;
  source: string;
  prompt: string;
  grid: number[][];
  palette: string[];
}): { item?: ReviewItem; error?: string } {
  const state = readState();
  const project = findProject(state, input.project);
  if (!project) return { error: "That project is not open in Atelier." };
  const slot = project.slots.find((item) => item.name === slug(input.name));
  if (!slot) return { error: "Create the slot first." };
  if (slot.status === "ready" || slot.status === "exported") return { error: `${slot.name} is ${slot.status}. Agents cannot change it.` };
  const item = reviewFrom(project, slot, input.source, input.prompt);
  item.grid = input.grid;
  item.palette = input.palette;
  state.inbox.unshift(item);
  writeState(state);
  return { item };
}

export function draftAllowed(): string | undefined {
  const state = readState();
  if (!state.enabled) return "The agent server is stopped.";
  if (!state.permissions.atelierDraw) return "Drawing with Atelier's key is turned off. Turn it on in Settings → Connections.";
  if (keys.capBlocked) return "This month's AI cap is used.";
  const claude = keys.useAnthropic && keys.anthropicKey.startsWith("sk-ant-");
  const openai = keys.useOpenai && keys.openaiKey.startsWith("sk-") && !keys.openaiKey.startsWith("sk-ant-");
  if (!claude && !openai) return "Open Atelier and connect one AI provider before an agent can draw with your key.";
  return undefined;
}

export function reviewQueue(): ReviewItem[] {
  return readState().inbox;
}

export function takeReview(id: string): ReviewItem | undefined {
  const state = readState();
  const item = state.inbox.find((entry) => entry.id === id);
  state.inbox = state.inbox.filter((entry) => entry.id !== id);
  writeState(state);
  return item;
}

function reviewFrom(project: SpriteProject, slot: SpriteSlot, source: string, note: string): ReviewItem {
  return {
    id: randomId(),
    source: source || "Agent",
    projectId: project.id,
    projectName: project.name,
    name: slot.name,
    category: slot.category,
    width: slot.width,
    height: slot.height,
    sequence: slot.sequence,
    prompt: slot.prompt || "",
    note,
    createdAt: new Date().toISOString(),
  };
}

function findProject(state: Disk, ref: string): SpriteProject | undefined {
  const needle = ref.trim().toLowerCase();
  return state.projects.find((project) => project.id === ref || project.name.toLowerCase() === needle);
}

const MAX_FRAMES = 64;

function validateFrames(slot: SpriteSlot, palette: string[], frames: number[][][], extra: { durations?: number[]; tags?: PendingTag[] }): string | undefined {
  if (frames.length > MAX_FRAMES) return `Send up to ${MAX_FRAMES} frames.`;
  const type = slot.spec?.type;
  if (frames.length > 1 && type && type !== "fixed" && type !== "frames") return `${slot.name} isn't an animation, so it takes one picture.`;
  for (const [i, grid] of frames.entries()) {
    const error = validateGrid(slot, palette, grid);
    if (error) return frames.length > 1 ? `Frame ${i + 1}: ${error}` : error;
  }
  if (extra.durations && (extra.durations.length !== frames.length || extra.durations.some((ms) => !(ms >= 10 && ms <= 10_000)))) return "Give one duration per frame, from 10 to 10000 ms.";
  for (const tag of extra.tags ?? []) {
    if (!tag.name.trim()) return "Every tag needs a name.";
    if (!(Number.isInteger(tag.from) && Number.isInteger(tag.to) && tag.from >= 1 && tag.from <= tag.to && tag.to <= frames.length)) return `Tag "${tag.name}" points past the frames. The first frame is 1.`;
  }
  return undefined;
}

export function validateGrid(slot: SpriteSlot, palette: string[], grid: number[][]): string | undefined {
  if (!Array.isArray(grid) || grid.length !== slot.height) return `The grid needs ${slot.height} rows.`;
  const limit = palette.length || 16;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== slot.width) return `Each row needs ${slot.width} pixels.`;
    for (const value of row) {
      if (!Number.isInteger(value) || value < -1 || value >= limit) return "A pixel is outside the project palette.";
    }
  }
  return undefined;
}

function clampSize(value: number | undefined): number {
  const n = Number(value) || 16;
  return Math.max(8, Math.min(MAX_DRAW_SIDE, n));
}

function namesFrom(description: string): string[] {
  const after = description.includes(":") ? description.split(":").slice(1).join(":") : description;
  const list = after.split(".")[0] ?? after;
  const parts = list.split(/,| and /i).map((part) => part.trim()).filter(Boolean);
  return [...new Set(parts.map(slug).filter((name) => name.length > 1))].slice(0, 8);
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 32);
}

function randomId(): string {
  return Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
}
