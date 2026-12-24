"use client";

// How the Sprite editor's panels are arranged: sizes, what is hidden, and the
// order of the sections on the right. Kept in this browser (or the Mac app) for
// every project, along with any layouts the user saved by name.

import { create } from "zustand";

export const PANELS = ["nav", "tools", "side", "timeline"] as const;
export type PanelId = (typeof PANELS)[number];
export const PANEL_LABEL: Record<PanelId, string> = { nav: "Project menu", tools: "Tools", side: "Sprite panels", timeline: "Timeline" };

export const SECTIONS = ["sprite", "preview", "palette", "layers", "animator", "draft"] as const;
export type SectionId = (typeof SECTIONS)[number];

export interface PanelLayout {
  nav: number;
  tools: number;
  side: number;
  /** null: as tall as its rows need. */
  timeline: number | null;
  hidden: PanelId[];
  order: SectionId[];
  collapsed: SectionId[];
  /** Sections the user gave a height; the rest fit their contents. */
  heights: Partial<Record<SectionId, number>>;
}

export const LIMITS = {
  nav: [160, 420],
  tools: [56, 188],
  side: [276, 640],
  timeline: [84, 700],
  section: [60, 900],
} as const;

/** One tool column is 44px wide, plus the rail's own edges. */
export const toolColumns = (width: number) => Math.max(1, Math.round((width - 12) / 44));
export const snapTools = (width: number) => 12 + 44 * toolColumns(width);

export const DEFAULT_LAYOUT: PanelLayout = { nav: 208, tools: 56, side: 288, timeline: null, hidden: [], order: [...SECTIONS], collapsed: ["animator", "draft"], heights: {} };

export const PRESETS: { name: string; hint: string; layout: PanelLayout }[] = [
  { name: "Default", hint: "How Atelier comes", layout: DEFAULT_LAYOUT },
  { name: "Big canvas", hint: "Just the tools and your sprite", layout: { ...DEFAULT_LAYOUT, hidden: ["nav", "side", "timeline"] } },
  { name: "Animation", hint: "Tall Timeline, large preview", layout: { ...DEFAULT_LAYOUT, side: 340, timeline: 240, hidden: ["nav"], order: ["preview", "animator", "sprite", "palette", "layers", "draft"], collapsed: ["draft"], heights: { preview: 260 } } },
  { name: "Color and layers", hint: "Wide palette and layers on top", layout: { ...DEFAULT_LAYOUT, side: 400, order: ["palette", "layers", "preview", "sprite", "animator", "draft"] } },
];

export interface SavedLayout {
  name: string;
  layout: PanelLayout;
}

const KEY = "atelier-panels";

const clamp = (value: unknown, [min, max]: readonly [number, number], fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : fallback;
const known = <T extends string>(value: unknown, all: readonly T[]): T[] => (Array.isArray(value) ? all.filter((id) => value.includes(id)) : []);

/** Make a stored layout safe to use, whatever is in it. */
export function normalizeLayout(value: unknown): PanelLayout {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<PanelLayout>;
  const given = Array.isArray(raw.order) ? [...new Set(raw.order)].filter((id) => SECTIONS.includes(id)) : [];
  const heights: PanelLayout["heights"] = {};
  for (const id of SECTIONS) {
    const h = raw.heights?.[id];
    if (typeof h === "number" && Number.isFinite(h)) heights[id] = clamp(h, LIMITS.section, 200);
  }
  return {
    nav: clamp(raw.nav, LIMITS.nav, DEFAULT_LAYOUT.nav),
    tools: snapTools(clamp(raw.tools, LIMITS.tools, DEFAULT_LAYOUT.tools)),
    side: clamp(raw.side, LIMITS.side, DEFAULT_LAYOUT.side),
    timeline: typeof raw.timeline === "number" ? clamp(raw.timeline, LIMITS.timeline, 200) : null,
    hidden: known(raw.hidden, PANELS),
    order: [...given, ...SECTIONS.filter((id) => !given.includes(id))],
    collapsed: Array.isArray(raw.collapsed) ? known(raw.collapsed, SECTIONS) : [...DEFAULT_LAYOUT.collapsed],
    heights,
  };
}

export const sameLayout = (a: PanelLayout, b: PanelLayout) => JSON.stringify(normalizeLayout(a)) === JSON.stringify(normalizeLayout(b));

/** Put a section just before another, or last. */
export function moveBefore(order: SectionId[], id: SectionId, before: SectionId | null): SectionId[] {
  if (id === before) return order;
  const rest = order.filter((x) => x !== id);
  const at = before ? rest.indexOf(before) : rest.length;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

interface PanelState {
  layout: PanelLayout;
  saved: SavedLayout[];
  load(): void;
  change(patch: Partial<PanelLayout>): void;
  setHeight(id: SectionId, height: number | null): void;
  toggleSection(id: SectionId): void;
  togglePanel(id: PanelId): void;
  save(name: string): void;
  forget(name: string): void;
}

export const usePanels = create<PanelState>((set, get) => {
  const put = (next: Partial<Pick<PanelState, "layout" | "saved">>) => {
    set(next);
    try {
      localStorage.setItem(KEY, JSON.stringify({ layout: get().layout, saved: get().saved }));
    } catch {
      // Storage is full or blocked: the layout still works until this closes.
    }
  };
  const flip = <T,>(list: T[], id: T) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return {
    layout: DEFAULT_LAYOUT,
    saved: [],
    load: () => {
      try {
        const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { layout?: unknown; saved?: unknown } | null;
        if (!raw) return;
        const saved = Array.isArray(raw.saved) ? (raw.saved as SavedLayout[]).filter((s) => s && typeof s.name === "string") : [];
        set({ layout: normalizeLayout(raw.layout), saved: saved.map((s) => ({ name: s.name, layout: normalizeLayout(s.layout) })) });
      } catch {
        // Unreadable: start from the default.
      }
    },
    change: (patch) => put({ layout: normalizeLayout({ ...get().layout, ...patch }) }),
    setHeight: (id, height) => {
      const heights = { ...get().layout.heights };
      if (height === null) delete heights[id];
      else heights[id] = height;
      get().change({ heights });
    },
    toggleSection: (id) => get().change({ collapsed: flip(get().layout.collapsed, id) }),
    togglePanel: (id) => get().change({ hidden: flip(get().layout.hidden, id) }),
    save: (name) => put({ saved: [...get().saved.filter((s) => s.name !== name), { name, layout: get().layout }] }),
    forget: (name) => put({ saved: get().saved.filter((s) => s.name !== name) }),
  };
});
