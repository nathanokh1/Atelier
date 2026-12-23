/** Grades one AI-drawn sprite. Pure checks, so the grader itself is unit tested. */
export interface EvalCase {
  id: string;
  prompt: string;
  width: number;
  height: number;
  /** The prompt asks for a see-through background. */
  transparent: boolean;
  /** A color family that must cover a fair share of the drawing. */
  hue?: "red" | "green" | "blue" | "yellow";
}

export interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

export const CASES: EvalCase[] = [
  { id: "ball-8", prompt: "A small round blue ball with a white shine, transparent background", width: 8, height: 8, transparent: true, hue: "blue" },
  { id: "coin-16", prompt: "A gold coin seen from the front, dark outline, transparent background", width: 16, height: 16, transparent: true, hue: "yellow" },
  { id: "pill-16x8", prompt: "A green power-up capsule lying on its side, dark outline, transparent background", width: 16, height: 8, transparent: true, hue: "green" },
  { id: "heart-16", prompt: "A red heart with a small highlight, transparent background", width: 16, height: 16, transparent: true, hue: "red" },
  { id: "brick-16x8", prompt: "A red brick tile that fills the whole canvas, lighter top edge, darker bottom edge", width: 16, height: 8, transparent: false, hue: "red" },
  { id: "slime-32", prompt: "A green slime monster facing the viewer, two eyes, dark outline, transparent background", width: 32, height: 32, transparent: true, hue: "green" },
];

const HEX = /^#[0-9a-f]{6}$/i;

function hueOf(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 40) return "gray";
  if (max === b) return "blue";
  if (max === g) return r > g * 0.8 ? "yellow" : "green";
  return g > r * 0.55 ? "yellow" : "red";
}

export function score(c: EvalCase, grid: { palette: string[]; rows: string[] }): Check[] {
  const { palette, rows } = grid;
  const badRows = rows.filter((r) => typeof r !== "string" || [...r].length !== c.width).length;
  const cells = rows.flatMap((r) => [...String(r)].map((ch) => parseInt(ch, 16)));
  const drawn = cells.filter((n) => !Number.isNaN(n));
  const missing = drawn.filter((n) => !palette[n]).length;
  const counts = new Map<string, number>();
  for (const n of drawn) if (HEX.test(palette[n] ?? "")) counts.set(hueOf(palette[n]), (counts.get(hueOf(palette[n])) ?? 0) + 1);
  const corners = [rows[0]?.[0], rows[0]?.[c.width - 1], rows[rows.length - 1]?.[0], rows[rows.length - 1]?.[c.width - 1]];
  const clear = corners.filter((ch) => ch !== undefined && Number.isNaN(parseInt(ch, 16))).length;
  const checks: Check[] = [
    { name: "size", pass: rows.length === c.height && badRows === 0, detail: `${rows.length} of ${c.height} rows, ${badRows} the wrong width` },
    { name: "palette", pass: palette.length > 0 && palette.length <= 16 && palette.every((p) => HEX.test(p)) && missing === 0, detail: `${palette.length} colors, ${missing} pixels use a missing one` },
    { name: "drawn", pass: new Set(drawn).size >= 2 && drawn.length >= c.width * c.height * 0.2, detail: `${drawn.length} pixels in ${new Set(drawn).size} colors` },
    c.transparent
      ? { name: "background", pass: clear >= 3, detail: `${clear} of 4 corners see-through` }
      : { name: "background", pass: drawn.length === c.width * c.height, detail: `${drawn.length} of ${c.width * c.height} pixels filled` },
  ];
  if (c.hue) {
    const share = (counts.get(c.hue) ?? 0) / Math.max(1, drawn.length);
    checks.push({ name: "color", pass: share >= 0.25, detail: `${Math.round(share * 100)}% ${c.hue}` });
  }
  return checks;
}
