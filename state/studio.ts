"use client";

// Sprite Studio helpers (NOK-391): where sprites live and how one opens.
// A sprite is always a slot in a project; sprites with no project go in the
// built-in Sandbox project.

import type { Palette } from "@/core";
import { gamePalette } from "./game-store";
import { useEditor } from "./editor-store";
import { loadGameArt } from "./persistence";
import {
  addSlot,
  ensureProjectsMigrated,
  getProject,
  loadHandshake,
  newId,
  saveProject,
  type SpriteProject,
  type SpriteSlot,
} from "./projects";
import { slotSpec, type HandshakeSprite } from "@/core/game";

export const SANDBOX_ID = "sandbox";

/** The project for sprites that belong to no game. Created the first time it's needed. */
export function ensureSandbox(): SpriteProject {
  const existing = getProject(SANDBOX_ID);
  if (existing) return existing;
  const sandbox: SpriteProject = { id: SANDBOX_ID, name: "Sandbox", blurb: "Sprites that belong to no game yet", brief: "", palette: [], game: null, slots: [] };
  saveProject(sandbox);
  return sandbox;
}

export function studioPath(projectId: string, page?: "library" | "plan" | "export" | "review" | "sprite", sprite?: string): string {
  const base = `/studio/${encodeURIComponent(projectId)}`;
  if (!page) return base;
  if (page === "sprite" && sprite) return `${base}/sprite/${encodeURIComponent(sprite)}`;
  return `${base}/${page}`;
}

/** A name not used yet in the project: "sprite", "sprite-2", ... */
export function uniqueSlotName(project: SpriteProject, wanted: string): string {
  const base = wanted.trim() || "sprite";
  const taken = new Set(project.slots.map((s) => s.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * Add a new sprite to a project (Sandbox when none is given) and return where
 * to open it. Used by Home's New Sprite (Blank, From image).
 */
export function createStudioSprite(input: {
  name: string;
  width: number;
  height: number;
  category?: string;
  projectId?: string;
  palette?: string[];
  grid?: number[][];
}): { projectId: string; slot: SpriteSlot } {
  const project = (input.projectId && getProject(input.projectId)) || ensureSandbox();
  const slot = addSlot(project.id, {
    name: uniqueSlotName(project, input.name),
    category: input.category || "Item",
    width: Math.max(1, Math.round(input.width)),
    height: Math.max(1, Math.round(input.height)),
    palette: input.palette?.length ? input.palette : undefined,
    grid: input.grid?.length ? input.grid : undefined,
    status: "in-progress",
  });
  if (input.palette?.length && !project.palette.length) saveProject({ ...getProject(project.id)!, palette: input.palette });
  return { projectId: project.id, slot };
}

function hexPalette(project: SpriteProject, slot: SpriteSlot): Palette | null {
  const colors = slot.palette?.length ? slot.palette : project.palette;
  if (!colors.length) return null;
  return { id: `project-${project.id}`, name: project.name, colors: [...colors], ramps: [] };
}

/**
 * Open a slot's sprite in the editor: its open tab, else its saved art, else a
 * new document from the game's coded pixels or the slot's planned pixels.
 * The editor must be attached (useEditor ready). Returns the tab id, or null
 * for Code only sprites and unknown names.
 */
export async function openStudioSprite(projectId: string, name: string): Promise<string | null> {
  await ensureProjectsMigrated();
  const project = getProject(projectId);
  const slot = project?.slots.find((s) => s.name === name);
  if (!project || !slot) return null;
  const spec = slotSpec(slot);
  if (spec.type === "code") return null;
  const handshake = project.game ? await loadHandshake(projectId) : null;
  const palette = handshake ? gamePalette(project, handshake) : hexPalette(project, slot);
  const coded: HandshakeSprite | undefined = handshake?.sprites.find((s) => s.name === name);
  const editor = useEditor.getState();
  const wasOpen = editor.docs.some((d) => d.projectId === projectId && d.slot === name);
  const hadArt = wasOpen || Boolean(await loadGameArt(projectId, name));
  const docId = await editor.openGameSlot({ projectId, slot: name, spec, palette, coded, allCoded: handshake?.sprites ?? [] });
  // A planned or AI-drafted slot carries palette-index pixels: start from them.
  // Pixels kept on the Review page go onto the sprite the next time it opens, as one undo step.
  if (slot.grid?.length && palette && (slot.pendingGrid || (!hadArt && !coded && slot.plan !== "replace-empty"))) {
    useEditor.getState().engine?.applyIndexGrid(slot.palette?.length && slot.pendingGrid ? slot.palette : palette.colors, slot.grid);
  }
  const fresh = getProject(projectId);
  if (fresh) {
    saveProject({
      ...fresh,
      slots: fresh.slots.map((s) =>
        s.id === slot.id
          ? {
              ...s,
              docId,
              pendingGrid: undefined,
              status: s.status === "in-game-code" || s.status === "planned" ? "in-progress" : s.status,
              plan: s.plan === "keep" ? "replace-pixels" : s.plan,
            }
          : s,
      ),
    });
  }
  return docId;
}

export { newId };
