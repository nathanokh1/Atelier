import { NextRequest, NextResponse } from "next/server";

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

function pixelSize(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return 16;
  return Math.max(1, Math.min(64, Math.round(n)));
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
 * Turns a prompt into an indexed pixel grid. The key is sent only on this
 * request and is never written to disk or logged.
 */
export async function POST(req: NextRequest) {
  let body: { apiKey?: string; prompt?: string; width?: number; height?: number; model?: string; provider?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  const width = pixelSize(body.width);
  const height = pixelSize(body.height);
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
  const prompt = String(body.prompt || "").slice(0, 2000);
  const system = [
    "You draw pixel art as data, not as an image.",
    `Return only JSON: {"palette":["#rrggbb"],"rows":["..."]}.`,
    `rows must contain exactly ${height} strings.`,
    `Each string must contain exactly ${width} characters.`,
    "Each character is a hex digit 0-9 or a-f indexing the palette.",
    "Use at most 16 colors. No markdown.",
  ].join(" ");

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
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
          max_tokens: 4000,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt || "A small game sprite." },
          ],
        }),
      });
      if (!res.ok) {
        return NextResponse.json({ error: await rejected(res) }, { status: 502 });
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      text = data.choices?.[0]?.message?.content ?? "";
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
          max_tokens: 4000,
          system,
          messages: [{ role: "user", content: prompt || "A small game sprite." }],
        }),
      });
      if (!res.ok) {
        return NextResponse.json({ error: await rejected(res) }, { status: 502 });
      }
      const data = (await res.json()) as { content?: { text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      text = (data.content ?? []).map((part) => part.text ?? "").join("");
      inputTokens = data.usage?.input_tokens ?? 0;
      outputTokens = data.usage?.output_tokens ?? 0;
    }
  } catch {
    return NextResponse.json({ error: "Could not reach the model." }, { status: 502 });
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return NextResponse.json({ error: "The model did not return a pixel grid." }, { status: 422 });
  }
  try {
    const grid = JSON.parse(text.slice(start, end + 1)) as { palette?: string[]; rows?: string[] };
    if (!Array.isArray(grid.palette) || !Array.isArray(grid.rows) || grid.rows.length !== height) {
      return NextResponse.json({ error: "The pixel grid was the wrong size." }, { status: 422 });
    }
    return NextResponse.json({
      grid: { palette: grid.palette, rows: grid.rows },
      inputTokens,
      outputTokens,
    });
  } catch {
    return NextResponse.json({ error: "The pixel grid could not be read." }, { status: 422 });
  }
}
