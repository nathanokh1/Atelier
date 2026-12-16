import { NextRequest, NextResponse } from "next/server";

/** One short call to confirm a key. The key is not stored or logged. */
export async function POST(req: NextRequest) {
  let body: { apiKey?: string; provider?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }
  const provider = body.provider === "openai" ? "openai" : "anthropic";
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (provider === "openai") {
    if (!apiKey.startsWith("sk-") || apiKey.startsWith("sk-ant-")) {
      return NextResponse.json({ error: "That key does not look like an OpenAI key." }, { status: 400 });
    }
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) return NextResponse.json({ error: "The key was rejected." }, { status: 502 });
      return NextResponse.json({ ok: true, inputTokens: 0, outputTokens: 0 });
    } catch {
      return NextResponse.json({ error: "Could not reach OpenAI." }, { status: 502 });
    }
  }
  if (!apiKey.startsWith("sk-ant-")) {
    return NextResponse.json({ error: "That key does not look like an Anthropic key." }, { status: 400 });
  }
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5",
        max_tokens: 8,
        messages: [{ role: "user", content: "Reply with the word ok." }],
      }),
    });
    if (!res.ok) return NextResponse.json({ error: "The key was rejected." }, { status: 502 });
    const data = (await res.json()) as { usage?: { input_tokens?: number; output_tokens?: number } };
    return NextResponse.json({
      ok: true,
      inputTokens: data.usage?.input_tokens ?? 0,
      outputTokens: data.usage?.output_tokens ?? 0,
    });
  } catch {
    return NextResponse.json({ error: "Could not reach Anthropic." }, { status: 502 });
  }
}
