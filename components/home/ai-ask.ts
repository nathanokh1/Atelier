import { ASK_LIMIT, guessAskTokens, type AskKind } from "@/core/assist/requests";
import { activeProviders, addSpend, capStatus, drawCents, loadAi } from "./ai-settings";

export interface AskResult {
  answer?: Record<string, unknown>;
  error?: string;
  /** No AI is set up yet. */
  needKey?: boolean;
  cents?: number;
}

/** Ask the first AI that is set up. Counts toward the monthly cap, like drawing does. */
export async function askAi(kind: AskKind, context: string, request: string): Promise<AskResult> {
  const ai = loadAi();
  const provider = activeProviders(ai)[0];
  if (!provider) return { needKey: true, error: "Set up AI first." };
  if (capStatus(ai).blocked) return { error: "This month's AI cap is used. Raise it in Settings first." };
  const price = provider === "openai" ? "openai" : ai.model;
  try {
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, context: context.slice(0, ASK_LIMIT), request, provider, apiKey: provider === "openai" ? ai.openaiKey : ai.anthropicKey, model: ai.model === "sonnet" ? "claude-sonnet-5-5" : "claude-haiku-4-5" }),
    });
    const data = (await res.json()) as { answer?: Record<string, unknown>; error?: string; inputTokens?: number; outputTokens?: number };
    const cents = drawCents(price, data.inputTokens ?? 0, data.outputTokens ?? 0);
    if (cents) addSpend(price, data.inputTokens ?? 0, data.outputTokens ?? 0);
    return res.ok && data.answer ? { answer: data.answer, cents } : { error: data.error || "That didn't work. Try again.", cents };
  } catch {
    return { error: "Atelier couldn't reach the AI. Check your connection, then try again." };
  }
}

/** About what a question costs, in cents. */
export function guessAskCents(kind: AskKind, chars: number): number {
  const ai = loadAi();
  const price = activeProviders(ai)[0] === "openai" ? "openai" : ai.model;
  const { input, output } = guessAskTokens(kind, Math.min(chars, ASK_LIMIT), price === "sonnet");
  return drawCents(price, input, output);
}
