// One question to the user's own AI account. The key comes with each request
// and is never written to disk or logged.

const MODELS = new Set([
  "claude-haiku-4-5",
  "claude-haiku-5-5",
  "claude-sonnet-4-6",
  "claude-sonnet-5-5",
]);

function resolveModel(requested: unknown): string {
  if (typeof requested === "string" && MODELS.has(requested)) return requested;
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
  if (res.status === 404) return "That model is no longer available. Choose another in Settings.";
  if (res.status === 429 || res.status === 529) return "The model is busy. Wait a moment, then try again.";
  if (/credit|billing|balance/i.test(message)) return "Your AI account has no credit for this. Check billing, then try again.";
  return "The model rejected the request. Check the key and try again.";
}

export interface ModelRequest {
  apiKey?: unknown;
  provider?: unknown;
  model?: unknown;
}

export interface ModelQuestion {
  system: string;
  message: string;
  maxTokens: { anthropic: number; openai: number };
  /** Think less before answering. For quick questions, not drawings. */
  quick?: boolean;
}

export type ModelAnswer = { text: string; stopped: "done" | "refused" | "long"; inputTokens: number; outputTokens: number } | { error: string; status: number };

export async function askModel(req: ModelRequest, q: ModelQuestion): Promise<ModelAnswer> {
  const apiKey = typeof req.apiKey === "string" ? req.apiKey.trim() : "";
  const openai = req.provider === "openai";
  if (!openai && !apiKey.startsWith("sk-ant-")) return { error: "Paste an Anthropic API key. It is used for this request only and is not saved.", status: 400 };
  if (openai && (!apiKey.startsWith("sk-") || apiKey.startsWith("sk-ant-"))) return { error: "Paste an OpenAI API key. It is used for this request only and is not saved.", status: 400 };
  const model = resolveModel(req.model);
  try {
    if (openai) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          max_tokens: q.maxTokens.openai,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: q.system }, { role: "user", content: q.message }],
        }),
      });
      if (!res.ok) return { error: await rejected(res), status: 502 };
      const data = (await res.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const why = data.choices?.[0]?.finish_reason;
      return { text: data.choices?.[0]?.message?.content ?? "", stopped: why === "content_filter" ? "refused" : why === "length" ? "long" : "done", inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 };
    }
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: q.maxTokens.anthropic,
        // Haiku 4.5 has no effort setting.
        ...(q.quick && model !== "claude-haiku-4-5" ? { output_config: { effort: "low" } } : {}),
        system: q.system,
        messages: [{ role: "user", content: q.message }],
      }),
    });
    if (!res.ok) return { error: await rejected(res), status: 502 };
    const data = (await res.json()) as { content?: { text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
    return { text: (data.content ?? []).map((part) => part.text ?? "").join(""), stopped: data.stop_reason === "refusal" ? "refused" : data.stop_reason === "max_tokens" ? "long" : "done", inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 };
  } catch {
    return { error: "Could not reach the model.", status: 502 };
  }
}
