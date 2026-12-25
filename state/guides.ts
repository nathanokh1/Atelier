"use client";

// Every project's Game Guide (core/game/guide.ts), in this browser or the Mac
// app. A guide has its own id, so several projects can share one: change it in
// one and it changes in all of them.

import { GUIDE_FILE, GUIDE_SECTIONS, applySuggestion, cleanText, guideForDrawing, guideIsEmpty, guideMarkdown, learnFrom, newSuggestion, readGuide, type GameGuide, type GuideSectionId, type GuideSuggestion } from "@/core/game/guide";
import { readFolderFile, writeFile } from "./game-folder";
import { getProject, loadProjects, newId, onProjectsChange } from "./projects";

const KEY = "atelier-guides-v1";
const EVENT = "atelier-guides-changed";

interface Store {
  guides: Record<string, GameGuide>;
  /** Project id to guide id. */
  links: Record<string, string>;
  /** The text of each project's GAME_GUIDE.md last time Atelier read or wrote it. */
  files: Record<string, string>;
}

function load(): Store {
  const empty: Store = { guides: {}, links: {}, files: {} };
  if (typeof localStorage === "undefined") return empty;
  try {
    return { ...empty, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Store>) };
  } catch {
    return empty;
  }
}

function save(store: Store): void {
  // A guide no project uses any more is gone.
  const alive = new Set(loadProjects().map((p) => p.id));
  const links = Object.fromEntries(Object.entries(store.links).filter(([project]) => alive.has(project)));
  const used = new Set(Object.values(links));
  const guides = Object.fromEntries(Object.entries(store.guides).filter(([id]) => used.has(id)));
  const files = Object.fromEntries(Object.entries(store.files).filter(([project]) => alive.has(project)));
  localStorage.setItem(KEY, JSON.stringify({ guides, links, files }));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

export function onGuidesChange(fn: () => void): () => void {
  const storage = (e: StorageEvent) => { if (e.key === KEY) fn(); };
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", storage);
  const off = onProjectsChange(fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", storage);
    off();
  };
}

/** The project's guide. A project without one gets an empty one, holding its old "Project brief" if it had any. */
export function loadGuide(projectId: string): GameGuide {
  const store = load();
  const found = store.guides[store.links[projectId] ?? ""];
  if (found) return found;
  const brief = cleanText(getProject(projectId)?.brief);
  return { id: `new-${projectId}`, sections: brief ? { style: { text: brief } } : {}, suggestions: [] };
}

function put(projectId: string, guide: GameGuide): void {
  const store = load();
  const id = store.guides[guide.id] ? guide.id : newId();
  save({ ...store, guides: { ...store.guides, [id]: { ...guide, id } }, links: { ...store.links, [projectId]: id } });
}

const change = (projectId: string, fn: (guide: GameGuide) => GameGuide) => put(projectId, fn(loadGuide(projectId)));

export function setSection(projectId: string, section: GuideSectionId, text: string): void {
  change(projectId, (g) => ({ ...g, sections: { ...g.sections, [section]: { ...g.sections[section], text: cleanText(text) } } }));
}

export function setSectionLocked(projectId: string, section: GuideSectionId, locked: boolean): void {
  change(projectId, (g) => ({ ...g, sections: { ...g.sections, [section]: { text: g.sections[section]?.text ?? "", ...(locked ? { locked } : {}) } } }));
}

/** Put changes forward for someone to approve. Returns how many are new. */
export function suggest(projectId: string, sections: Partial<Record<GuideSectionId, string>>, from: string, mode: GuideSuggestion["mode"] = "replace"): number {
  let added = 0;
  change(projectId, (g) => {
    let next = g;
    for (const [section, text] of Object.entries(sections) as [GuideSectionId, string][]) {
      const wanted = { section, text: cleanText(text) };
      if (!newSuggestion(next, wanted)) continue;
      // A newer idea from the same place takes the older one's place.
      const rest = next.suggestions.filter((s) => !(s.section === section && s.from === from && s.mode === "replace" && mode === "replace"));
      next = { ...next, suggestions: [...rest, { id: newId(), ...wanted, mode, from }] };
      added++;
    }
    return next;
  });
  return added;
}

export const approve = (projectId: string, id: string) => change(projectId, (g) => applySuggestion(g, id));
export const approveAll = (projectId: string) => change(projectId, (g) => g.suggestions.reduce((all, s) => applySuggestion(all, s.id), g));
export const dismiss = (projectId: string, id: string) => change(projectId, (g) => ({ ...g, suggestions: g.suggestions.filter((s) => s.id !== id) }));

/** What a drawing for this project is told. Empty when there is no guide. */
export function guideText(projectId: string | undefined, about: { category?: string; frames?: number; upgrade?: boolean } = {}): string {
  return projectId ? guideForDrawing(loadGuide(projectId), about) : "";
}

/** A drawing was kept: note what was asked for, in case it turns out to be a rule. */
export function learnFromKeep(projectId: string, note: string | undefined, sprite: string): void {
  if (!note || note === "More frames" || note === "New version") return;
  const before = loadGuide(projectId);
  const after = learnFrom(before, note, sprite, newId());
  if (after !== before) put(projectId, after);
}

// ---------------------------------------------------------------------------
// One guide, several projects
// ---------------------------------------------------------------------------

/** The other projects on the same guide. */
export function sharedWith(projectId: string): string[] {
  const { links } = load();
  const mine = links[projectId];
  return mine ? loadProjects().filter((p) => p.id !== projectId && links[p.id] === mine).map((p) => p.name) : [];
}

export function giveGuide(from: string, to: string, how: "copy" | "share"): void {
  const guide = loadGuide(from);
  if (how === "copy") return put(to, { ...structuredClone(guide), id: newId() });
  if (!load().guides[guide.id]) put(from, guide);
  const store = load();
  save({ ...store, links: { ...store.links, [to]: store.links[from] } });
}

/** For a project's file: its guide, without anything still waiting. */
export function guideForFile(projectId: string): GameGuide["sections"] | undefined {
  const guide = loadGuide(projectId);
  return guideIsEmpty(guide) ? undefined : guide.sections;
}

export function guideFromFile(projectId: string, sections: unknown): void {
  if (!sections || typeof sections !== "object") return;
  const clean: GameGuide["sections"] = {};
  for (const { id } of GUIDE_SECTIONS) {
    const section = (sections as GameGuide["sections"])[id];
    const text = cleanText(section?.text);
    if (text) clean[id] = { text, ...(section?.locked === true ? { locked: true } : {}) };
  }
  if (Object.keys(clean).length) put(projectId, { id: newId(), sections: clean, suggestions: [] });
}

/** Stop sharing: this project keeps its own copy from here on. */
export function ownGuide(projectId: string): void {
  put(projectId, { ...structuredClone(loadGuide(projectId)), id: newId() });
}

// ---------------------------------------------------------------------------
// GAME_GUIDE.md, next to the game's art
// ---------------------------------------------------------------------------

export async function writeGuideFile(projectId: string, folder: FileSystemDirectoryHandle): Promise<void> {
  const text = guideMarkdown(loadGuide(projectId), getProject(projectId)?.name ?? "Game");
  await writeFile(folder, GUIDE_FILE, text);
  const store = load();
  save({ ...store, files: { ...store.files, [projectId]: text } });
}

/** Someone, or their AI, changed the file since Atelier last saw it: their changes become suggestions. */
export async function readGuideFile(projectId: string, folder: FileSystemDirectoryHandle): Promise<number> {
  const file = await readFolderFile(folder, GUIDE_FILE);
  const store = load();
  if (!file || file.text === store.files[projectId]) return 0;
  save({ ...store, files: { ...store.files, [projectId]: file.text } });
  return suggest(projectId, readGuide(file.text), GUIDE_FILE);
}

/** True when the file in the game says something else than the guide here. */
export function guideFileStale(projectId: string): boolean {
  const guide = loadGuide(projectId);
  return !guideIsEmpty(guide) && load().files[projectId] !== guideMarkdown(guide, getProject(projectId)?.name ?? "Game");
}
