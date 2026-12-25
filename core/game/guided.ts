// Guided upgrades (Slice 6): a saved run. AI suggests ideas, the user picks
// some, and each tier is made one at a time. Everything here takes a run and
// gives back a new one, so whoever calls it can save after every change.
// Plan: atelier-cursor-package/GUIDED-UPGRADES.md
//
// Framework-agnostic: no React, DOM or storage here. The store is state/guided.ts.

import {
  addTier, childrenOf, findLook, rowLabel, setStart, tierPath,
  type LookMethod, type UpgradeLine, type UpgradeLook, type UpgradeRow,
} from "./upgrades";

/** One tier of an idea. The first is the art the sprite has now. */
export interface GuidedTier {
  from: number;
  /** What it should look like. */
  look: string;
  /** Missing until something picks one. */
  method?: LookMethod;
  /** Who picked the method. Missing means the user. */
  by?: "ai";
  /** Recolor: old color to new. */
  colors?: Record<string, string>;
  /** Add-on: the id of the sprite to put on it. Missing means AI draws the piece. */
  extra?: string;
  /** Where the add-on goes. Missing: in the middle, in front. */
  at?: { x: number; y: number; behind?: boolean };
}

export interface GuidedIdea {
  id: string;
  name: string;
  group: string;
  /** The sprite it upgrades. It may not be in the Library yet. */
  sprite: string;
  drivenBy: string;
  max?: number;
  tiers: GuidedTier[];
  hasArt: boolean;
}

/** A ticked idea, with the user's changes. The idea itself stays as it was suggested. */
export interface GuidedPick {
  idea: string;
  drivenBy: string;
  max?: number;
  tiers: GuidedTier[];
  /** With no starting art: draw the first tier, or wait for the game's art. */
  noArt?: "park" | "draw";
}

export type StepState = "waiting" | "drawing" | "ready" | "kept" | "skipped" | "fixed" | "failed" | "parked";
const STATES: StepState[] = ["waiting", "drawing", "ready", "kept", "skipped", "fixed", "failed", "parked"];
const METHODS: LookMethod[] = ["recolor", "add-on", "ai", "hand"];

/** One animation of one tier. */
export interface GuidedStep {
  id: string;
  idea: string;
  /** The upgrade line. A parked idea has none yet. */
  line?: string;
  tier: string;
  /** 1 for the first tier. */
  depth: number;
  row: UpgradeRow;
  state: StepState;
  method: LookMethod;
  /** Estimate, in cents. */
  cents: number;
  /** What it really cost so far, redos included. */
  spent: number;
  /** The tier it was made from. */
  builtOn?: string;
  /** What was asked for on each redo. */
  notes: string[];
  /** Atelier closed while it was drawing. */
  unfinished?: boolean;
  /** Why the last try failed. */
  error?: string;
}

export interface GuidedRun {
  id: string;
  createdAt: string;
  /** Which screen to come back to. */
  stage: "suggest" | "choose" | "steps";
  /** The user's words for Suggest. */
  note: string;
  ideas: GuidedIdea[];
  picks: GuidedPick[];
  steps: GuidedStep[];
  /** The step being drawn. Still set when the run is opened: it never came back. */
  drawing?: string;
}

export function newRun(id: string, createdAt: string): GuidedRun {
  return { id, createdAt, stage: "suggest", note: "", ideas: [], picks: [], steps: [] };
}

// ---------------------------------------------------------------------------
// Ideas and picks
// ---------------------------------------------------------------------------

/** New ideas take the place of the old ones. Those with art start ticked. */
export function withIdeas(run: GuidedRun, ideas: GuidedIdea[]): GuidedRun {
  return { ...run, ideas, picks: ideas.filter((i) => i.hasArt).map(pickOf) };
}

export function pickOf(idea: GuidedIdea): GuidedPick {
  return { idea: idea.id, drivenBy: idea.drivenBy, ...(idea.max ? { max: idea.max } : {}), tiers: structuredClone(idea.tiers), ...(idea.hasArt ? {} : { noArt: "park" as const }) };
}

/** Tick or untick. Picks stay in the order the ideas are listed. */
export function togglePick(run: GuidedRun, idea: string): GuidedRun {
  if (run.picks.some((p) => p.idea === idea)) return { ...run, picks: run.picks.filter((p) => p.idea !== idea) };
  const found = run.ideas.find((i) => i.id === idea);
  if (!found) return run;
  const at = (p: GuidedPick) => run.ideas.findIndex((i) => i.id === p.idea);
  return { ...run, picks: [...run.picks, pickOf(found)].sort((a, b) => at(a) - at(b)) };
}

export function editPick(run: GuidedRun, idea: string, patch: Partial<Omit<GuidedPick, "idea">>): GuidedRun {
  return { ...run, picks: run.picks.map((p) => (p.idea === idea ? { ...p, ...patch } : p)) };
}

// ---------------------------------------------------------------------------
// Start: picks to upgrade lines and the list
// ---------------------------------------------------------------------------

/** The line's tiers in order, taking the first way where it splits. */
export function trunk(line: Pick<UpgradeLine, "tiers">): string[] {
  const out = [line.tiers[0].id];
  for (let next = childrenOf(line, out[0])[0]; next && !out.includes(next.id); next = childrenOf(line, next.id)[0]) out.push(next.id);
  return out;
}

/** Give a line the pick's tiers, levels and descriptions. Tiers it already has stay. */
export function applyPick(line: UpgradeLine, pick: Pick<GuidedPick, "tiers" | "drivenBy" | "max">): UpgradeLine {
  const { max: _, ...rest } = line;
  let next: UpgradeLine = { ...rest, drivenBy: pick.drivenBy.trim() || line.drivenBy, ...(pick.max ? { max: pick.max } : {}) };
  while (trunk(next).length < pick.tiers.length) {
    const added = addTier(next, trunk(next).at(-1)!);
    if (!added) break;
    next = added.line;
  }
  const ids = trunk(next).slice(0, pick.tiers.length);
  // A tier can't pass its neighbours, so make room from the top down, then settle from the bottom up.
  for (const i of [...ids.keys()].reverse()) next = setStart(next, ids[i], pick.tiers[i].from);
  for (const i of ids.keys()) next = setStart(next, ids[i], pick.tiers[i].from);
  return { ...next, tiers: next.tiers.map((t) => { const look = pick.tiers[ids.indexOf(t.id)]?.look.trim(); return look ? { ...t, look } : t; }) };
}

export interface ListItem {
  pick: GuidedPick;
  /** Already given the pick's tiers. Missing for a parked idea. */
  line?: UpgradeLine;
}

/**
 * The list: one group at a time, and inside a group every T2, then every T3.
 * Looks that are already drawn are left out.
 */
export function buildSteps(run: Pick<GuidedRun, "ideas">, items: ListItem[], o: { has: (look: UpgradeLook) => boolean; cents: (item: ListItem, tier: GuidedTier, row: UpgradeRow) => number; makeId: () => string }): GuidedStep[] {
  const ideaOf = (item: ListItem) => run.ideas.find((i) => i.id === item.pick.idea);
  const groupOf = (item: ListItem) => ideaOf(item)?.group || ideaOf(item)?.name || item.pick.idea;
  const groups = [...new Set(items.map(groupOf))];
  return groups.flatMap((group) => {
    const mine = items.filter((i) => groupOf(i) === group);
    const deepest = Math.max(0, ...mine.map((i) => i.pick.tiers.length));
    return Array.from({ length: deepest }, (_, at) => mine.flatMap((item): GuidedStep[] => {
      const { line, pick } = item;
      const tier = pick.tiers[at];
      const id = line ? trunk(line)[at] : `t${at + 1}`;
      if (!tier || !id) return [];
      return (line?.rows ?? [{ animation: "default" }]).flatMap((row) => {
        const drawn = line && findLook(line, { ...row, tier: id });
        if (drawn && o.has(drawn)) return [];
        // The first tier is only a step where there is nothing to start from.
        if (at === 0 && line && pick.noArt !== "draw") return [];
        const method = at === 0 ? "ai" : tier.method ?? "recolor";
        return [{ id: o.makeId(), idea: pick.idea, ...(line ? { line: line.id } : {}), tier: id, depth: at + 1, row, state: line ? "waiting" as const : "parked" as const, method, cents: o.cents(item, { ...tier, method }, row), spent: 0, notes: [] }];
      });
    })).flat();
  });
}

// ---------------------------------------------------------------------------
// Going through the list
// ---------------------------------------------------------------------------

export const isDone = (step: GuidedStep) => step.state === "kept" || step.state === "fixed" || step.state === "skipped";

/** The step that needs something: the first that isn't done or parked. */
export const nextStep = (run: Pick<GuidedRun, "steps">): GuidedStep | null => run.steps.find((s) => !isDone(s) && s.state !== "parked") ?? null;

/**
 * The tier a step is made from: the nearest one below it that was kept. A
 * skipped or unfinished one is passed over. Null when there is nothing yet.
 */
export function builtOn(line: UpgradeLine, steps: GuidedStep[], step: Pick<GuidedStep, "tier" | "row">, has: (look: UpgradeLook) => boolean): string | null {
  for (const tier of tierPath(line, step.tier).slice(1)) {
    const made = steps.find((s) => s.line === line.id && s.tier === tier.id && rowLabel(s.row) === rowLabel(step.row));
    if (made && made.state !== "kept" && made.state !== "fixed") continue;
    const look = findLook(line, { ...step.row, tier: tier.id });
    if (look && has(look)) return tier.id;
  }
  return null;
}

const patch = (run: GuidedRun, id: string, fn: (step: GuidedStep) => GuidedStep): GuidedRun => ({ ...run, steps: run.steps.map((s) => (s.id === id ? fn(s) : s)) });
const settled = (step: GuidedStep): GuidedStep => { const { unfinished: _, error: _e, ...rest } = step; return rest; };

/** A drawing starts. A note makes it a redo. */
export function startDrawing(run: GuidedRun, id: string, from: string | null, note = ""): GuidedRun {
  if (!run.steps.some((s) => s.id === id)) return run;
  return { ...patch(run, id, (s) => ({ ...settled(s), state: "drawing", ...(from ? { builtOn: from } : {}), notes: note.trim() ? [...s.notes, note.trim()] : s.notes })), drawing: id };
}

/** It came back, good or not. A failed answer can still have cost something. */
export function endDrawing(run: GuidedRun, id: string, result: { ok: boolean; cents: number; error?: string }): GuidedRun {
  const { drawing, ...rest } = run;
  const next = patch(rest, id, (s) => ({ ...s, state: result.ok ? "ready" : "failed", spent: s.spent + result.cents, ...(result.ok || !result.error ? {} : { error: result.error }) }));
  return drawing && drawing !== id ? { ...next, drawing } : next;
}

export function settle(run: GuidedRun, id: string, state: "kept" | "fixed" | "skipped"): GuidedRun {
  return patch(run, id, (s) => ({ ...settled(s), state }));
}

/** Change how a step is made: its tier in the picks, and the step itself. */
export function editTier(run: GuidedRun, step: Pick<GuidedStep, "idea" | "depth">, change: Partial<GuidedTier>): GuidedRun {
  return { ...run, picks: run.picks.map((p) => (p.idea === step.idea ? { ...p, tiers: p.tiers.map((t, i) => (i === step.depth - 1 ? { ...t, ...change } : t)) } : p)) };
}

export const tierOf = (run: Pick<GuidedRun, "picks">, step: Pick<GuidedStep, "idea" | "depth">): GuidedTier | undefined => run.picks.find((p) => p.idea === step.idea)?.tiers[step.depth - 1];

/** Opened again: a drawing that was under way never came back. It may have been paid for. */
export function markInterrupted(run: GuidedRun): GuidedRun {
  if (!run.drawing) return run;
  const { drawing, ...rest } = run;
  return patch(rest, drawing, (s) => ({ ...s, state: "failed", unfinished: true }));
}

export interface GuidedTotals {
  /** Parked steps aren't counted: they wait for the game. */
  steps: number;
  done: number;
  kept: number;
  fixed: number;
  skipped: number;
  parked: number;
  /** Cents. */
  estimated: number;
  spent: number;
  /** What the steps still to do should cost. */
  left: number;
  methods: Record<LookMethod, number>;
}

export function totals(run: Pick<GuidedRun, "steps">): GuidedTotals {
  const open = run.steps.filter((s) => s.state !== "parked");
  const count = (state: StepState) => run.steps.filter((s) => s.state === state).length;
  const cents = (steps: GuidedStep[]) => steps.reduce((n, s) => n + s.cents, 0);
  const methods = Object.fromEntries(METHODS.map((m) => [m, open.filter((s) => s.method === m).length])) as Record<LookMethod, number>;
  return {
    steps: open.length, done: open.filter(isDone).length, kept: count("kept"), fixed: count("fixed"), skipped: count("skipped"), parked: count("parked"),
    estimated: cents(open), spent: run.steps.reduce((n, s) => n + s.spent, 0), left: cents(open.filter((s) => !isDone(s) && s.state !== "ready")), methods,
  };
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const text = (v: unknown) => (typeof v === "string" ? v : "");
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const list = <T,>(v: T[] | undefined): T[] => (Array.isArray(v) ? v.filter(Boolean) : []);

function cleanTier(t: Partial<GuidedTier>): GuidedTier {
  const colors = t.colors && typeof t.colors === "object" ? Object.fromEntries(Object.entries(t.colors).filter(([, to]) => text(to))) : {};
  return {
    from: Math.round(amount(t.from)), look: text(t.look), ...(METHODS.includes(t.method!) ? { method: t.method } : {}), ...(t.by === "ai" ? { by: "ai" as const } : {}),
    ...(Object.keys(colors).length ? { colors } : {}), ...(text(t.extra) ? { extra: t.extra } : {}),
    ...(t.at && Number.isInteger(t.at.x) && Number.isInteger(t.at.y) ? { at: { x: t.at.x, y: t.at.y, ...(t.at.behind === true ? { behind: true } : {}) } } : {}),
  };
}

/** A clean run read from storage or a file, or nothing when it makes no sense. */
export function normalizeRun(raw: unknown): GuidedRun | undefined {
  const r = raw as Partial<GuidedRun> | null;
  if (!r || typeof r !== "object" || !text(r.id)) return undefined;
  const ideas = list(r.ideas).filter((i) => text(i.id) && text(i.name) && list(i.tiers).length).map((i): GuidedIdea => ({
    id: i.id, name: i.name, group: text(i.group), sprite: text(i.sprite), drivenBy: text(i.drivenBy) || "Level", ...(amount(i.max) ? { max: Math.round(i.max!) } : {}), tiers: list(i.tiers).map(cleanTier), hasArt: i.hasArt === true,
  }));
  const known = (id: unknown) => ideas.some((i) => i.id === id);
  const picks = list(r.picks).filter((p) => known(p.idea) && list(p.tiers).length).map((p): GuidedPick => ({
    idea: p.idea, drivenBy: text(p.drivenBy), ...(amount(p.max) ? { max: Math.round(p.max!) } : {}), tiers: list(p.tiers).map(cleanTier), ...(p.noArt === "park" || p.noArt === "draw" ? { noArt: p.noArt } : {}),
  }));
  const steps = list(r.steps).filter((s) => text(s.id) && known(s.idea) && text(s.tier) && text(s.row?.animation)).map((s): GuidedStep => ({
    id: s.id, idea: s.idea, ...(text(s.line) ? { line: s.line } : {}), tier: s.tier, depth: Math.max(1, Math.round(amount(s.depth))), row: { animation: s.row.animation, ...(text(s.row.state) ? { state: s.row.state } : {}) },
    state: STATES.includes(s.state) ? s.state : "waiting", method: METHODS.includes(s.method) ? s.method : "recolor", cents: amount(s.cents), spent: amount(s.spent), ...(text(s.builtOn) ? { builtOn: s.builtOn } : {}),
    notes: list(s.notes).filter((n) => text(n)), ...(s.unfinished === true ? { unfinished: true } : {}), ...(text(s.error) ? { error: s.error } : {}),
  }));
  const stage = r.stage === "steps" && steps.length ? "steps" : r.stage === "choose" && ideas.length ? "choose" : "suggest";
  return { id: r.id!, createdAt: text(r.createdAt), stage, note: text(r.note), ideas, picks, steps, ...(steps.some((s) => s.id === r.drawing) ? { drawing: r.drawing } : {}) };
}

/** For a copy of a project: its sprites have new ids, and no drawing is under way or waiting for it. */
export function copyRun(run: GuidedRun, ids: Map<string, string>): GuidedRun {
  const tiers = (list: GuidedTier[]) => list.map((t) => { const { extra, ...rest } = t; const now = extra && ids.get(extra); return now ? { ...rest, extra: now } : rest; });
  const { drawing: _, ...rest } = run;
  return { ...rest, ideas: run.ideas.map((i) => ({ ...i, tiers: tiers(i.tiers) })), picks: run.picks.map((p) => ({ ...p, tiers: tiers(p.tiers) })), steps: run.steps.map((s) => (s.state === "drawing" || s.state === "ready" ? { ...s, state: "waiting" } : s)) };
}
