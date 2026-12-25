import { drawCents, drawSprite, rowsToGrid, type DrawResult } from "@/components/home/ai-draw";
import { PROVIDER_NAMES, activeProviders, loadAi, type AiProvider } from "@/components/home/ai-settings";
import { MAX_DRAW_PIXELS, describeSprite, guessTokens, indexFrames, planRedraw, slotSpec, type Handshake, type LookMethod, type RedrawPlan, type SlotFrames } from "@/core/game";
import { guideText } from "./guides";
import { getProject, loadHandshake, type SpriteSlot } from "./projects";
import { addToInbox, type InboxItem } from "./review-inbox";
import { loadSlotFrames } from "./slot-frames";

/** One sprite, what to do to it, and what it looks like now. */
export interface RedrawAsk {
  projectId: string;
  slot: SpriteSlot;
  art: SlotFrames | null;
  handshake: Handshake | null;
  /** What the sprite is. */
  prompt: string;
  /** What to change, or for new frames, what it should do. */
  note: string;
  /** Frames to draw. */
  frames: number;
  append?: boolean;
  /** This draws the next upgrade tier from `art`. */
  upgrade?: { method: LookMethod; madeFrom: Record<string, string> };
  /** The guided step it is for. */
  guided?: string;
  source: string;
}

/** The sprite's own words, else a description built from its pixels and what the game says about it. */
export function startingPrompt(slot: SpriteSlot, art: SlotFrames | null, handshake: Handshake | null): string {
  return slot.prompt?.trim() || compiledPrompt(slot, art, handshake);
}

export function compiledPrompt(slot: SpriteSlot, art: SlotFrames | null, handshake: Handshake | null): string {
  return describeSprite(slot, art, handshake?.sprites.find((s) => s.name === slot.name));
}

const gameOf = (ask: RedrawAsk) => (ask.handshake?.sprites.some((s) => s.name === ask.slot.name) ? ask.handshake.game.name : undefined);

export function planFor(ask: RedrawAsk): RedrawPlan {
  return planRedraw({ slot: ask.slot, text: `${ask.prompt}\n${ask.note}`, frames: ask.frames, now: ask.art?.images.length ?? 0, gameName: gameOf(ask), append: ask.append });
}

function order(ask: RedrawAsk, plan: RedrawPlan) {
  const { art, append } = ask;
  let start;
  if (art) {
    const { width, height } = art.images[0];
    const room = Math.floor(MAX_DRAW_PIXELS / Math.max(1, width * height));
    // New frames follow the last few; a new version needs to see them all.
    const shown = append ? art.images.slice(-Math.min(4, room)) : art.images.slice(0, room);
    if (room >= 1 && width <= 64 && height <= 64) start = indexFrames(shown);
  }
  const note = ask.note.trim();
  const prompt = note ? `${ask.prompt.trim()}\n\n${append ? "What the new frames show" : "Change this, even where it goes against the description above"}: ${note}` : ask.prompt.trim();
  // A blank sprite has nothing to start from.
  return { prompt, width: plan.width, height: plan.height, frames: plan.frames, start: start?.palette.length ? start : undefined, mode: append ? ("append" as const) : ("redraw" as const), projectId: ask.projectId, category: ask.slot.category, upgrade: Boolean(ask.upgrade) };
}

/** About what a draw costs, in cents. */
export function guessCents(ask: RedrawAsk, provider: AiProvider): number {
  const model = provider === "openai" ? "openai" : loadAi().model;
  const draw = order(ask, planFor(ask));
  const { input, output } = guessTokens({ ...draw, guide: guideText(ask.projectId, draw) }, model === "sonnet");
  return drawCents(model, input, output);
}

export interface RedrawResult {
  item?: InboxItem;
  error?: string;
  needKey?: boolean;
  /** What it really cost, good or not. */
  cents?: number;
}

/** Only the drawing, for something that is finished off before it is shown. */
export const drawOnly = (ask: RedrawAsk, provider: AiProvider): Promise<DrawResult> => drawSprite(order(ask, planFor(ask)), provider);

/** Draw it and put the result on Review. Nothing changes on the sprite until it's kept. */
export async function redraw(ask: RedrawAsk, provider: AiProvider): Promise<RedrawResult> {
  const plan = planFor(ask);
  if (plan.problem) return { error: plan.problem };
  const { slot, append } = ask;
  const drawn = await drawOnly(ask, provider);
  const { cents } = drawn;
  if (!drawn.frames || !drawn.palette) return { error: drawn.error || "Draft failed.", needKey: drawn.needKey, cents };
  if (drawn.frames.length < plan.frames) return { error: `The model drew ${drawn.frames.length} of ${plan.frames} frames.`, cents };
  const grids = drawn.frames.map(rowsToGrid);
  const note = ask.note.trim();
  const typed = ask.prompt.trim();
  // Words Atelier wrote from the old pixels would be wrong for the new ones, so only the user's are kept.
  const own = !append && typed !== compiledPrompt(slot, ask.art, ask.handshake);
  const total = append ? (ask.art?.images.length ?? 0) + grids.length : grids.length;
  try {
    return {
      cents,
      item: addToInbox({
        ...(ask.guided ? { guided: ask.guided } : {}),
        source: activeProviders().length > 1 ? `${ask.source} · ${PROVIDER_NAMES[provider]}` : ask.source,
        projectId: ask.projectId,
        slotId: slot.id,
        name: slot.name,
        category: slot.category,
        width: plan.width,
        height: plan.height,
        sequence: slot.sequence,
        prompt: own ? [typed, note].filter(Boolean).join("\n") : "",
        about: note || (append ? "More frames" : "New version"),
        palette: drawn.palette,
        grid: grids[0],
        frames: grids,
        mode: append ? "append" : "replace",
        ...(ask.upgrade ? { ...ask.upgrade, ...(ask.art?.durations.length === grids.length ? { durations: ask.art.durations } : {}) } : {}),
        ...(slotSpec(slot).type === "fixed" && total > 1 && !gameOf(ask) ? { animate: true } : {}),
      }),
    };
  } catch {
    return { error: "Review is full. Keep or discard some drawings there, then try again.", cents };
  }
}

/** How many draw at once. More trips the provider's limit on requests a minute. */
const AT_ONCE = 3;

/** What it takes to draw these sprites, from how each one looks now. `frames` says how many a new one gets. */
export async function asksFor(projectId: string, slots: SpriteSlot[], o: { note?: string | ((slot: SpriteSlot) => string); source: string; frames?: (slot: SpriteSlot) => number | undefined }): Promise<RedrawAsk[]> {
  const project = getProject(projectId);
  const handshake = project?.game ? await loadHandshake(projectId) : null;
  const colors = handshake?.palette.colors ?? project?.palette ?? [];
  return Promise.all(slots.map(async (slot) => {
    const { art } = await loadSlotFrames(projectId, slot, handshake?.sprites ?? [], colors);
    const frames = o.frames?.(slot) ?? (art?.images.length || (slot.sequence === "animation" ? 4 : 1));
    return { projectId, slot, art, handshake, prompt: startingPrompt(slot, art, handshake), note: (typeof o.note === "function" ? o.note(slot) : o.note) ?? "", frames, source: o.source };
  }));
}

/** Draw several, a few at a time. `stopped` is asked before each one starts. */
export async function redrawAll(asks: RedrawAsk[], provider: AiProvider, onEach: (ask: RedrawAsk, result: RedrawResult) => void, stopped: () => boolean): Promise<void> {
  const queue = [...asks];
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
    for (let ask = queue.shift(); ask && !stopped(); ask = queue.shift()) onEach(ask, await redraw(ask, provider));
  }));
}
