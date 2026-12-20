import { loadProjects, saveProjects, setActiveTake } from "@/state/projects";

const KEY = "atelier-archive";

export interface ArchiveTake {
  id: string;
  createdAt: string;
  projectId: string;
  projectName: string;
  slotId: string;
  slotName: string;
  category: string;
  width: number;
  height: number;
  prompt: string;
  palette: string[];
  grid: number[][];
}

export function loadArchive(): ArchiveTake[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as ArchiveTake[]) : [];
    return parsed.filter((take) => take && Array.isArray(take.grid));
  } catch {
    return [];
  }
}

export function takesForSlot(slotId: string): ArchiveTake[] {
  return loadArchive().filter((take) => take.slotId === slotId);
}

export function addTake(input: Omit<ArchiveTake, "id" | "createdAt">): ArchiveTake {
  const take: ArchiveTake = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  const archive = loadArchive();
  localStorage.setItem(KEY, JSON.stringify([take, ...archive]));
  return take;
}

export function archivePaintedSlots(): void {
  const known = new Set(loadArchive().map((take) => take.slotId));
  for (const project of loadProjects()) {
    for (const slot of project.slots) {
      if (!slot.id || known.has(slot.id)) continue;
      if (!slot.grid?.some((row) => row.some((index) => index >= 0))) continue;
      const take = addTake({
        projectId: project.id,
        projectName: project.name,
        slotId: slot.id,
        slotName: slot.name,
        category: slot.category,
        width: slot.width,
        height: slot.height,
        prompt: slot.prompt || slot.name,
        palette: project.palette,
        grid: slot.grid,
      });
      if (!slot.activeTakeId) setActiveTake(project.id, slot.id, take.id);
      known.add(slot.id);
    }
  }
}

export function restoreSlotPalettes(): void {
  const takes = loadArchive();
  const byId = new Map(takes.map((take) => [take.id, take]));
  const projects = loadProjects();
  let changed = false;
  for (const project of projects) {
    for (const slot of project.slots) {
      if (slot.palette?.length) continue;
      const take = (slot.activeTakeId ? byId.get(slot.activeTakeId) : undefined) ?? takes.find((item) => item.slotId === slot.id && item.palette.length);
      if (!take?.palette.length) continue;
      slot.palette = take.palette;
      changed = true;
    }
  }
  if (changed) saveProjects(projects);
}

export function searchArchive(query: string): ArchiveTake[] {
  const q = query.trim().toLowerCase();
  const all = loadArchive();
  if (!q) return all;
  return all.filter((take) => `${take.slotName} ${take.projectName} ${take.category} ${take.prompt}`.toLowerCase().includes(q));
}
