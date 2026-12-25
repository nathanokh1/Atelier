"use client";

// A project's upgrade lines (core/game/upgrades.ts), stored on the project.
// Every look's art is a sprite in that project, so making a tier means making
// sprites and putting drawings on Review, like everything else.

import {
  STARTER_RULES, addTier, compositeFrame, findLook, flatten, fnv1a, lookName, madeFromNow, removeTier, resolveLook, slotSpec, sourceOf, tierAndBelow, tierLabel,
  type FlatFrames, type Handshake, type LookFacts, type LookKey, type LookMethod, type SlotFrames, type SlotSpec, type UpgradeLine, type UpgradeLook, type UpgradeRow,
} from "@/core/game";
import { readPixelImage } from "@/core/tools/pixel-draw-tool";
import { gameArtSnapshot } from "./editor-store";
import { loadGuide, setSection } from "./guides";
import { getProject, loadHandshake, newId, saveProject, type SpriteProject, type SpriteSlot } from "./projects";
import { startingPrompt, type RedrawAsk } from "./redraw";
import { addToInbox } from "./review-inbox";
import { loadSlotFrames } from "./slot-frames";
import { uniqueSlotName } from "./studio";

/** Everything the upgrade screens show, read in one go. */
export interface UpgradeView {
  project: SpriteProject;
  handshake: Handshake | null;
  /** Sprite id to art. Sprites with none are left out. */
  arts: Map<string, SlotFrames>;
  facts: Map<string, LookFacts>;
}

const factsOf = (art: SlotFrames): LookFacts => ({
  print: fnv1a(`${art.durations.join()}|${art.images.map((i) => `${i.width}x${i.height}:${i.data.join()}`).join("|")}`),
  width: art.images[0].width,
  height: art.images[0].height,
  frames: art.images.length,
});

/** Drawn, or drawn by the game's own code. */
export const hasLook = (view: Pick<UpgradeView, "project" | "facts">) => (look: UpgradeLook): boolean => {
  const slot = view.project.slots.find((s) => s.id === look.slot);
  return Boolean(slot && !slot.archived && (view.facts.has(slot.id) || (slotSpec(slot).type === "code" && look.tier === "t1")));
};

/** `also`: sprites to read that no line uses yet. */
export async function readUpgrades(projectId: string, also: string[] = []): Promise<UpgradeView | null> {
  const project = getProject(projectId);
  if (!project) return null;
  const handshake = project.game ? await loadHandshake(projectId) : null;
  const colors = handshake?.palette.colors ?? project.palette;
  const wanted = new Set([...also, ...(project.upgrades ?? []).flatMap((l) => l.looks.map((k) => k.slot))]);
  const arts = new Map<string, SlotFrames>();
  await Promise.all(project.slots.filter((s) => wanted.has(s.id) && !s.archived).map(async (slot) => {
    const { art } = await loadSlotFrames(projectId, slot, handshake?.sprites ?? [], colors);
    if (art) arts.set(slot.id, art);
  }));
  return { project, handshake, arts, facts: new Map([...arts].map(([id, art]) => [id, factsOf(art)])) };
}

function change(projectId: string, fn: (project: SpriteProject) => SpriteProject): void {
  const project = getProject(projectId);
  if (project) saveProject(fn(project));
}

export function editLine(projectId: string, lineId: string, fn: (line: UpgradeLine) => UpgradeLine): void {
  change(projectId, (p) => ({ ...p, upgrades: (p.upgrades ?? []).map((l) => (l.id === lineId ? fn(l) : l)) }));
}

/** The line this sprite belongs to, as any of its looks. */
export function lineOf(project: SpriteProject | undefined, slotId: string): UpgradeLine | undefined {
  return project?.upgrades?.find((l) => l.looks.some((k) => k.slot === slotId));
}

/** Level steps drawn as layers in the Sequences view, each as finished frames. */
async function oldSteps(projectId: string, slot: SpriteSlot): Promise<{ id: string; name: string; parent: string | null; art: SlotFrames }[]> {
  const graph = (await gameArtSnapshot(projectId, slot.name).catch(() => null))?.graph;
  const steps = graph?.getSequences().find((s) => s.kind === "upgrade")?.steps ?? [];
  if (!graph || steps.length < 2) return [];
  const frames = graph.getFrames();
  return steps.map((s) => ({ id: s.id, name: s.name, parent: s.parentId ?? null, art: { images: frames.map((f) => compositeFrame(graph, f.id, readPixelImage, s.layerIds)), durations: frames.map((f) => f.durationMs) } }));
}

export interface NewLine {
  slotId: string;
  name: string;
  group?: string;
  drivenBy: string;
  max?: number;
}

/** Make a sprite upgradable. Upgrade steps it already has come along as tiers. */
export async function createLine(projectId: string, input: NewLine): Promise<UpgradeLine | null> {
  const project = getProject(projectId);
  const slot = project?.slots.find((s) => s.id === input.slotId);
  if (!project || !slot || lineOf(project, slot.id)) return null;
  const steps = await oldSteps(projectId, slot);
  let line: UpgradeLine = {
    id: newId(), name: input.name.trim() || slot.name, ...(input.group?.trim() ? { group: input.group.trim() } : {}), drivenBy: input.drivenBy.trim() || "Level", ...(input.max ? { max: input.max } : {}),
    tiers: [{ id: "t1", name: steps[0]?.name ?? "Base", parent: null, from: 0 }], rows: [{ animation: "default" }], skins: [], looks: [{ slot: slot.id, tier: "t1", animation: "default" }],
  };
  const tierOf = new Map([[steps[0]?.id, "t1"]]);
  const drawn: { tier: string; art: SlotFrames }[] = [];
  for (const step of steps.slice(1)) {
    const next = addTier(line, tierOf.get(step.parent ?? steps[0].id) ?? "t1", step.name);
    if (!next) continue;
    line = next.line;
    tierOf.set(step.id, next.tier.id);
    drawn.push({ tier: next.tier.id, art: step.art });
  }
  const first = !project.upgrades?.length;
  change(projectId, (p) => ({ ...p, upgrades: [...(p.upgrades ?? []), line] }));
  for (const { tier, art } of drawn) {
    const made = ensureLook(projectId, line.id, { tier, animation: "default" }, "hand", slot);
    if (made) putFrames(projectId, made.id, flatten(art), {}, "hand");
  }
  const rules = loadGuide(projectId).sections.upgrades;
  if (first && !rules?.text.trim() && !rules?.locked) setSection(projectId, "upgrades", STARTER_RULES);
  return getProject(projectId)?.upgrades?.find((l) => l.id === line.id) ?? null;
}

/** The sprites stay in the Library. Only the line goes. */
export function deleteLine(projectId: string, lineId: string): void {
  change(projectId, (p) => ({ ...p, upgrades: (p.upgrades ?? []).filter((l) => l.id !== lineId) }));
}

const archive = (project: SpriteProject, ids: string[]): SpriteSlot[] => project.slots.map((s) => (ids.includes(s.id) ? { ...s, archived: true } : s));

/** Remove a tier and what grows from it. Its drawings are archived, so they can come back. */
export function deleteTier(projectId: string, lineId: string, tier: string): void {
  change(projectId, (p) => {
    const line = p.upgrades?.find((l) => l.id === lineId);
    if (!line || line.tiers[0].id === tier) return p;
    const gone = tierAndBelow(line, tier);
    return { ...p, slots: archive(p, line.looks.filter((l) => gone.includes(l.tier)).map((l) => l.slot)), upgrades: p.upgrades!.map((l) => (l.id === lineId ? removeTier(l, tier) : l)) };
  });
}

export function deleteSkin(projectId: string, lineId: string, skin: string): void {
  change(projectId, (p) => {
    const line = p.upgrades?.find((l) => l.id === lineId);
    if (!line) return p;
    return { ...p, slots: archive(p, line.looks.filter((l) => l.skin === skin).map((l) => l.slot)), upgrades: p.upgrades!.map((l) => (l.id === lineId ? { ...l, skins: l.skins.filter((s) => s.id !== skin), looks: l.looks.filter((k) => k.skin !== skin) } : l)) };
  });
}

/** Another animation (or state) of the same thing, held by a sprite the project already has. */
export function addRow(projectId: string, lineId: string, row: UpgradeRow, slotId: string): void {
  editLine(projectId, lineId, (l) => (l.rows.some((r) => r.animation === row.animation && (r.state ?? "") === (row.state ?? "")) ? l : { ...l, rows: [...l.rows, row], looks: [...l.looks, { slot: slotId, tier: l.tiers[0].id, ...row }] }));
}

/** Keep a look that may be out of date as it is. Only this one. */
export function keepLook(projectId: string, view: UpgradeView, line: UpgradeLine, look: UpgradeLook): void {
  const madeFrom = Object.fromEntries(Object.entries(look.madeFrom ?? {}).map(([id, print]) => [id, view.facts.get(id)?.print ?? print]));
  editLine(projectId, line.id, (l) => ({ ...l, looks: l.looks.map((k) => (k.slot === look.slot ? { ...k, madeFrom } : k)) }));
}

/** What a look's sprite is, copied from the one it grows from. A look is finished pictures, so parts and coded sprites become frames. */
function specFrom(source: SpriteSlot): SlotSpec {
  const spec = slotSpec(source);
  if (spec.type === "parts") return { type: "fixed", width: spec.width, height: spec.height };
  if (spec.type === "code") return { type: "frames", width: Math.max(1, spec.width), height: Math.max(1, spec.height) };
  return structuredClone(spec);
}

function draftSlot(project: SpriteProject, line: UpgradeLine, key: LookKey, from: SpriteSlot): SpriteSlot {
  const root = line.looks.find((l) => l.tier === line.tiers[0].id && !l.skin && l.animation === line.rows[0].animation && !l.state);
  const base = project.slots.find((s) => s.id === root?.slot)?.name ?? from.name;
  const spec = specFrom(from);
  return { id: newId(), name: uniqueSlotName(project, lookName(base, key, line.rows[0].animation)), category: from.category, width: spec.width, height: spec.height, plan: "new", status: "planned", sequence: from.sequence, spec, ...(from.palette ? { palette: from.palette } : {}) };
}

/** The sprite for a look: the one it has, or a new empty one. */
function ensureLook(projectId: string, lineId: string, key: LookKey, method: LookMethod, from: SpriteSlot): SpriteSlot | null {
  const project = getProject(projectId);
  const line = project?.upgrades?.find((l) => l.id === lineId);
  if (!project || !line) return null;
  const have = findLook(line, key);
  const old = have && project.slots.find((s) => s.id === have.slot);
  if (old) {
    if (old.archived) change(projectId, (p) => ({ ...p, slots: p.slots.map((s) => (s.id === old.id ? { ...s, archived: undefined } : s)) }));
    return old;
  }
  const slot = draftSlot(project, line, key, from);
  const look: UpgradeLook = { slot: slot.id, tier: key.tier, animation: key.animation, ...(key.state ? { state: key.state } : {}), ...(key.skin ? { skin: key.skin } : {}), method };
  saveProject({ ...project, slots: [...project.slots, slot], upgrades: project.upgrades!.map((l) => (l.id === lineId ? { ...l, looks: [...l.looks.filter((k) => k !== have), look] } : l)) });
  return slot;
}

/** Put finished frames straight on a look's sprite, for drawing on by hand. */
function putFrames(projectId: string, slotId: string, art: FlatFrames, madeFrom: Record<string, string>, method: LookMethod): void {
  change(projectId, (p) => ({
    ...p,
    slots: p.slots.map((s) => {
      if (s.id !== slotId) return s;
      const width = art.frames[0][0].length, height = art.frames[0].length;
      const sent = s.status === "ready" || s.status === "exported" || s.status === "changed";
      return { ...s, status: sent ? "changed" as const : "in-progress" as const, pendingFrames: [{ mode: "replace" as const, width, height, palette: art.palette, frames: art.frames, durations: art.durations, ...(art.frames.length > 1 && slotSpec(s).type === "fixed" ? { animate: true } : {}) }] };
    }),
    upgrades: p.upgrades?.map((l) => ({ ...l, looks: l.looks.map((k) => (k.slot === slotId ? { ...k, madeFrom, method } : k)) })),
  }));
}

/** One picture to make: the look, and the art it starts from. */
export interface LookJob {
  key: LookKey;
  row: UpgradeRow;
  source: UpgradeLook;
  from: SpriteSlot;
  art: SlotFrames;
  madeFrom: Record<string, string>;
}

/** What a tier (or a skin on it) needs, for the rows asked for. Rows with nothing to start from are left out. */
export function lookJobs(view: UpgradeView, line: UpgradeLine, target: { tier: string; skin?: string }, rows: UpgradeRow[]): LookJob[] {
  return rows.flatMap((row) => {
    const key: LookKey = { ...row, ...target };
    const source = sourceOf(line, key, (l) => view.arts.has(l.slot));
    const from = source && view.project.slots.find((s) => s.id === source.slot);
    return source && from ? [{ key, row, source, from, art: view.arts.get(source.slot)!, madeFrom: madeFromNow(source, view.facts) }] : [];
  });
}

const about = (line: UpgradeLine, key: LookKey, note: string) => {
  const tier = line.tiers.find((t) => t.id === key.tier)!;
  const skin = line.skins.find((s) => s.id === key.skin)?.name;
  return [`${line.name}, ${tierLabel(line, tier.id)} ${tier.name}${skin ? `, ${skin} skin` : ""}`, note.trim()].filter(Boolean).join(". ");
};

/** Put pictures made without AI on Review. Nothing reaches the sprites until they're kept. */
export function sendLooks(projectId: string, line: UpgradeLine, made: { job: LookJob; art: FlatFrames }[], method: "recolor" | "add-on", guided?: string): { count: number; error?: string } {
  let count = 0;
  for (const { job, art } of made) {
    const slot = ensureLook(projectId, line.id, job.key, method, job.from);
    if (!slot) continue;
    try {
      addToInbox({
        ...(guided ? { guided } : {}), source: method === "recolor" ? "Recolor" : "Add-on", projectId, slotId: slot.id, name: slot.name, category: slot.category, width: art.frames[0][0].length, height: art.frames[0].length, sequence: slot.sequence, prompt: "", about: about(line, job.key, ""),
        palette: art.palette, grid: art.frames[0], frames: art.frames, durations: art.durations, mode: "replace", madeFrom: job.madeFrom, method, ...(art.frames.length > 1 && slotSpec(slot).type === "fixed" ? { animate: true } : {}),
      });
      count++;
    } catch {
      return { count, error: "Review is full. Keep or discard some drawings there, then try again." };
    }
  }
  return { count };
}

/** A look nobody drew after all: its empty sprite goes, so nothing is left to finish. One with any art stays. */
export function dropEmptyLook(projectId: string, view: UpgradeView, line: UpgradeLine, key: LookKey): void {
  const look = findLook(line, key);
  const slot = look && getProject(projectId)?.slots.find((s) => s.id === look.slot);
  if (!slot || slot.status !== "planned" || slot.grid || slot.pendingFrames?.length || view.facts.has(slot.id)) return;
  change(projectId, (p) => ({ ...p, slots: p.slots.filter((s) => s.id !== slot.id), upgrades: p.upgrades?.map((l) => (l.id === line.id ? { ...l, looks: l.looks.filter((k) => k.slot !== slot.id) } : l)) }));
}

/** A copy of the tier before, ready to draw on. Returns the sprites' names. */
export function copyLooks(projectId: string, line: UpgradeLine, jobs: LookJob[]): string[] {
  return jobs.flatMap((job) => {
    const slot = ensureLook(projectId, line.id, job.key, "hand", job.from);
    if (!slot) return [];
    putFrames(projectId, slot.id, flatten(job.art), job.madeFrom, "hand");
    return [slot.name];
  });
}

/** The drawings AI would make. With `save` off nothing is stored, so a price can be shown first. */
export function lookAsks(projectId: string, view: UpgradeView, line: UpgradeLine, jobs: LookJob[], note: string, save: boolean): RedrawAsk[] {
  return jobs.flatMap((job) => {
    const slot = save ? ensureLook(projectId, line.id, job.key, "ai", job.from) : draftSlot(view.project, line, job.key, job.from);
    if (!slot) return [];
    const start = line.tiers.find((t) => t.id === job.source.tier)!;
    const step = `${about(line, job.key, note)}. The sprite given is ${tierLabel(line, start.id)} ${start.name}: ${job.key.skin ? "restyle it as this skin" : "make it one clear step stronger"}, and keep its shape, size and place.`;
    return [{ projectId, slot: { ...slot, width: job.art.images[0].width, height: job.art.images[0].height }, art: job.art, handshake: view.handshake, prompt: startingPrompt(job.from, job.art, view.handshake), note: step, frames: job.art.images.length, upgrade: { method: "ai", madeFrom: job.madeFrom }, source: "Upgrade" }];
  });
}

export { resolveLook };
