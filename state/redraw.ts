import { drawCents, drawSprite, rowsToGrid } from "@/components/home/ai-draw";
import { PROVIDER_NAMES, activeProviders, loadAi, type AiProvider } from "@/components/home/ai-settings";
import { MAX_DRAW_PIXELS, describeSprite, guessTokens, indexFrames, planRedraw, slotSpec, type Handshake, type RedrawPlan, type SlotFrames } from "@/core/game";
import type { SpriteSlot } from "./projects";
import { addToInbox, type InboxItem } from "./review-inbox";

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
  return { prompt, width: plan.width, height: plan.height, frames: plan.frames, start: start?.palette.length ? start : undefined, mode: append ? ("append" as const) : ("redraw" as const) };
}

/** About what a draw costs, in cents. */
export function guessCents(ask: RedrawAsk, provider: AiProvider): number {
  const model = provider === "openai" ? "openai" : loadAi().model;
  const { input, output } = guessTokens(order(ask, planFor(ask)), model === "sonnet");
  return drawCents(model, input, output);
}

export interface RedrawResult {
  item?: InboxItem;
  error?: string;
  needKey?: boolean;
}

/** Draw it and put the result on Review. Nothing changes on the sprite until it's kept. */
export async function redraw(ask: RedrawAsk, provider: AiProvider): Promise<RedrawResult> {
  const plan = planFor(ask);
  if (plan.problem) return { error: plan.problem };
  const { slot, append } = ask;
  const drawn = await drawSprite(order(ask, plan), provider);
  if (!drawn.frames || !drawn.palette) return { error: drawn.error || "Draft failed.", needKey: drawn.needKey };
  if (drawn.frames.length < plan.frames) return { error: `The model drew ${drawn.frames.length} of ${plan.frames} frames.` };
  const grids = drawn.frames.map(rowsToGrid);
  const note = ask.note.trim();
  const typed = ask.prompt.trim();
  // Words Atelier wrote from the old pixels would be wrong for the new ones, so only the user's are kept.
  const own = !append && typed !== compiledPrompt(slot, ask.art, ask.handshake);
  const total = append ? (ask.art?.images.length ?? 0) + grids.length : grids.length;
  try {
    return {
      item: addToInbox({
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
        ...(slotSpec(slot).type === "fixed" && total > 1 && !gameOf(ask) ? { animate: true } : {}),
      }),
    };
  } catch {
    return { error: "Review is full. Keep or discard some drawings there, then try again." };
  }
}
