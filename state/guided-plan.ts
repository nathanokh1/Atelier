"use client";

// What a guided run would make and cost, before anything is drawn. Prices come
// from the same code as every other AI drawing (state/redraw.ts).

import { activeProviders } from "@/components/home/ai-settings";
import { applyPick, buildSteps, findLook, slotSpec, trunk, type GuidedPick, type GuidedRun, type GuidedStep, type GuidedTier, type ListItem, type SlotFrames, type UpgradeLine, type UpgradeLook, type UpgradeRow } from "@/core/game";
import { normalizeSlot } from "@/core/project/model";
import { getProject, newId, type SpriteProject, type SpriteSlot } from "./projects";
import { guessCents, startingPrompt, type RedrawAsk } from "./redraw";
import { lineOf, readUpgrades, type UpgradeView } from "./upgrades";

/** The size of a sprite nobody has drawn yet. */
export const NEW_SIZE = 16;

export const spriteFor = (project: SpriteProject, run: Pick<GuidedRun, "ideas">, pick: Pick<GuidedPick, "idea">): SpriteSlot | undefined => {
  const name = run.ideas.find((i) => i.id === pick.idea)?.sprite;
  return project.slots.find((s) => s.name === name && !s.archived);
};

/** Pixels, not a drawing the game's code makes. */
export const hasPixels = (view: UpgradeView) => (look: UpgradeLook): boolean => {
  const slot = view.project.slots.find((s) => s.id === look.slot);
  return Boolean(slot && !slot.archived && view.facts.has(slot.id) && slotSpec(slot).type !== "code");
};

/** Ask for only the thing to add: one see-through picture the size of the sprite, laid over every frame. */
export function pieceAsk(view: UpgradeView, slot: SpriteSlot, art: SlotFrames, look: string): RedrawAsk {
  const one = { images: art.images.slice(0, 1), durations: art.durations.slice(0, 1) };
  return {
    projectId: view.project.id, slot: { ...slot, width: one.images[0].width, height: one.images[0].height }, art: one, handshake: view.handshake, prompt: startingPrompt(slot, art, view.handshake), frames: 1, upgrade: { method: "add-on", madeFrom: {} }, source: "Add-on",
    note: `Draw only what is added on top: ${look}. Leave out the sprite itself. Every pixel that isn't part of the addition stays see-through, and the addition sits where it belongs over the sprite given.`,
  };
}

/** About what one step costs, in cents. Recolor, by hand and putting a sprite you have on top are free. */
export function pricer(view: UpgradeView): (item: ListItem, tier: GuidedTier, row: UpgradeRow) => number {
  const provider = activeProviders()[0] ?? "anthropic";
  return ({ line, pick }, tier, row) => {
    if (!line || tier.method === "recolor" || tier.method === "hand" || (tier.method === "add-on" && tier.extra)) return 0;
    const root = findLook(line, { ...row, tier: trunk(line)[0] });
    const slot = view.project.slots.find((s) => s.id === root?.slot) ?? normalizeSlot({ name: pick.idea, category: "Effect", width: NEW_SIZE, height: NEW_SIZE }, newId);
    const art = (root && view.arts.get(root.slot)) ?? null;
    if (art && tier.method === "add-on") return guessCents(pieceAsk(view, slot, art, tier.look), provider);
    const size = art ? { width: art.images[0].width, height: art.images[0].height } : {};
    const ask: RedrawAsk = { projectId: view.project.id, slot: { ...slot, ...size }, art, handshake: view.handshake, prompt: startingPrompt(slot, art, view.handshake), note: tier.look, frames: art?.images.length ?? 1, upgrade: { method: "ai", madeFrom: {} }, source: "Upgrade" };
    return guessCents(ask, provider);
  };
}

/** The line a pick would become. Nothing is stored. */
function draftLine(project: SpriteProject, run: GuidedRun, pick: GuidedPick): UpgradeLine | undefined {
  if (pick.noArt === "park") return undefined;
  const slot = spriteFor(project, run, pick);
  const line = (slot && lineOf(project, slot.id)) ?? {
    id: `draft-${pick.idea}`, name: pick.idea, drivenBy: pick.drivenBy, tiers: [{ id: "t1", name: "Base", parent: null, from: 0 }], rows: [{ animation: "default" }], skins: [], looks: slot ? [{ slot: slot.id, tier: "t1", animation: "default" }] : [],
  };
  return applyPick(line, pick);
}

/** The project with every sprite's art, for planning. */
export async function readForPlan(projectId: string): Promise<UpgradeView | null> {
  const ids = getProject(projectId)?.slots.map((s) => s.id);
  return ids ? readUpgrades(projectId, ids) : null;
}

/** The list as Start would make it now. */
export function previewSteps(view: UpgradeView, run: GuidedRun): GuidedStep[] {
  let n = 0;
  return buildSteps(run, run.picks.map((pick) => ({ pick, line: draftLine(view.project, run, pick) })), { has: hasPixels(view), cents: pricer(view), makeId: () => `draft${n++}` });
}
