"use client";

// A project's guided run (core/game/guided.ts). It lives on the project, so it
// is saved the moment anything changes and comes back after a restart.

import { applyPick, buildSteps, editPick, findLook, isStale, markInterrupted, newRun, rowLabel, unparkSteps, withRedraws, type GuidedPick, type GuidedRun, type GuidedTier, type ListItem, type UpgradeRow } from "@/core/game";
import { NEW_SIZE, hasPixels, pricer, spriteFor } from "./guided-plan";
import { getProject, newId, saveProject } from "./projects";
import { guidedItem, removeFromInbox } from "./review-inbox";
import { createStudioSprite } from "./studio";
import { createLine, editLine, keepLook, lineOf, readUpgrades } from "./upgrades";

/** Runs with a drawing under way in this window. Anything else marked as drawing never came back. */
const live = new Set<string>();
export const drawingHere = (projectId: string, on: boolean): void => void (on ? live.add(projectId) : live.delete(projectId));

/** The run as it is stored. */
export const peekRun = (projectId: string): GuidedRun | undefined => getProject(projectId)?.guided;

/** Open the run to work on it. A drawing cut off by closing Atelier is marked as unfinished. */
export function openRun(projectId: string): GuidedRun | undefined {
  const run = peekRun(projectId);
  return run?.drawing && !live.has(projectId) ? changeRun(projectId, markInterrupted) : run;
}

/** Every change goes through here, and is saved before anything else happens. */
export function changeRun(projectId: string, fn: (run: GuidedRun) => GuidedRun): GuidedRun | undefined {
  const project = getProject(projectId);
  if (!project) return undefined;
  const run = fn(project.guided ?? newRun(newId(), new Date().toISOString()));
  if (run !== project.guided) saveProject({ ...project, guided: run });
  return run;
}

export function removeRun(projectId: string): void {
  const project = getProject(projectId);
  if (!project?.guided) return;
  for (const step of project.guided.steps) { const item = guidedItem(projectId, step.id); if (item) removeFromInbox(item.id); }
  const { guided: _, ...rest } = project;
  saveProject(rest);
}

/** The upgrade line for a pick, made if there is none, with the pick's tiers. */
async function lineFor(projectId: string, pick: GuidedPick): Promise<string | undefined> {
  const project = getProject(projectId), run = project?.guided;
  const idea = run?.ideas.find((i) => i.id === pick.idea);
  if (!project || !run || !idea) return undefined;
  let slot = spriteFor(project, run, pick);
  if (!slot) {
    if (pick.noArt !== "draw") return undefined;
    // Nothing to draw T1 on yet, so it gets an empty sprite.
    slot = createStudioSprite({ name: idea.sprite, width: NEW_SIZE, height: NEW_SIZE, category: "Effect", projectId }).slot;
    const { name } = slot;
    changeRun(projectId, (r) => ({ ...r, ideas: r.ideas.map((i) => (i.id === idea.id ? { ...i, sprite: name } : i)) }));
  }
  const line = lineOf(getProject(projectId), slot.id) ?? (await createLine(projectId, { slotId: slot.id, name: idea.name, group: idea.group, drivenBy: pick.drivenBy, max: pick.max }));
  if (line) editLine(projectId, line.id, (l) => applyPick(l, pick));
  return line?.id;
}

/** A parked idea joins the list: its sprite has art now, or the user wants T1 drawn. */
export async function unpark(projectId: string, idea: string, draw = false): Promise<void> {
  if (draw) changeRun(projectId, (r) => editPick(r, idea, { noArt: "draw" }));
  const pick = peekRun(projectId)?.picks.find((p) => p.idea === idea);
  const id = pick && (await lineFor(projectId, pick));
  const view = id ? await readUpgrades(projectId) : null;
  const line = view?.project.upgrades?.find((l) => l.id === id);
  if (!pick || !view || !line) return;
  changeRun(projectId, (r) => unparkSteps(r, idea, buildSteps(r, [{ pick, line }], { has: hasPixels(view), cents: pricer(view), makeId: newId })));
}

const syncing = new Set<string>();
/**
 * Bring the list up to date with the project: parked ideas whose sprite now has
 * art come back, and looks made from art that changed are offered as "Redraw?".
 * Nothing is drawn.
 */
export async function syncRun(projectId: string): Promise<void> {
  if (peekRun(projectId)?.stage !== "steps" || syncing.has(projectId)) return;
  syncing.add(projectId);
  try {
    const run = peekRun(projectId)!, project = getProject(projectId)!;
    const parked = run.picks.flatMap((p) => { const slot = run.steps.some((s) => s.idea === p.idea && s.state === "parked") && spriteFor(project, run, p); return slot ? [{ idea: p.idea, slot: slot.id }] : []; });
    let view = await readUpgrades(projectId, parked.map((p) => p.slot));
    if (!view) return;
    const back = parked.filter((p) => hasPixels(view!)({ slot: p.slot, tier: "t1", animation: "default" }));
    for (const p of back) await unpark(projectId, p.idea);
    if (back.length) view = await readUpgrades(projectId);
    if (!view) return;
    const now = view, price = pricer(now);
    const stale = (now.project.upgrades ?? []).flatMap((line) => line.looks.filter((l) => !l.skin && isStale(l, now.facts)).flatMap((look) => {
      const row = { animation: look.animation, ...(look.state ? { state: look.state } : {}) };
      const step = run.steps.findLast((s) => s.line === line.id && s.tier === look.tier && rowLabel(s.row) === rowLabel(row));
      const pick = step && run.picks.find((p) => p.idea === step.idea), tier = pick?.tiers[step!.depth - 1];
      return pick && tier ? [{ line: line.id, tier: look.tier, row, cents: price({ line, pick }, { ...tier, method: step!.method }, row) }] : [];
    }));
    changeRun(projectId, (r) => withRedraws(r, stale, newId));
  } finally {
    syncing.delete(projectId);
  }
}

/** "Keep as they are": the looks stop being out of date, and the "Redraw?" steps go. */
export async function keepAsTheyAre(projectId: string): Promise<void> {
  const view = await readUpgrades(projectId);
  for (const step of peekRun(projectId)?.steps.filter((s) => s.optional) ?? []) {
    const line = view?.project.upgrades?.find((l) => l.id === step.line), look = line && findLook(line, { ...step.row, tier: step.tier });
    if (view && line && look) keepLook(projectId, view, line, look);
  }
  changeRun(projectId, (r) => ({ ...r, steps: r.steps.filter((s) => !s.optional) }));
}

/**
 * Start: picks become upgrade lines, and the lines become the list. Art that is
 * already drawn stays. `cents` prices a step; without it, today's AI prices.
 */
export async function startRun(projectId: string, cents?: (item: ListItem, tier: GuidedTier, row: UpgradeRow) => number): Promise<GuidedRun | undefined> {
  const run = peekRun(projectId);
  if (!run?.picks.length) return run;
  const lines = new Map<string, string>();
  for (const pick of run.picks) {
    const line = pick.noArt === "park" ? undefined : await lineFor(projectId, pick);
    if (line) lines.set(pick.idea, line);
  }
  const view = await readUpgrades(projectId);
  if (!view) return undefined;
  const items = run.picks.map((pick): ListItem => ({ pick, line: view.project.upgrades?.find((l) => l.id === lines.get(pick.idea)) }));
  return changeRun(projectId, (now) => ({ ...now, stage: "steps", steps: buildSteps(now, items, { has: hasPixels(view), cents: cents ?? pricer(view), makeId: newId }) }));
}
