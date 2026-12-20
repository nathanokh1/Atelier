// Sequences helpers (NOK-194): slot actions and what export writes. Pure data,
// no DOM. Every Upgrade or State step is a saved list of visible layers
// (DECISIONS §2).

import type { Frame, FrameTag, Sequence, SequenceKind, SequenceStep } from "../layer-graph";
import { playOrder } from "./timeline";

let seq = 0;
const newStepId = (): string => sequenceId("step");
export function sequenceId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`;
}

/** A new sequence whose first step shows `baseLayerIds` (the base). */
export function newSequence(kind: SequenceKind, name: string, baseLayerIds: string[]): Sequence {
  const first = kind === "upgrade" ? "Lv1" : "default";
  return { id: sequenceId("seq"), kind, name, steps: [{ id: sequenceId("step"), name: first, layerIds: [...baseLayerIds], parentId: null }] };
}

/** The name the next step gets: Lv2, Lv3 … for upgrades, "state 2" … for states. */
export function nextStepName(sequence: Sequence): string {
  if (sequence.kind === "upgrade") {
    const top = Math.max(0, ...sequence.steps.map((s) => Number(/^Lv(\d+)$/.exec(s.name)?.[1] ?? 0)));
    return `Lv${top + 1}`;
  }
  let n = sequence.steps.length + 1;
  while (sequence.steps.some((s) => s.name === `state ${n}`)) n += 1;
  return `state ${n}`;
}

function withStep(list: Sequence[], sequenceId: string, step: SequenceStep): Sequence[] {
  return list.map((s) => (s.id === sequenceId ? { ...s, steps: [...s.steps, step] } : s));
}

/** Build on this: the new step = the parent's layers + one new layer. */
export function buildOnStep(list: Sequence[], sequenceId: string, parentId: string, newLayerId: string): { sequences: Sequence[]; step: SequenceStep } | null {
  const sequence = list.find((s) => s.id === sequenceId);
  const parent = sequence?.steps.find((s) => s.id === parentId);
  if (!sequence || !parent) return null;
  const step: SequenceStep = { id: newStepId(), name: nextStepName(sequence), layerIds: [...parent.layerIds, newLayerId], parentId };
  return { sequences: withStep(list, sequenceId, step), step };
}

/** Duplicate: the new step shows only a new layer holding a copy of the parent's pixels. */
export function duplicateStep(list: Sequence[], sequenceId: string, parentId: string, copyLayerId: string): { sequences: Sequence[]; step: SequenceStep } | null {
  const sequence = list.find((s) => s.id === sequenceId);
  const parent = sequence?.steps.find((s) => s.id === parentId);
  if (!sequence || !parent) return null;
  const step: SequenceStep = { id: newStepId(), name: nextStepName(sequence), layerIds: [copyLayerId], parentId };
  return { sequences: withStep(list, sequenceId, step), step };
}



/** What a step adds over its parent, for the slot caption ("builds on Lv1 · + trim"). */
export function stepCaption(sequence: Sequence, step: SequenceStep, layerName: (id: string) => string): string {
  const parent = sequence.steps.find((s) => s.id === step.parentId);
  if (!parent) return "base";
  const added = step.layerIds.filter((id) => !parent.layerIds.includes(id)).map(layerName);
  const copy = step.layerIds.every((id) => !parent.layerIds.includes(id));
  if (copy) return `copy of ${parent.name}`;
  return `builds on ${parent.name}${added.length ? ` · + ${added.join(" + ")}` : ""}`;
}

export interface ExportCell {
  upgrade: string | null;
  state: string | null;
  frameId: string;
  layerIds: string[] | null;
}

/**
 * Every texture export writes: every upgrade × every state × every frame of the
 * animation (all frames when there are no Tags). A step that is both an
 * upgrade and a state shows the union of their layers.
 */
export function exportCells(sequences: Sequence[], frames: readonly Frame[], tag: FrameTag | null): ExportCell[] {
  const upgrade = sequences.find((s) => s.kind === "upgrade" && s.steps.length);
  const state = sequences.find((s) => s.kind === "state" && s.steps.length);
  const frameIds = tag ? [...new Set(playOrder(frames, { ...tag, direction: "forward" }))] : frames.map((f) => f.id);
  const ups: (SequenceStep | null)[] = upgrade ? upgrade.steps : [null];
  const sts: (SequenceStep | null)[] = state ? state.steps : [null];
  const out: ExportCell[] = [];
  for (const u of ups) {
    for (const s of sts) {
      const layerIds = u || s ? [...new Set([...(u?.layerIds ?? []), ...(s?.layerIds ?? [])])] : null;
      for (const frameId of frameIds) out.push({ upgrade: u?.name ?? null, state: s?.name ?? null, frameId, layerIds });
    }
  }
  return out;
}

/**
 * States sprites from a game (Bap brick.tough) keep one frame per state. Show
 * them as a State row until the sprite has a State sequence of its own.
 */
export function frameStates(stateNames: readonly string[] | undefined, frames: readonly Frame[]): { name: string; frameId: string }[] {
  if (!stateNames?.length) return [];
  return stateNames.flatMap((name, i) => (frames[i] ? [{ name, frameId: frames[i].id }] : []));
}
