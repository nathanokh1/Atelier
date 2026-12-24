import { codedFrames, withPending, type HandshakeSprite, type SlotFrames } from "@/core/game";
import { codedThumb } from "@/components/game/thumbs";
import { gameArtSnapshot, openGameDocs, previewOf } from "./editor-store";
import { loadGamePreview, saveGamePreview, type GamePreview } from "./persistence";
import type { SpriteSlot } from "./projects";

function fromPreview(p: GamePreview): SlotFrames {
  const { width, height } = p;
  const frames = p.frames ?? [{ data: p.data, durationMs: 100 }];
  return { images: frames.map((f) => ({ width, height, data: f.data })), durations: frames.map((f) => f.durationMs) };
}

async function drawnFrames(projectId: string, name: string): Promise<SlotFrames | null> {
  const open = openGameDocs().find((d) => d.projectId === projectId && d.slot === name);
  if (open) {
    const frames = open.engine.graph.getFrames();
    try {
      return { images: frames.map((f) => open.engine.readFramePixels(f.id)), durations: frames.map((f) => f.durationMs) };
    } catch {
      // Not readable just now: use the saved copy.
    }
  }
  const saved = await loadGamePreview(projectId, name);
  if (!saved || saved.frames) return saved ? fromPreview(saved) : null;
  // Saved before previews held every frame, or a big sprite: read the art itself.
  try {
    const graph = (await gameArtSnapshot(projectId, name))?.graph;
    const fresh = graph && previewOf(graph);
    if (fresh?.frames) {
      await saveGamePreview(projectId, name, fresh);
      return fromPreview(fresh);
    }
  } catch {
    // Unreadable art still has its first frame.
  }
  return fromPreview(saved);
}

/**
 * Every frame of a sprite as the Library shows it, open or closed: Atelier's
 * art, else the game's coded pixels, with anything kept on Review on top.
 * Null when nothing is drawn. `drawn` says whether Atelier holds art to export.
 */
export async function loadSlotFrames(projectId: string, slot: SpriteSlot, coded: HandshakeSprite[], projectPalette: string[]): Promise<{ art: SlotFrames | null; drawn: boolean }> {
  const mine = await drawnFrames(projectId, slot.name);
  let base = mine;
  if (!base && !slot.grid?.some((row) => row.some((i) => i >= 0))) {
    const source = coded.find((s) => s.name === slot.name);
    const frames = source ? codedFrames(source) : [];
    const thumb = frames.length ? null : codedThumb(source, coded);
    if (frames.length) base = { images: frames.map((f) => f.image), durations: frames.map((f) => f.durationMs) };
    else if (thumb) base = { images: [thumb], durations: [100] };
  }
  return { art: withPending(base, slot, projectPalette), drawn: Boolean(mine || slot.pendingGrid || slot.pendingFrames?.length) };
}
