"use client";

// What a project's "…" menu does: rename, duplicate, save as a file to share,
// open one of those files, and remove.
//
// A project file (.atelier-project) is a zip: project.json, the game's
// handshake, and each drawn sprite's own .atelier file. It never holds AI keys,
// the link to the game's folder, or where that folder is.

import JSZip from "jszip";
import { copyRun, readHandshake, type Handshake } from "@/core/game";
import { newGameLink, normalizeProject } from "@/core/project/model";
import { openGameDocs } from "./editor-store";
import { useGame } from "./game-store";
import { guideForFile, guideFromFile } from "./guides";
import { loadGameArt, loadGamePreview, saveGameArt, saveGamePreview } from "./persistence";
import { getProject, loadHandshake, loadProjects, newId, removeProject, saveHandshake, saveProject, type SpriteProject } from "./projects";

export const PROJECT_FILE_EXT = ".atelier-project";
const FORMAT = "atelier-project";
const VERSION = 1;

interface ProjectFile {
  format: typeof FORMAT;
  version: number;
  project: SpriteProject;
  /** The project's Game Guide. */
  guide?: unknown;
  art: { slot: string; file: string; preview?: { file: string; width: number; height: number } }[];
}

/** The project without anything that ties it to this computer or to one game folder. */
function detached(project: SpriteProject, hasHandshake: boolean): SpriteProject {
  const { setup: _setup, ...rest } = project;
  return {
    ...rest,
    game: project.game ? newGameLink({ format: project.game.format, paletteChoice: project.game.paletteChoice, connected: hasHandshake }) : null,
    slots: project.slots.map(({ docId: _doc, exportedFingerprint: _print, ...slot }) => ({
      ...slot,
      // Nothing from a copy has been sent to a game yet.
      status: slot.status === "exported" || slot.status === "changed" ? "ready" : slot.status,
    })),
  };
}

export async function projectToFile(projectId: string): Promise<Blob> {
  const project = getProject(projectId);
  if (!project) throw new Error("That project no longer exists.");
  const handshake = await loadHandshake(projectId);
  const zip = new JSZip();
  const art: ProjectFile["art"] = [];
  for (const [i, slot] of project.slots.entries()) {
    // An open tab can be a second or two ahead of what is saved.
    const open = openGameDocs().find((d) => d.projectId === projectId && d.slot === slot.name);
    const blob = open ? await open.engine.serialize() : await loadGameArt(projectId, slot.name);
    if (!blob) continue;
    const entry: ProjectFile["art"][number] = { slot: slot.name, file: `art/${i}.atelier` };
    zip.file(entry.file, await blob.arrayBuffer());
    const preview = await loadGamePreview(projectId, slot.name);
    if (preview) {
      entry.preview = { file: `art/${i}.rgba`, width: preview.width, height: preview.height };
      zip.file(entry.preview.file, new Uint8Array(preview.data));
    }
    art.push(entry);
  }
  if (handshake) zip.file("handshake.json", JSON.stringify(handshake));
  const file: ProjectFile = { format: FORMAT, version: VERSION, project: detached(project, Boolean(handshake)), guide: guideForFile(projectId), art };
  zip.file("project.json", JSON.stringify(file));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** "Bap copy", then "Bap copy 2". */
export function freeName(wanted: string): string {
  const taken = new Set(loadProjects().map((p) => p.name));
  if (!taken.has(wanted)) return wanted;
  const base = `${wanted.replace(/ copy( \d+)?$/, "")} copy`;
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Each sprite's file says which project it belongs to: point it at the new one. */
async function rehome(bytes: ArrayBuffer, projectId: string): Promise<Blob> {
  const zip = await JSZip.loadAsync(bytes);
  const manifest = JSON.parse((await zip.file("manifest.json")?.async("string")) ?? "null") as { game?: { projectId: string } } | null;
  if (!manifest) throw new Error("One of its sprites can't be read.");
  if (manifest.game) manifest.game.projectId = projectId;
  zip.file("manifest.json", JSON.stringify(manifest));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** Add a project from a file. It always becomes a new project; nothing is replaced. */
export async function projectFromFile(blob: Blob): Promise<SpriteProject> {
  let zip: JSZip;
  let file: ProjectFile | null = null;
  try {
    zip = await JSZip.loadAsync(await blob.arrayBuffer());
    file = JSON.parse((await zip.file("project.json")?.async("string")) ?? "null") as ProjectFile | null;
  } catch {
    throw new Error("That isn't an Atelier project file.");
  }
  if (file?.format !== FORMAT || !file.project || !Array.isArray(file.project.slots) || !Array.isArray(file.art)) throw new Error("That isn't an Atelier project file.");
  if (file.version > VERSION) throw new Error("That project was saved by a newer Atelier. Update this one, then try again.");

  const text = await zip.file("handshake.json")?.async("string");
  const handshake: Handshake | null = text ? readHandshake(text) : null;
  const id = newId();
  const clean = normalizeProject({ ...detached(file.project, Boolean(handshake)), id }, newId);
  const ids = new Map(clean.slots.map((s) => [s.id, newId()]));
  const project: SpriteProject = {
    ...clean,
    name: freeName(String(clean.name)),
    slots: clean.slots.map((s) => ({ ...s, id: ids.get(s.id)! })),
    // Upgrade lines name sprites by id, so they follow the new ones.
    ...(clean.upgrades ? { upgrades: clean.upgrades.map((line) => ({ ...line, looks: line.looks.flatMap((l) => (ids.has(l.slot) ? [{ ...l, slot: ids.get(l.slot)!, ...(l.madeFrom ? { madeFrom: Object.fromEntries(Object.entries(l.madeFrom).flatMap(([id, print]) => (ids.has(id) ? [[ids.get(id)!, print]] : []))) } : {}) }] : [])) })) } : {}),
    ...(clean.guided ? { guided: copyRun(clean.guided, ids) } : {}),
  };

  const names = new Set(project.slots.map((s) => s.name));
  for (const { slot, file: path, preview } of file.art) {
    const bytes = names.has(slot) ? await zip.file(path)?.async("arraybuffer") : undefined;
    if (!bytes) continue;
    await saveGameArt(id, slot, await rehome(bytes, id));
    // Saving never reports a full disk, so look.
    if (!(await loadGameArt(id, slot))) throw new Error("There isn't enough space to save that project.");
    const pixels = preview && (await zip.file(preview.file)?.async("uint8array"));
    if (preview && pixels?.length === preview.width * preview.height * 4) await saveGamePreview(id, slot, { width: preview.width, height: preview.height, data: new Uint8ClampedArray(pixels) });
  }
  if (handshake) await saveHandshake(id, handshake);
  saveProject(project);
  guideFromFile(id, file.guide);
  return project;
}

export async function duplicateProject(projectId: string): Promise<SpriteProject> {
  return projectFromFile(await projectToFile(projectId));
}

export async function downloadProject(projectId: string): Promise<void> {
  const blob = await projectToFile(projectId);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(getProject(projectId)?.name ?? "project").replace(/[\\/:*?"<>|]+/g, "-")}${PROJECT_FILE_EXT}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function renameProject(projectId: string, name: string): void {
  const clean = name.trim();
  const project = getProject(projectId);
  if (!clean || !project || clean === project.name) return;
  saveProject({ ...project, name: clean });
  // The game store holds its own copy of the linked project.
  const game = useGame.getState();
  if (game.project?.id === projectId) void game.updateProject({ name: clean });
}

export async function deleteProject(projectId: string): Promise<void> {
  if (useGame.getState().project?.id === projectId) useGame.setState({ project: null, handshake: null, folder: null, folderWritable: false, heartbeatAt: null, connectionError: null });
  await removeProject(projectId);
}
