import { slotSpec, type LookMethod, type PendingFrames, type PendingTag, type SlotSequence } from "@/core/game";
import { learnFromKeep } from "./guides";
import { addSlot, getProject, rememberPalette, saveProject, type SpriteSlot } from "./projects";

const KEY = "atelier-review";
const EVENT = "atelier-review-changed";

/** One AI-made sprite waiting on a project's Review page (NOK-395). */
export interface InboxItem {
  id: string;
  /** Where it came from: "Generate", "Draft", or an agent's source line. */
  source: string;
  projectId: string;
  slotId?: string;
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: SlotSequence;
  prompt: string;
  palette: string[];
  grid: number[][];
  /** Every frame drawn, and what Keep does with them. `grid` is the first. */
  frames?: number[][][];
  mode?: "replace" | "append";
  /** Keep turns a one-picture sprite into an animated one. */
  animate?: boolean;
  /** What was asked for, when that isn't the sprite's own prompt. */
  about?: string;
  /** How long each frame shows, when the drawing says. */
  durations?: number[];
  /** Named runs of those frames, such as "walk". */
  tags?: PendingTag[];
  /** For an upgrade look: the art it was made from, remembered once it is kept. */
  madeFrom?: Record<string, string>;
  method?: LookMethod;
  /** The guided step it belongs to. It waits there, and never on Review too. */
  guided?: string;
  createdAt: string;
}

/** What an agent's animation adds to its Review item. A single picture adds nothing. */
export function agentFrames(a: { frames?: number[][][]; durations?: number[]; tags?: PendingTag[] }): Pick<InboxItem, "frames" | "durations" | "tags" | "mode" | "animate"> {
  if (!a.frames || a.frames.length < 2) return {};
  return { frames: a.frames, durations: a.durations, tags: a.tags, mode: "replace", animate: true };
}

/** What waits on the Review page. */
export const loadInbox = (): InboxItem[] => loadAll().filter((item) => !item.guided);

/** The drawing a guided step is showing. A copy of a project has the same step ids, so the project counts too. */
export const guidedItem = (projectId: string, step: string): InboxItem | undefined => loadAll().find((item) => item.guided === step && item.projectId === projectId);

function loadAll(): InboxItem[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as InboxItem[]) : [];
    return Array.isArray(list) ? list.filter((item) => item && typeof item.id === "string" && Array.isArray(item.grid)) : [];
  } catch {
    return [];
  }
}

function saveInbox(list: InboxItem[]): void {
  localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EVENT));
}

export function addToInbox(item: Omit<InboxItem, "id" | "createdAt">): InboxItem {
  const saved: InboxItem = { ...item, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  // A guided step shows one drawing: a redo takes the place of the last one.
  saveInbox([saved, ...loadAll().filter((i) => !saved.guided || i.guided !== saved.guided || i.projectId !== saved.projectId)]);
  return saved;
}

export function removeFromInbox(id: string): void {
  saveInbox(loadAll().filter((item) => item.id !== id));
}

/** Calls back when the inbox changes in this tab or another one. */
export function onInboxChange(fn: () => void): () => void {
  const storage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", storage);
  };
}

/**
 * Keep: the pixels become the slot's in the Library, as In progress, and go
 * onto the sprite the next time it opens. A slot marked Ready or Exported
 * becomes Changed. A name the project doesn't have yet becomes a new slot.
 * Returns the slot's name, or an error.
 */
export function keepInLibrary(item: Pick<InboxItem, "projectId" | "slotId" | "name" | "category" | "width" | "height" | "sequence" | "prompt" | "palette" | "grid"> & Pick<Partial<InboxItem>, "frames" | "mode" | "animate" | "about" | "durations" | "tags" | "madeFrom" | "method">): { name?: string; error?: string } {
  const project = getProject(item.projectId);
  if (!project) return { error: "That project is gone." };
  const slot = project.slots.find((s) => (item.slotId ? s.id === item.slotId : false)) ?? project.slots.find((s) => s.name === item.name);
  if (slot) {
    const waiting = slot.pendingFrames ?? [];
    const { width, height, palette, animate } = item;
    let art: Partial<SpriteSlot>;
    if (item.frames?.length) {
      const step: PendingFrames = { mode: item.mode ?? "replace", width, height, palette, frames: item.frames, ...(item.durations ? { durations: item.durations } : {}), ...(animate ? { animate } : {}), ...(item.tags?.length ? { tags: item.tags } : {}) };
      if (step.mode === "append") art = { pendingFrames: [...waiting, step] };
      else art = { grid: item.grid, palette, pendingGrid: undefined, pendingFrames: [step], width, height };
      if (step.mode === "replace" || animate) {
        const spec = slotSpec(slot);
        const type = animate && spec.type === "fixed" ? ("frames" as const) : spec.type;
        if (animate) art.sequence = "animation";
        if (slot.spec || type !== spec.type) art.spec = { ...spec, ...(step.mode === "replace" ? { width, height } : {}), type };
      }
    } else if (waiting.length) art = { pendingFrames: [...waiting, { mode: "picture", width, height, palette: palette.length ? palette : slot.palette ?? project.palette, frames: [item.grid] }] };
    else art = { grid: item.grid, palette: palette.length ? palette : slot.palette, pendingGrid: true };
    const settled = slot.status === "ready" || slot.status === "exported" || slot.status === "changed";
    saveProject({
      ...project,
      ...(item.madeFrom && project.upgrades ? { upgrades: project.upgrades.map((line) => ({ ...line, looks: line.looks.map((l) => (l.slot === slot.id ? { ...l, madeFrom: item.madeFrom, method: item.method } : l)) })) } : {}),
      slots: project.slots.map((s) =>
        s.id === slot.id
          ? { ...s, ...art, prompt: item.prompt || s.prompt, status: settled ? "changed" : "in-progress", plan: s.plan === "keep" ? "replace-pixels" : s.plan }
          : s,
      ),
    });
    rememberPalette(project.id, item.palette);
    // What a tier asked for is about that tier, not a rule for the whole game.
    if (!item.madeFrom) learnFromKeep(project.id, item.about, slot.name);
    return { name: slot.name };
  }
  const made = addSlot(project.id, {
    name: item.name,
    category: item.category,
    width: item.width,
    height: item.height,
    sequence: item.sequence,
    prompt: item.prompt,
    grid: item.grid,
    palette: item.palette,
    status: "in-progress",
    pendingGrid: true,
  });
  rememberPalette(project.id, item.palette);
  return { name: made.name };
}
