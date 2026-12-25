"use client";

// A project's guided run (core/game/guided.ts). It lives on the project, so it
// is saved the moment anything changes and comes back after a restart.

import { applyPick, buildSteps, markInterrupted, newRun, type GuidedPick, type GuidedRun, type GuidedTier, type ListItem, type UpgradeRow } from "@/core/game";
import { getProject, newId, saveProject, type SpriteProject } from "./projects";
import { createLine, hasLook, lineOf, readUpgrades } from "./upgrades";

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
  const { guided: _, ...rest } = project;
  saveProject(rest);
}

const spriteOf = (project: SpriteProject, run: GuidedRun, pick: GuidedPick) => {
  const name = run.ideas.find((i) => i.id === pick.idea)?.sprite;
  return project.slots.find((s) => s.name === name && !s.archived);
};

/** Start: picks become upgrade lines, and the lines become the list. */
export async function startRun(projectId: string, cents: (item: ListItem, tier: GuidedTier, row: UpgradeRow) => number): Promise<GuidedRun | undefined> {
  const run = peekRun(projectId);
  if (!run?.picks.length) return run;
  const lines = new Map<string, string>();
  for (const pick of run.picks) {
    const project = getProject(projectId);
    const slot = project && spriteOf(project, run, pick);
    const idea = run.ideas.find((i) => i.id === pick.idea)!;
    if (!slot || pick.noArt === "park") continue;
    const line = lineOf(project, slot.id) ?? (await createLine(projectId, { slotId: slot.id, name: idea.name, group: idea.group, drivenBy: pick.drivenBy, max: pick.max }));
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
  return changeRun(projectId, (now) => ({ ...now, stage: "steps", steps: buildSteps(now, items, { has: hasLook(view), cents, makeId: newId }) }));
}
