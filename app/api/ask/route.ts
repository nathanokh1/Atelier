import { NextRequest, NextResponse } from "next/server";
import { ASK_KINDS, ASK_LIMIT, ASK_TOKENS, askMessage, askSystem, type AskKind } from "@/core/assist/requests";
import { readJson } from "@/core/game/guide";
import { askModel, type ModelRequest } from "@/server/model";

/** A question that isn't a drawing: a list of sprites, a Game Guide, or Ask Atelier. The key is used once and never kept. */
export async function POST(req: NextRequest) {
  let body: ModelRequest & { kind?: AskKind; context?: unknown; request?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }
  const { kind } = body;
  const request = String(body.request ?? "").slice(0, 8000);
  if (!kind || !ASK_KINDS.includes(kind) || !request.trim()) return NextResponse.json({ error: "Nothing was asked." }, { status: 400 });
  const max = ASK_TOKENS[kind];
  const answer = await askModel(body, { system: askSystem(kind), message: askMessage(String(body.context ?? "").slice(0, ASK_LIMIT), request), maxTokens: { anthropic: max, openai: max }, quick: true });
  if ("error" in answer) return NextResponse.json({ error: answer.error }, { status: answer.status });
  const { text, stopped, inputTokens, outputTokens } = answer;
  const failed = (error: string) => NextResponse.json({ error, inputTokens, outputTokens }, { status: 422 });
  if (stopped === "refused") return failed("The model declined this one. Change the words and try again.");
  if (stopped === "long") return failed("The answer was too long to finish. Ask for less at once.");
  const json = readJson(text);
  return json ? NextResponse.json({ answer: json, inputTokens, outputTokens }) : failed(kind === "upgrades" ? "Couldn't read the ideas. Try again." : "The model's answer couldn't be read. Try again.");
}
