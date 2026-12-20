import type { SlotSequence } from "@/core/game";
import { addSlot, getProject, rememberPalette, saveProject } from "./projects";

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
  createdAt: string;
}

export function loadInbox(): InboxItem[] {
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
  saveInbox([saved, ...loadInbox()]);
  return saved;
}

export function removeFromInbox(id: string): void {
  saveInbox(loadInbox().filter((item) => item.id !== id));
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
export function keepInLibrary(item: Pick<InboxItem, "projectId" | "slotId" | "name" | "category" | "width" | "height" | "sequence" | "prompt" | "palette" | "grid">): { name?: string; error?: string } {
  const project = getProject(item.projectId);
  if (!project) return { error: "That project is gone." };
  const slot = project.slots.find((s) => (item.slotId ? s.id === item.slotId : false)) ?? project.slots.find((s) => s.name === item.name);
  if (slot) {
    const settled = slot.status === "ready" || slot.status === "exported" || slot.status === "changed";
    saveProject({
      ...project,
      slots: project.slots.map((s) =>
        s.id === slot.id
          ? { ...s, grid: item.grid, palette: item.palette.length ? item.palette : s.palette, prompt: item.prompt || s.prompt, status: settled ? "changed" : "in-progress", pendingGrid: true }
          : s,
      ),
    });
    rememberPalette(project.id, item.palette);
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
