/**
 * Draws the eval sprites with a real key and grades them:
 *   ANTHROPIC_API_KEY=... npm run eval:ai            (Sonnet)
 *   ANTHROPIC_API_KEY=... npm run eval:ai -- haiku
 * Goes through Atelier's own draft route, so it tests the prompt the app uses.
 * Spends real money: 6 draws. Writes TestResults/ai-eval/index.html to look at.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { POST } from "../../app/api/sprite-draft/route";
import { CASES, score, type Check } from "./score";

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error("Set ANTHROPIC_API_KEY for this command. Nothing was sent.");
  process.exit(1);
}
// The same model IDs the app sends (components/home/ai-draw.ts).
const model = process.argv.includes("haiku") ? "claude-haiku-4-5" : "claude-sonnet-5-5";

async function main() {
const results = await Promise.all(CASES.map(async (c) => {
  const res = await POST(new NextRequest("http://localhost/api/sprite-draft", { method: "POST", body: JSON.stringify({ apiKey, provider: "anthropic", model, prompt: c.prompt, width: c.width, height: c.height }) }));
  const data = (await res.json()) as { error?: string; grid?: { palette: string[]; rows: string[] }; repaired?: number; inputTokens?: number; outputTokens?: number };
  const checks: Check[] = data.grid ? score(c, data.grid) : [{ name: "answer", pass: false, detail: data.error ?? "no drawing" }];
  // The route pads or trims rows that are a pixel or two off, so say when it had to.
  if (data.grid) checks.push({ name: "exact", pass: !data.repaired, detail: `${data.repaired ?? 0} rows needed fixing` });
  return { c, data, checks };
}));

let passed = 0;
let total = 0;
for (const { c, checks } of results) {
  for (const k of checks) {
    total++;
    if (k.pass) passed++;
    console.log(`${k.pass ? "PASS" : "FAIL"}  ${c.id.padEnd(12)} ${k.name.padEnd(11)} ${k.detail}`);
  }
}
const sum = (key: "inputTokens" | "outputTokens") => results.reduce((n, r) => n + (r.data[key] ?? 0), 0);
console.log(`\n${passed} of ${total} checks passed with ${model}. ${sum("inputTokens")} input and ${sum("outputTokens")} output tokens.`);

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
const svg = (w: number, h: number, g?: { palette: string[]; rows: string[] }) =>
  `<svg viewBox="0 0 ${w} ${h}" width="${w * 10}" shape-rendering="crispEdges">${(g?.rows ?? []).flatMap((r, y) => [...r].map((ch, x) => { const color = g!.palette[parseInt(ch, 16)]; return color ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${esc(color)}"/>` : ""; })).join("")}</svg>`;
mkdirSync("TestResults/ai-eval", { recursive: true });
writeFileSync("TestResults/ai-eval/index.html", `<!doctype html><meta charset="utf-8"><title>AI drawings</title><style>body{font:15px system-ui;margin:24px;background:#eee}article{display:inline-block;vertical-align:top;margin:0 24px 24px 0;max-width:330px}svg{background:repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/20px 20px}</style><h1>${esc(model)}: ${passed} of ${total}</h1>${results.map(({ c, data, checks }) => `<article>${svg(c.width, c.height, data.grid)}<h3>${c.id}</h3><p>${esc(c.prompt)}</p><ul>${checks.map((k) => `<li>${k.pass ? "✓" : "✗"} ${k.name}: ${esc(k.detail)}</li>`).join("")}</ul></article>`).join("")}`);
console.log("Pictures: TestResults/ai-eval/index.html");
process.exitCode = passed === total ? 0 : 1;
}
void main();
