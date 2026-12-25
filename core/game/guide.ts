// The Game Guide: one short page about how a game should look, sent with every
// AI drawing so a few words are enough. Sections are plain text a person can
// edit; the AI only ever suggests changes.
//
// Framework-agnostic: no React, DOM or storage here. The store is state/guides.ts.

import { slotSpec, type GameSlot, type Handshake } from "./types";

export const GUIDE_SECTIONS = [
  { id: "game", label: "Game", hint: "What kind of game it is, in a line or two." },
  { id: "style", label: "Art style", hint: "Outlines, shapes, detail, mood." },
  { id: "colors", label: "Colors and light", hint: "Which colors to use, and where the light comes from." },
  { id: "sizes", label: "Sizes", hint: "How big each kind of sprite is." },
  { id: "animation", label: "Animation", hint: "How many frames, how fast, how much things move." },
  { id: "ui", label: "Interface and buttons", hint: "How buttons, icons and score pieces look." },
  { id: "naming", label: "Names", hint: "How sprites are named and grouped." },
  { id: "upgrades", label: "Upgrades", hint: "What stays the same and what changes from one upgrade tier to the next." },
  { id: "rules", label: "Do and don't", hint: "Rules every sprite follows." },
] as const;

export type GuideSectionId = (typeof GUIDE_SECTIONS)[number]["id"];

export interface GuideSection {
  text: string;
  /** Suggestions can't be made for a locked section. */
  locked?: boolean;
}

export interface GuideSuggestion {
  id: string;
  section: GuideSectionId;
  text: string;
  /** add: goes after what is there. replace: takes its place. */
  mode: "add" | "replace";
  /** Who suggested it, in words. */
  from: string;
}

export interface GameGuide {
  id: string;
  sections: Partial<Record<GuideSectionId, GuideSection>>;
  suggestions: GuideSuggestion[];
  /** Change notes on kept drawings: the same words on a second sprite become a suggestion. */
  notes?: { text: string; sprites: string[] }[];
}

export const SECTION_MAX = 600;
export const GUIDE_FILE = "GAME_GUIDE.md";

const known = new Set<string>(GUIDE_SECTIONS.map((s) => s.id));
export const isSection = (id: unknown): id is GuideSectionId => typeof id === "string" && known.has(id);
export const sectionLabel = (id: GuideSectionId) => GUIDE_SECTIONS.find((s) => s.id === id)!.label;
export const cleanText = (text: unknown) => (typeof text === "string" ? text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, SECTION_MAX) : "");
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function guideIsEmpty(guide: GameGuide): boolean {
  return !GUIDE_SECTIONS.some((s) => guide.sections[s.id]?.text.trim());
}

/** The guide as one drawing needs it. Names and sizes are left out: the request already says both. */
export function guideForDrawing(guide: GameGuide, about: { category?: string; frames?: number; upgrade?: boolean } = {}): string {
  const want: GuideSectionId[] = ["game", "style", "colors", ...(about.category === "UI" ? (["ui"] as const) : []), ...((about.frames ?? 1) > 1 ? (["animation"] as const) : []), ...(about.upgrade ? (["upgrades"] as const) : []), "rules"];
  return want.flatMap((id) => {
    const text = guide.sections[id]?.text.trim();
    return text ? [`${sectionLabel(id)}: ${text.replace(/\s*\n\s*/g, " ")}`] : [];
  }).join("\n").slice(0, 2400);
}

export function guideMarkdown(guide: GameGuide, name: string): string {
  const parts = GUIDE_SECTIONS.flatMap((s) => {
    const text = guide.sections[s.id]?.text.trim();
    return text ? [`## ${s.label}\n\n${text}`] : [];
  });
  return `# ${name} Game Guide\n\n${parts.join("\n\n")}\n`;
}

/** A label, an id, or close to one ("Colours", "UI", "Do & don't"). */
function sectionFrom(heading: string): GuideSectionId | null {
  const h = heading.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  const exact = GUIDE_SECTIONS.find((s) => s.id === h || s.label.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim() === h);
  if (exact) return exact.id;
  const hints: [RegExp, GuideSectionId][] = [[/\b(colou?rs?|palette|light)/, "colors"], [/\b(ui|interface|buttons?)\b/, "ui"], [/\banimat|\bmotion/, "animation"], [/\b(upgrades?|tiers?)\b/, "upgrades"], [/\bsizes?\b/, "sizes"], [/\b(names?|naming)\b/, "naming"], [/\b(do|don|rules?|avoid)\b/, "rules"], [/\b(style|art|look)\b/, "style"], [/\b(game|overview|about)\b/, "game"]];
  return hints.find(([re]) => re.test(h))?.[1] ?? null;
}

/** Sections from JSON, or from Markdown with a heading for each. Empty when there are none. */
export function readGuide(text: string): Partial<Record<GuideSectionId, string>> {
  const out: Partial<Record<GuideSectionId, string>> = {};
  const json = readJson(text);
  const from = (json?.guide ?? json?.sections ?? json) as Record<string, unknown> | undefined;
  if (from && typeof from === "object" && !Array.isArray(from)) {
    for (const [key, value] of Object.entries(from)) {
      const id = isSection(key) ? key : null;
      const clean = cleanText(Array.isArray(value) ? value.join("\n") : value);
      if (id && clean) out[id] = clean;
    }
    if (Object.keys(out).length) return out;
  }
  for (const block of text.replace(/\r/g, "").split(/^#{1,4}\s+/m).slice(1)) {
    const at = block.indexOf("\n");
    const id = at > 0 ? sectionFrom(block.slice(0, at)) : null;
    const clean = at > 0 ? cleanText(block.slice(at)) : "";
    if (id && clean && !out[id]) out[id] = clean;
  }
  return out;
}

/** The JSON object in a model's or a person's text, with or without a code fence. */
export function readJson(text: string): Record<string, unknown> | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  for (const body of [fenced, text]) {
    const from = body?.indexOf("{") ?? -1, to = body?.lastIndexOf("}") ?? -1;
    if (!body || from < 0 || to <= from) continue;
    try {
      const value: unknown = JSON.parse(body.slice(from, to + 1));
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      /* not this one */
    }
  }
  return null;
}

/** Whether a suggestion says something the guide doesn't already say, for a section that can change. */
export function newSuggestion(guide: GameGuide, s: Pick<GuideSuggestion, "section" | "text">): boolean {
  const section = guide.sections[s.section];
  if (section?.locked || !s.text.trim()) return false;
  if (section && section.text.split(/\n|(?<=[.!?])\s/).some((line) => same(line, s.text))) return false;
  if (section && same(section.text, s.text)) return false;
  return !guide.suggestions.some((x) => x.section === s.section && same(x.text, s.text));
}

export function applySuggestion(guide: GameGuide, id: string): GameGuide {
  const s = guide.suggestions.find((x) => x.id === id);
  if (!s) return guide;
  const now = guide.sections[s.section];
  const suggestions = guide.suggestions.filter((x) => x.id !== id);
  if (now?.locked) return { ...guide, suggestions };
  const text = s.mode === "replace" || !now?.text.trim() ? s.text : `${now.text.trim()}\n${s.text}`;
  return { ...guide, suggestions, sections: { ...guide.sections, [s.section]: { ...now, text: cleanText(text) } } };
}

/** Someone kept a drawing they had asked to change this way. The second sprite makes it look like a rule. */
export function learnFrom(guide: GameGuide, note: string, sprite: string, id: string): GameGuide {
  const text = note.trim().replace(/\s+/g, " ").slice(0, 200);
  if (text.length < 4) return guide;
  const notes = (guide.notes ?? []).slice(-40);
  const at = notes.findIndex((n) => same(n.text, text));
  const sprites = [...new Set([...(at < 0 ? [] : notes[at].sprites), sprite])];
  const next = { ...guide, notes: at < 0 ? [...notes, { text, sprites }] : notes.map((n, i) => (i === at ? { ...n, sprites } : n)) };
  const already = at >= 0 && notes[at].sprites.length >= 2;
  if (sprites.length < 2 || already) return next;
  const wanted = { section: "style" as const, text };
  return newSuggestion(guide, wanted) ? { ...next, suggestions: [...guide.suggestions, { id, ...wanted, mode: "add", from: "You asked for this on more than one sprite" }] } : next;
}

const list = (items: string[], max = 6) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", "));

/** What the sprites themselves say, worked out without AI. */
export function guideFromSprites(name: string, slots: GameSlot[], palette: string[], handshake: Handshake | null): Partial<Record<GuideSectionId, string>> {
  const live = slots.filter((s) => !s.archived);
  if (!live.length) return {};
  const out: Partial<Record<GuideSectionId, string>> = {};
  const groups = [...new Set(live.map((s) => s.category))].map((c) => ({ c, slots: live.filter((s) => s.category === c) }));
  out.game = `${name} has ${live.length} ${live.length === 1 ? "sprite" : "sprites"}: ${groups.map((g) => `${g.slots.length} ${g.c}`).join(", ")}.`;
  const sized = groups.flatMap(({ c, slots: in_ }) => {
    const sizes = [...new Set(in_.filter((s) => s.width > 0 && s.height > 0).map((s) => `${s.width}×${s.height}`))];
    return sizes.length ? [`${c}: ${list(sizes, 5)}`] : [];
  });
  if (sized.length) {
    out.sizes = sized.join("\n");
    const most = Math.max(...live.map((s) => Math.max(s.width, s.height)));
    out.style = `Pixel art, drawn small: the biggest sprite is ${most} pixels on its longest side. Shapes have to read at that size.`;
  }
  if (palette.length) out.colors = `Use only the game's ${palette.length} colors: ${palette.slice(0, 24).join(", ")}${palette.length > 24 ? " and the rest of its palette" : ""}.`;
  const moving = handshake?.sprites.filter((s) => s.type === "frames" && (s.frames?.length ?? 0) > 1) ?? [];
  if (moving.length) {
    const counts = moving.map((s) => s.frames!.length);
    const low = Math.min(...counts), high = Math.max(...counts);
    out.animation = `${list(moving.map((s) => s.name))}: ${low === high ? low : `${low} to ${high}`} frames that loop.`;
  }
  const ui = live.filter((s) => s.category === "UI").map((s) => s.name);
  if (ui.length) out.ui = `Interface sprites: ${list(ui, 10)}.`;
  const names = live.map((s) => s.name);
  const joins = ([".", "_", "-"] as const).filter((j) => names.some((n) => n.includes(j)));
  out.naming = `${names.every((n) => n === n.toLowerCase()) ? "Lower case" : "Mixed case"}${joins.length ? `, words joined with ${joins.map((j) => `"${j}"`).join(" or ")}` : ""}. For example: ${list(names.slice(0, 4))}.`;
  const kept = live.filter((s) => slotSpec(s).type === "code").map((s) => s.name);
  out.rules = `Keep every sprite at its own size. No text inside sprites.${kept.length ? ` The game's code draws ${list(kept)}.` : ""}`;
  return out;
}
