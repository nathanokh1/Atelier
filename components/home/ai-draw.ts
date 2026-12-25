import type { IndexedFrames } from "@/core/game";
import { guideText } from "@/state/guides";
import { activeProviders, addSpend, capStatus, drawCents, loadAi, type AiProvider } from "./ai-settings";

export { drawCents, ratesFor } from "./ai-settings";

export interface DrawRequest {
  prompt: string;
  width: number;
  height: number;
  /** How many frames to draw. Default 1. */
  frames?: number;
  /** The sprite as it is now, for a new version or for the frames that come next. */
  start?: IndexedFrames;
  mode?: "redraw" | "append";
  /** Whose Game Guide to follow. */
  projectId?: string;
  category?: string;
  /** This draws an upgrade tier: send the guide's Upgrades section too. */
  upgrade?: boolean;
}

export interface DrawResult {
  palette?: string[];
  /** The first frame. */
  rows?: string[];
  frames?: string[][];
  error?: string;
  /** No AI provider is set up in Settings: show the "Set up AI first" gate. */
  needKey?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  cents?: number;
}

/**
 * The one way Atelier asks a model for a sprite (NOK-395). The key and model
 * come from Settings > AI providers, the monthly cap is checked and spent
 * here, and the key goes only to Atelier's own /api/sprite-draft for this
 * request. Callers put the result on the Review page, never straight into
 * the Library. With two providers on, callers ask once per provider
 * (activeProviders) at the same time, so neither waits for the other.
 */
export async function drawSprite(req: DrawRequest, use?: AiProvider): Promise<DrawResult> {
  const ai = loadAi();
  const provider = use ?? activeProviders(ai)[0];
  if (!provider || !activeProviders(ai).includes(provider)) return { needKey: true, error: "Set up AI first." };
  if (capStatus(ai).blocked) return { error: "This month's AI cap is used. Raise it in Settings before drawing." };
  const model = ai.model === "sonnet" ? "claude-sonnet-5-5" : "claude-haiku-4-5";
  try {
    const res = await fetch("/api/sprite-draft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        apiKey: provider === "openai" ? ai.openaiKey : ai.anthropicKey,
        provider,
        prompt: req.prompt,
        width: req.width,
        height: req.height,
        frames: req.frames ?? 1,
        start: req.start,
        mode: req.mode,
        guide: guideText(req.projectId, req),
        model,
      }),
    });
    const data = (await res.json()) as { error?: string; grid?: { palette: string[]; rows: string[] }; frames?: string[][]; inputTokens?: number; outputTokens?: number };
    const kind = provider === "openai" ? "openai" : ai.model;
    const cents = drawCents(kind, data.inputTokens ?? 0, data.outputTokens ?? 0);
    // An answer that couldn't be used was still paid for.
    if (cents) addSpend(kind, data.inputTokens ?? 0, data.outputTokens ?? 0);
    if (!res.ok || !data.grid) return { error: data.error || "Draft failed.", inputTokens: data.inputTokens, outputTokens: data.outputTokens, cents };
    return { palette: data.grid.palette, rows: data.grid.rows, frames: data.frames ?? [data.grid.rows], inputTokens: data.inputTokens ?? 0, outputTokens: data.outputTokens ?? 0, cents };
  } catch {
    return { error: "Draft failed." };
  }
}

/** Hex rows from the model ("0f.1") to palette indexes, -1 transparent. */
export function rowsToGrid(rows: string[]): number[][] {
  return rows.map((row) => [...row].map((ch) => {
    const n = Number.parseInt(ch, 16);
    return Number.isInteger(n) ? n : -1;
  }));
}
