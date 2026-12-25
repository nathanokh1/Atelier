"use client";

// One step of a guided run: make it, then keep it, fix it by hand or skip it.
// Making reuses the same recolor, add-on, redraw and Keep as the rest of the
// app. Every change is saved on the run before and after a drawing.

import { rowsToGrid } from "@/components/home/ai-draw";
import { activeProviders, capStatus, loadAi } from "@/components/home/ai-settings";
import {
  addOn, builtOn, endDrawing, findLook, flatten, gridImage, madeFromNow, settle, startDrawing, swapsFor, tierOf,
  type GuidedRun, type GuidedStep, type SlotFrames, type UpgradeLine, type UpgradeLook,
} from "@/core/game";
import { changeRun, drawingHere, peekRun } from "./guided";
import { hasPixels, pieceAsk } from "./guided-plan";
import { getProject } from "./projects";
import { drawOnly, guessCents, redraw, type RedrawAsk } from "./redraw";
import { guidedItem, keepInLibrary, removeFromInbox } from "./review-inbox";
import { copyLooks, dropEmptyLook, keepLook, lookAsks, readUpgrades, sendLooks, type LookJob, type UpgradeView } from "./upgrades";

interface Place {
  run: GuidedRun;
  step: GuidedStep;
  view: UpgradeView;
  line: UpgradeLine;
  /** The art it is made from. Null for a first drawing. */
  job: LookJob | null;
}

async function place(projectId: string, stepId: string): Promise<Place | null> {
  const run = peekRun(projectId), step = run?.steps.find((s) => s.id === stepId);
  if (!run || !step?.line) return null;
  const extra = tierOf(run, step)?.extra;
  const view = await readUpgrades(projectId, extra ? [extra] : []);
  const line = view?.project.upgrades?.find((l) => l.id === step.line);
  if (!view || !line) return null;
  const from = builtOn(line, run.steps, step, hasPixels(view));
  const source = from ? findLook(line, { ...step.row, tier: from }) : undefined;
  const slot = source && view.project.slots.find((s) => s.id === source.slot);
  const job = source && slot ? { key: { ...step.row, tier: step.tier }, row: step.row, source, from: slot, art: view.arts.get(slot.id)!, madeFrom: madeFromNow(source, view.facts) } : null;
  return { run, step, view, line, job };
}

/** The look this step makes, when it already has art. */
const drawnLook = ({ line, step, view }: Place): UpgradeLook | undefined => { const look = findLook(line, { ...step.row, tier: step.tier }); return look && hasPixels(view)(look) ? look : undefined; };

/** What the AI is asked for this step, or null when it is free. `save` makes the sprite it goes on. */
function askFor(projectId: string, { run, step, view, line, job }: Place, note: string, save: boolean): RedrawAsk | null {
  const tier = tierOf(run, step);
  if (!tier || step.method === "recolor" || step.method === "hand" || (step.method === "add-on" && tier.extra)) return null;
  const look = [tier.look, ...step.notes, note.trim()].filter(Boolean).join(". ");
  if (step.depth === 1) {
    const slot = view.project.slots.find((s) => s.id === findLook(line, { ...step.row, tier: step.tier })?.slot);
    return slot ? { projectId, slot, art: null, handshake: view.handshake, prompt: `${line.name}. ${look}`, note: "", frames: 1, source: "Guided upgrades", guided: step.id } : null;
  }
  if (!job) return null;
  if (step.method === "add-on") return pieceAsk(view, job.from, job.art, look);
  const [ask] = lookAsks(projectId, view, line, [job], look, save);
  return ask ? { ...ask, guided: step.id } : null;
}

/** What making this step now would cost, in cents. */
export async function stepPrice(projectId: string, stepId: string, note = ""): Promise<number> {
  const at = await place(projectId, stepId);
  const ask = at && askFor(projectId, at, note, false);
  return ask ? guessCents(ask, activeProviders()[0] ?? "anthropic") : 0;
}

/** Cents left under this month's cap. */
export const monthLeft = (): number => { const ai = loadAi(); return Math.max(0, ai.monthlyCap * 100 - ai.spentCents); };

export type Made = { ok: true } | { ok: false; why: "busy" | "key" | "limit" | "offline" | "failed"; error?: string };

/**
 * Make a step's drawing. It then waits for the user on this screen only. A
 * paid one never starts when this month's limit can't cover it.
 */
export async function makeStep(projectId: string, stepId: string, note = ""): Promise<Made> {
  const busy = () => Boolean(peekRun(projectId)?.drawing);
  if (busy()) return { ok: false, why: "busy" };
  const at = await place(projectId, stepId);
  if (!at) return { ok: false, why: "failed", error: "This step's upgrade line is gone. Skip it to go on." };
  // Another press may have started one while this read the art.
  if (busy()) return { ok: false, why: "busy" };
  const { step, line, job, view } = at;
  const price = askFor(projectId, at, note, false);
  const provider = activeProviders()[0];
  if (price) {
    if (!provider) return { ok: false, why: "key" };
    if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, why: "offline" };
    if (capStatus(loadAi()).blocked || guessCents(price, provider) > monthLeft()) return { ok: false, why: "limit" };
  }
  drawingHere(projectId, true);
  let cents = 0, error: string | undefined, lost = false;
  try {
    // Saved before anything is sent, so closing Atelier now can't lose track of it.
    changeRun(projectId, (r) => startDrawing(r, stepId, job?.source.tier ?? null, note));
    const ask = price && askFor(projectId, at, note, true);
    if (ask && provider && step.method === "add-on" && job && step.depth > 1) {
      const drawn = await drawOnly(ask, provider);
      cents = drawn.cents ?? 0;
      lost = drawn.cents === undefined;
      if (!drawn.frames || !drawn.palette) error = drawn.error ?? "Draft failed.";
      else error = putOn(projectId, line, job, stepId, { images: [gridImage(rowsToGrid(drawn.frames[0]), drawn.palette)], durations: [100] }, { x: 0, y: 0 });
    } else if (ask && provider) {
      const drawn = await redraw(ask, provider);
      cents = drawn.cents ?? 0;
      lost = drawn.cents === undefined;
      error = drawn.error;
    } else if (!job) error = "There is no art to start from yet.";
    else error = free(projectId, at, job, view);
  } catch (err) {
    error = (err as Error).message || "That didn't work.";
  } finally {
    changeRun(projectId, (r) => endDrawing(r, stepId, { ok: !error, cents, error, ...(lost ? { charged: "unknown" as const } : {}) }));
    drawingHere(projectId, false);
  }
  return error ? { ok: false, why: "failed", error } : { ok: true };
}

function putOn(projectId: string, line: UpgradeLine, job: LookJob, stepId: string, extra: SlotFrames, at: { x: number; y: number; behind?: boolean }): string | undefined {
  return sendLooks(projectId, line, [{ job, art: flatten(addOn(job.art, extra, at)) }], "add-on", stepId).error;
}

/** Recolor, or a sprite from the Library on top. */
function free(projectId: string, { run, step, view, line }: Place, job: LookJob, { arts }: UpgradeView): string | undefined {
  const pick = run.picks.find((p) => p.idea === step.idea)!;
  const tier = pick.tiers[step.depth - 1];
  if (step.method === "add-on") {
    const extra = tier.extra && arts.get(tier.extra);
    if (!extra) return "The sprite to put on it has no pixels, or is gone.";
    const base = job.art.images[0], top = extra.images[0];
    return putOn(projectId, line, job, step.id, extra, tier.at ?? { x: Math.round((base.width - top.width) / 2), y: Math.round((base.height - top.height) / 2) });
  }
  const art = flatten(job.art);
  const swaps = swapsFor(pick.tiers, step.depth, art.palette, view.handshake?.palette.colors ?? view.project.palette);
  return sendLooks(projectId, line, [{ job, art: { ...art, palette: art.palette.map((c) => swaps[c] ?? c) } }], "recolor", step.id).error;
}

/** The colors a Recolor step starts from, and what each becomes. */
export async function stepColors(projectId: string, stepId: string): Promise<{ from: string[]; swaps: Record<string, string>; palette: string[] } | null> {
  const at = await place(projectId, stepId);
  if (!at?.job) return null;
  const from = flatten(at.job.art).palette;
  const palette = at.view.handshake?.palette.colors ?? at.view.project.palette;
  return { from, palette, swaps: swapsFor(at.run.picks.find((p) => p.idea === at.step.idea)!.tiers, at.step.depth, from, palette) };
}

/** Keep: the same as Keep on Review. */
export function keepStep(projectId: string, stepId: string): string | undefined {
  const item = guidedItem(projectId, stepId);
  if (!item) return "That drawing is gone. Make it again.";
  const { error } = keepInLibrary(item);
  if (error) return error;
  removeFromInbox(item.id);
  changeRun(projectId, (r) => settle(r, stepId, "kept"));
}

export async function skipStep(projectId: string, stepId: string): Promise<void> {
  const at = await place(projectId, stepId);
  const item = guidedItem(projectId, stepId);
  if (item) removeFromInbox(item.id);
  // Skipping a "Redraw?" keeps the look that is there.
  const had = at && drawnLook(at);
  if (at && had) keepLook(projectId, at.view, at.line, had);
  changeRun(projectId, (r) => settle(r, stepId, "skipped"));
  if (at && at.step.depth > 1) dropEmptyLook(projectId, at.view, at.line, { ...at.step.row, tier: at.step.tier });
}

/** The drawing as it is, or a copy of the tier before, put on the sprite to draw on. Returns the sprite's name. */
export async function fixStep(projectId: string, stepId: string): Promise<{ sprite?: string; error?: string }> {
  const at = await place(projectId, stepId);
  if (!at) return { error: "This step's upgrade line is gone." };
  const item = guidedItem(projectId, stepId);
  const had = drawnLook(at);
  let sprite: string | undefined;
  if (!item && had) {
    // Already drawn: open it as it is, never a copy over it.
    keepLook(projectId, at.view, at.line, had);
    sprite = at.view.project.slots.find((s) => s.id === had.slot)?.name;
  } else if (item) {
    const kept = keepInLibrary(item);
    if (kept.error) return { error: kept.error };
    removeFromInbox(item.id);
    sprite = kept.name;
  } else if (at.job) [sprite] = copyLooks(projectId, at.line, [at.job]);
  else sprite = getProject(projectId)?.slots.find((s) => s.id === findLook(at.line, { ...at.step.row, tier: at.step.tier })?.slot)?.name;
  if (!sprite) return { error: "There is no art to start from yet." };
  changeRun(projectId, (r) => settle(r, stepId, "fixed"));
  return { sprite };
}

/** The step a sprite belongs to while its run is open, for the way back from the Sprite editor. */
export function stepForSprite(projectId: string, sprite: string): { label: string } | null {
  const project = getProject(projectId), run = project?.guided;
  const slot = project?.slots.find((s) => s.name === sprite);
  if (!run || !slot || run.stage !== "steps") return null;
  const step = run.steps.find((s) => s.state === "fixed" && findLook(project!.upgrades?.find((l) => l.id === s.line) ?? { looks: [] } as unknown as UpgradeLine, { ...s.row, tier: s.tier })?.slot === slot.id);
  return step ? { label: `${run.ideas.find((i) => i.id === step.idea)?.name} T${step.depth}` } : null;
}
