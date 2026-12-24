import { NextRequest, NextResponse } from "next/server";
import { drawMessage, drawSystem, readDrawing, readOrder } from "@/core/game/draw-request";
import { askModel, type ModelRequest } from "@/server/model";

/** Room for the drawing and, on models that think first, the thinking. gpt-4o-mini stops at 16,384. */
const MAX_TOKENS = { anthropic: 32_000, openai: 16_000 };

/**
 * Turns a prompt, and the sprite as it is now when given, into indexed pixels:
 * one picture, or several frames. The key is sent only on this
 * request and is never written to disk or logged.
 */
export async function POST(req: NextRequest) {
  let body: ModelRequest & Parameters<typeof readOrder>[0];
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }
  const order = readOrder(body);
  if ("error" in order) return NextResponse.json({ error: order.error }, { status: 400 });
  const answer = await askModel(body, { system: drawSystem(order), message: drawMessage(order), maxTokens: MAX_TOKENS });
  if ("error" in answer) return NextResponse.json({ error: answer.error }, { status: answer.status });
  const { text, stopped, inputTokens, outputTokens } = answer;
  // The provider charges for an answer that can't be used, so the tokens always go back.
  const failed = (error: string) => NextResponse.json({ error, inputTokens, outputTokens }, { status: 422 });
  if (stopped === "refused") return failed("The model declined this one. Change the words and try again.");
  if (stopped === "long") return failed("The drawing was too long to finish. Ask for fewer frames or a smaller size.");
  const drawing = readDrawing(text, order);
  if ("error" in drawing) return failed(drawing.error);
  const { palette, frames, repaired } = drawing;
  return NextResponse.json({ grid: { palette, rows: frames[0] }, frames, repaired, inputTokens, outputTokens });
}
