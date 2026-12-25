// Guided upgrades, step 2: how each tier is made, and what it adds up to.
//
// Framework-agnostic: no React, DOM or storage here.

import type { GuidedPick, GuidedRun, GuidedStep, GuidedTier } from "./guided";
import { shiftColors, type LookMethod, type SHIFTS } from "./upgrades";

const COLOR = /\b(colou?rs?|recolou?r(ed)?|tint(ed)?|hues?|shades?|bright(er)?|dark(er)?|light(er)?|warm(er)?|cool(er)?|pal(e|er)|deep(er)?|rich(er)?|white|black|gr[ae]y|red|orange|yellow|green|blue|purple|violet|pink|teal|cyan|brown|copper|bronze|silver|gold(en)?|platinum|icy|fiery|neon)\b/i;
/** Something laid over the sprite. */
const ADD = /\b(add(s|ed|ing)?|gains?|wears?|plus|extra|rings?|halos?|aura|sparks?|sparkles?|embers?|glow(s|ing)?|crown|cape|badge|stars?|gems?|bubbles?|smoke|stripes?|runes?|studs?)\b/i;
/** Its outline or movement changes, so neither colors nor a piece on top will do. */
const SHAPE = /\b(big(ger)?|larg(e|er)|small(er)?|long(er)?|short(er)?|thick(er)?|thin(ner)?|tall(er)?|wid(e|er)|shap(e|es|ed)|fork(s|ed)?|facets?|spik(es?|y)|sharp(er)?|round(er)?|flicker(s|ing)?|fast(er)?|spin(s|ning)?|redraw(n)?|new (body|form|outline))\b/i;

/**
 * The cheapest way that fits what the tier should look like: Recolor when only
 * colors change, Add-on when something is laid on top, Redraw for the rest.
 * While AI may not pick Redraw, the rest is a Recolor.
 */
export function pickMethod(tier: Pick<GuidedTier, "look" | "colors" | "extra">, mayRedraw: boolean): LookMethod {
  const { look } = tier;
  if (tier.extra) return "add-on";
  const shape = SHAPE.test(look), add = ADD.test(look);
  if (shape && mayRedraw) return "ai";
  if (add) return "add-on";
  if (tier.colors || COLOR.test(look)) return "recolor";
  return mayRedraw ? "ai" : "recolor";
}

/** Fill in the methods AI picks. One the user picked stays. The first tier is the art as it is. */
export function withMethods(run: GuidedRun, mayRedraw: boolean): GuidedRun {
  return { ...run, picks: run.picks.map((p) => ({ ...p, tiers: p.tiers.map((t, i) => (!i || (t.method && t.by !== "ai") ? t : { ...t, method: pickMethod(t, mayRedraw), by: "ai" as const })) })) };
}

/** Why a pick can't start yet, or null. */
export function pickProblem(pick: Pick<GuidedPick, "tiers" | "max" | "drivenBy">): string | null {
  const levels = pick.tiers.map((t) => t.from);
  const at = levels.findIndex((n, i) => i > 0 && n <= levels[i - 1]);
  if (at > 0) return `T${at + 1} has to start after level ${levels[at - 1]}, where T${at} starts.`;
  if (pick.max && levels.at(-1)! > pick.max) return `${pick.drivenBy} stops at level ${pick.max}, so T${levels.length} would never show.`;
  return null;
}

export interface Switch {
  tiers: { idea: string; depth: number }[];
  /** Cents. */
  saves: number;
}

/** The fewest tiers to make a Recolor so the plan costs `over` cents less: the dearest first. A first drawing can't be a recolor. */
export function switchesToFit(steps: GuidedStep[], over: number): Switch {
  const cost = new Map<string, { idea: string; depth: number; cents: number }>();
  for (const s of steps) {
    if (s.state === "parked" || s.depth < 2 || !s.cents) continue;
    const key = `${s.idea} ${s.depth}`;
    const now = cost.get(key) ?? { idea: s.idea, depth: s.depth, cents: 0 };
    cost.set(key, { ...now, cents: now.cents + s.cents });
  }
  const out: Switch = { tiers: [], saves: 0 };
  for (const { idea, depth, cents } of [...cost.values()].sort((a, b) => b.cents - a.cents)) {
    if (out.saves >= over) break;
    out.tiers.push({ idea, depth });
    out.saves += cents;
  }
  return out;
}

export function toRecolor(run: GuidedRun, tiers: Switch["tiers"]): GuidedRun {
  return { ...run, picks: run.picks.map((p) => ({ ...p, tiers: p.tiers.map((t, i): GuidedTier => {
    if (!tiers.some((s) => s.idea === p.idea && s.depth === i + 1)) return t;
    const { by: _, ...rest } = t;
    return { ...rest, method: "recolor" };
  }) })) };
}

/**
 * The colors a Recolor step starts with: the ones suggested, carried through
 * the tiers before it, else a shift that fits the words. The user can change them.
 */
export function swapsFor(tiers: GuidedTier[], depth: number, has: string[], palette: string[]): Record<string, string> {
  const tier = tiers[depth - 1];
  const swaps: Record<string, string> = {};
  for (const [was, to] of Object.entries(tier?.colors ?? {})) {
    let now = was;
    // Suggested from the first tier's colors, which a tier in between may have changed.
    if (!has.includes(now)) for (const between of tiers.slice(1, depth - 1)) now = between.colors?.[was] ?? between.colors?.[now] ?? now;
    if (has.includes(now) && now !== to) swaps[now] = to;
  }
  if (Object.keys(swaps).length || !tier) return swaps;
  const look = tier.look;
  const shift: keyof typeof SHIFTS = /\b(dark|deep|black)/i.test(look) ? "darker" : /\b(cool|cold|ic[ye]|blue|silver|frost)/i.test(look) ? "cooler" : /\b(warm|gold|red|orange|fier?[ye]|copper|bronze)/i.test(look) ? "warmer" : "brighter";
  const next = shiftColors(has, shift, palette);
  return Object.fromEntries(has.flatMap((c, i) => (next[i] === c ? [] : [[c, next[i]]])));
}
