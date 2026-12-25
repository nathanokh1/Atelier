// Guided upgrades, step 1: what the AI reads, what it is asked, and how its
// answer becomes ideas. One text call; nothing is drawn here.
//
// Framework-agnostic: no React, DOM or storage here. The caller is state/guided-ideas.ts.

import type { GameGuide } from "./guide";
import type { GuidedIdea, GuidedTier } from "./guided";
import type { HandshakeStat } from "./types";
import { nearestColor } from "./upgrades";

export const NOTES_FILE = "GAME_NOTES.md";

export interface IdeaSprite {
  id: string;
  name: string;
  category: string;
  width: number;
  height: number;
  frames: number;
  animations: string[];
  /** False for one the game's code draws, or an empty one. */
  drawn: boolean;
  /** The colors in its pixels, most used first. */
  colors: string[];
  /** Upgrade tiers it has, first one included: "from level 10: silver". */
  tiers: string[];
}

/** The four things the AI reads. */
export interface IdeaSource {
  game: string;
  /** The Game Guide as Markdown. Empty when there is none. */
  guide: string;
  sprites: IdeaSprite[];
  stats: HandshakeStat[];
  palette: string[];
  notes: { name: string; text: string }[];
}

export const IDEAS_SHAPE = '{"ideas":[{"name":"Coin","group":"Money","sprite":"coin","stat":"Coin value","hasStartingArt":true,"tiers":[{"from":0,"look":"as it is now"},{"from":10,"look":"silver","colors":{"#c0392b":"#bdc3c7"}},{"from":25,"look":"add a sparkle","addOn":"sparkle"}]}]}';

export const IDEAS_RULES = [
  "An idea is one sprite that gets better looks as a stat in the game levels up. At most 8 ideas, the best first, and one idea for each sprite.",
  "sprite is the exact name from the sprite list. Name a new one only for something the game clearly has that isn't in the list, with hasStartingArt false.",
  "group is a word or two shared by things that level up together. stat is one of the game's stats, as written, when there is a list.",
  "Usually 4 tiers. The first is the art as it is now, from level 0. Levels are 0, 10, 25 and 40 unless the stat stops earlier; then fit them in.",
  "look is one short line, 8 words at most, that says what changes from the tier before. Each tier adds one new thing.",
  "When only colors change, give colors: colors the sprite has now, each to a color from the game's palette. When something is added on top and the sprite list already has it, give that sprite's name as addOn.",
  "Follow the Game Guide. Don't repeat tiers that already exist: leave a finished sprite out, or keep its tiers and add to them. Leave out things that shouldn't change. No good ideas means an empty list.",
];

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

/** Everything the AI reads, shortest first, so a long notes file can only cut itself short. */
export function ideasContext(source: IdeaSource, limit = 40_000): string {
  const sprite = (s: IdeaSprite) => [
    `- ${s.name} (${s.category}, ${s.width}x${s.height}, ${s.frames} frame${s.frames === 1 ? "" : "s"})`, `animations: ${s.animations.join(", ")}`, s.drawn ? "drawn" : "no art yet",
    ...(s.colors.length ? [`colors: ${s.colors.slice(0, 8).join(" ")}`] : []), ...(s.tiers.length > 1 ? [`upgrade tiers it has: ${s.tiers.join("; ")}`] : []),
  ].join("; ");
  const head = [
    `Game: ${source.game}`,
    `Game Guide:\n${source.guide.trim() || "(none)"}`,
    `Stats that level up:\n${source.stats.map((s) => `- ${s.name}${s.max ? ` (stops at level ${s.max})` : ""}`).join("\n") || "(not listed)"}`,
    `Palette: ${source.palette.join(" ") || "(any color)"}`,
    `Sprites:\n${source.sprites.map(sprite).join("\n") || "(none)"}`,
  ].join("\n\n");
  const room = Math.max(0, limit - head.length - 200);
  const each = Math.floor(room / Math.max(1, source.notes.length)) - 100;
  const notes = each > 100 ? source.notes.map((n) => `--- ${n.name}\n${cut(n.text, each)}`).join("\n\n") : "";
  return cut(`${head}\n\nGame notes:\n${notes || "(none)"}`, limit);
}

export const ideasRequest = (note: string): string => ["Suggest upgrade lines for this game.", ...(note.trim() ? [`From the person making it: ${note.trim()}`] : [])].join("\n");

const LEVELS = [0, 10, 25, 40, 60, 80, 100];

/** Levels that only go up, from 0, and fit under the stat's last one. */
export function fitLevels(wanted: unknown[], max?: number): number[] {
  const out: number[] = [];
  for (const [i, want] of wanted.entries()) {
    const before = out.at(-1);
    if (before === undefined) { out.push(0); continue; }
    const n = typeof want === "number" && Number.isFinite(want) ? Math.round(want) : NaN;
    out.push(n > before ? n : LEVELS.find((l, at) => l > before && at >= i) ?? before + 25);
  }
  if (!max || out.at(-1)! <= max) return out;
  // Too many tiers for so few levels: one each, as far as they go.
  const fits = out.slice(0, max + 1);
  return fits.map((_, i) => (fits.length < 2 ? 0 : Math.round((i * max) / (fits.length - 1))));
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Ideas from the AI's answer. What it says about the project is checked, not
 * trusted: sprites, stats, colors and starting art come from the project.
 * Null when the answer isn't a list of ideas at all.
 */
export function readIdeas(answer: Record<string, unknown>, source: IdeaSource, makeId: () => string): GuidedIdea[] | null {
  if (!Array.isArray(answer.ideas)) return null;
  const used = new Set<string>();
  const ideas = (answer.ideas as Record<string, unknown>[]).flatMap((raw): GuidedIdea[] => {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.tiers)) return [];
    const wanted = text(raw.sprite, 60) || text(raw.name, 60);
    const sprite = source.sprites.find((s) => same(s.name, wanted));
    const name = text(raw.name, 40) || wanted;
    const key = (sprite?.name ?? wanted).toLowerCase();
    const tiers = (raw.tiers as Record<string, unknown>[]).filter((t) => t && typeof t === "object").slice(0, 8);
    if (!key || used.has(key) || tiers.length < 2) return [];
    const said = text(raw.stat, 40);
    const stat = source.stats.find((s) => same(s.name, said));
    const levels = fitLevels(tiers.map((t) => t.from), stat?.max);
    if (levels.length < 2) return [];
    used.add(key);
    return [{
      id: makeId(), name, group: text(raw.group, 30), sprite: sprite?.name ?? wanted, drivenBy: stat?.name ?? (said || "Level"), ...(stat?.max ? { max: stat.max } : {}), hasArt: Boolean(sprite?.drawn),
      tiers: levels.map((from, i): GuidedTier => {
        const t = tiers[i];
        const colors = i && sprite && t.colors && typeof t.colors === "object" ? Object.fromEntries(Object.entries(t.colors).flatMap(([was, now]) => {
          const mine = sprite.colors.find((c) => same(c, was));
          if (!mine || typeof now !== "string" || !/^#[0-9a-f]{6}$/i.test(now)) return [];
          const to = source.palette.length ? nearestColor(now, source.palette) : now.toLowerCase();
          return same(to, mine) ? [] : [[mine, to]];
        })) : {};
        const extra = i ? source.sprites.find((s) => s.drawn && s !== sprite && same(s.name, text(t.addOn, 60))) : undefined;
        return { from, look: text(t.look, 120) || (i ? "" : "as it is now"), ...(Object.keys(colors).length ? { colors } : {}), ...(extra ? { extra: extra.id } : {}) };
      }),
    }];
  });
  // Answers full of things that aren't ideas are as unreadable as no list.
  return ideas.length || !answer.ideas.length ? ideas : null;
}

/** What the guide is missing for good upgrade ideas. Never a reason to stop. */
export function thinGuide(guide: Pick<GameGuide, "sections">): { thin: boolean; rules: boolean; colors: boolean } {
  const rules = !guide.sections.upgrades?.text.trim(), colors = !guide.sections.colors?.text.trim();
  return { thin: rules || colors, rules, colors };
}
