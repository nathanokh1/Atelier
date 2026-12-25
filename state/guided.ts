"use client";

// A project's guided run (core/game/guided.ts). It lives on the project, so it
// is saved the moment anything changes and comes back after a restart.

import { applyPick, buildSteps, markInterrupted, newRun, type GuidedRun, type GuidedTier, type ListItem, type UpgradeRow } from "@/core/game";
import { NEW_SIZE, hasPixels, pricer, spriteFor } from "./guided-plan";
import { getProject, newId, saveProject } from "./projects";
import { guidedItem, removeFromInbox } from "./review-inbox";
import { createStudioSprite } from "./studio";
import { createLine, lineOf, readUpgrades } from "./upgrades";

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

/**
 * Start: picks become upgrade lines, and the lines become the list. Art that is
 * already drawn stays. `cents` prices a step; without it, today's AI prices.
 */
export async function startRun(projectId: string, cents?: (item: ListItem, tier: GuidedTier, row: UpgradeRow) => number): Promise<GuidedRun | undefined> {
  const run = peekRun(projectId);
  if (!run?.picks.length) return run;
  const lines = new Map<string, string>();
  for (const pick of run.picks) {
    const project = getProject(projectId);
    const idea = run.ideas.find((i) => i.id === pick.idea)!;
    if (!project || pick.noArt === "park") continue;
    let slot = spriteFor(project, run, pick);
    if (!slot) {
      if (pick.noArt !== "draw") continue;
      // Nothing to draw T1 on yet, so it gets an empty sprite.
      slot = createStudioSprite({ name: idea.sprite, width: NEW_SIZE, height: NEW_SIZE, category: "Effect", projectId }).slot;
      const { name } = slot;
      changeRun(projectId, (r) => ({ ...r, ideas: r.ideas.map((i) => (i.id === idea.id ? { ...i, sprite: name } : i)) }));
    }
    const line = lineOf(getProject(projectId), slot.id) ?? (await createLine(projectId, { slotId: slot.id, name: idea.name, group: idea.group, drivenBy: pick.drivenBy, max: pick.max }));
    if (line) lines.set(pick.idea, line.id);
  }
  const project = getProject(projectId);
  if (!project) return undefined;
  const upgrades = (project.upgrades ?? []).map((line) => {
    const pick = run.picks.find((p) => lines.get(p.idea) === line.id);
    return pick ? applyPick(line, pick) : line;
  });
  saveProject({ ...project, upgrades });
  const view = await readUpgrades(projectId);
  if (!view) return undefined;
  const items = run.picks.map((pick): ListItem => ({ pick, line: view.project.upgrades?.find((l) => l.id === lines.get(pick.idea)) }));
  return changeRun(projectId, (now) => ({ ...now, stage: "steps", steps: buildSteps(now, items, { has: hasPixels(view), cents: cents ?? pricer(view), makeId: newId }) }));
}
