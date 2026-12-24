import { NextRequest, NextResponse } from "next/server";
import { drawMessage, drawSystem, readDrawing, readOrder } from "@/core/game/draw-request";

/** Room for the drawing and, on models that think first, the thinking. gpt-4o-mini stops at 16,384. */
const MAX_TOKENS = { anthropic: 32_000, openai: 16_000 };

const MODELS = new Set([
  "claude-haiku-4-5",
  "claude-haiku-5-5",
  "claude-sonnet-4-6",
  "claude-sonnet-5-5",
]);

function resolveModel(requested: string | undefined): string {
  if (requested === "claude-sonnet-4-5" || requested === "claude-sonnet-4-5-20250929") return "claude-sonnet-5-5";
  if (requested && MODELS.has(requested)) return requested;
  return "claude-sonnet-5-5";
}

async function rejected(res: Response): Promise<string> {
  let message = "";
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    message = data.error?.message ?? "";
  } catch {
    message = "";
  }
  if (res.status === 401) return "The key was rejected. Check it in Settings.";
  if (res.status === 404) return "That model is no longer available. Generate this sprite again.";
  if (res.status === 429) return "The model is busy. Wait a moment and try this sprite again.";
  if (/credit|billing|balance/i.test(message)) return "The account has no credit for this draw. Check billing, then try this sprite again.";
  return "The model rejected the request. Check the key and try again.";
}

/**
 * Turns a prompt, and the sprite as it is now when given, into indexed pixels:
 * one picture, or several frames. The key is sent only on this
 * request and is never written to disk or logged.
 */
export async function POST(req: NextRequest) {
  let body: { apiKey?: string; prompt?: string; width?: number; height?: number; frames?: number; mode?: string; start?: unknown; model?: string; provider?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  const provider = body.provider === "openai" ? "openai" : "anthropic";
  const model = resolveModel(body.model);
  if (provider === "anthropic" && !apiKey.startsWith("sk-ant-")) {
    return NextResponse.json(
      { error: "Paste an Anthropic API key. It is used for this request only and is not saved." },
      { status: 400 },
    );
  }
  if (provider === "openai" && (!apiKey.startsWith("sk-") || apiKey.startsWith("sk-ant-"))) {
    return NextResponse.json(
      { error: "Paste an OpenAI API key. It is used for this request only and is not saved." },
      { status: 400 },
    );
  }
  const order = readOrder(body);
  if ("error" in order) return NextResponse.json({ error: order.error }, { status: 400 });
  const system = drawSystem(order);
  const message = drawMessage(order);

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let stopped = "";
  try {
    if (provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          max_tokens: MAX_TOKENS.openai,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: message },
          ],
        }),
      });
      if (!res.ok) {
        return NextResponse.json({ error: await rejected(res) }, { status: 502 });
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      text = data.choices?.[0]?.message?.content ?? "";
      stopped = data.choices?.[0]?.finish_reason ?? "";
      inputTokens = data.usage?.prompt_tokens ?? 0;
      outputTokens = data.usage?.completion_tokens ?? 0;
    } else {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: MAX_TOKENS.anthropic,
          system,
          messages: [{ role: "user", content: message }],
        }),
      });
      if (!res.ok) {
        return NextResponse.json({ error: await rejected(res) }, { status: 502 });
      }
      const data = (await res.json()) as { content?: { text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
      text = (data.content ?? []).map((part) => part.text ?? "").join("");
      stopped = data.stop_reason ?? "";
      inputTokens = data.usage?.input_tokens ?? 0;
      outputTokens = data.usage?.output_tokens ?? 0;
    }
  } catch {
    return NextResponse.json({ error: "Could not reach the model." }, { status: 502 });
  }
  // The provider charges for an answer that can't be used, so the tokens always go back.
  const failed = (error: string) => NextResponse.json({ error, inputTokens, outputTokens }, { status: 422 });
  if (stopped === "refusal" || stopped === "content_filter") return failed("The model declined this one. Change the words and try again.");
  if (stopped === "max_tokens" || stopped === "length") return failed("The drawing was too long to finish. Ask for fewer frames or a smaller size.");
  const drawing = readDrawing(text, order);
  if ("error" in drawing) return failed(drawing.error);
  const { palette, frames, repaired } = drawing;
  return NextResponse.json({ grid: { palette, rows: frames[0] }, frames, repaired, inputTokens, outputTokens });
}
