"use client";

// Reads the project for Suggest, asks once, and saves the ideas on the run.

import { askAi, type AskResult } from "@/components/home/ai-ask";
import { NOTES_FILE, flatten, guideMarkdown, guideIsEmpty, ideasContext, ideasRequest, readIdeas, slotSpec, withIdeas, type GuideSectionId, type IdeaSource, type IdeaSprite } from "@/core/game";
import { hasWritePermission, readFolderFile } from "./game-folder";
import { gameNotes } from "./game-notes";
import { changeRun } from "./guided";
import { loadGuide } from "./guides";
import { getProject, newId } from "./projects";
import { lineOf, readUpgrades } from "./upgrades";

/** GAME_NOTES.md in the art folder, else the documents Atelier finds in the game. */
async function notesFor(projectId: string, folder: FileSystemDirectoryHandle | null): Promise<IdeaSource["notes"]> {
  const file = folder && (await hasWritePermission(folder).catch(() => false)) ? await readFolderFile(folder, NOTES_FILE) : null;
  return file?.text.trim() ? [{ name: NOTES_FILE, text: file.text.trim() }] : gameNotes(projectId);
}

export async function ideaSource(projectId: string, folder: FileSystemDirectoryHandle | null): Promise<IdeaSource | null> {
  const project = getProject(projectId);
  const view = project && (await readUpgrades(projectId, project.slots.map((s) => s.id)));
  if (!view) return null;
  const guide = loadGuide(projectId);
  const sprites = view.project.slots.flatMap((slot): IdeaSprite[] => {
    if (slot.archived) return [];
    const line = lineOf(view.project, slot.id);
    const first = line?.looks.find((l) => l.tier === line.tiers[0].id && !l.skin);
    // A line is listed once, as the sprite it starts from.
    if (line && first?.slot !== slot.id) return [];
    const art = view.arts.get(slot.id);
    const drawn = Boolean(art && slotSpec(slot).type !== "code");
    return [{
      id: slot.id, name: slot.name, category: slot.category, width: slot.width, height: slot.height, frames: art?.images.length ?? 1, animations: line ? line.rows.map((r) => r.animation) : ["default"], drawn,
      colors: drawn ? flatten(art!).palette : [], tiers: line ? line.tiers.map((t) => `from level ${t.from}: ${t.look ?? t.name}`) : [],
    }];
  });
  return {
    game: view.project.name, guide: guideIsEmpty(guide) ? "" : guideMarkdown(guide, view.project.name), sprites,
    stats: view.handshake?.stats ?? [], palette: view.handshake?.palette.colors ?? view.project.palette, notes: await notesFor(projectId, folder),
  };
}

export const IDEAS_UNREAD = "Couldn't read the ideas. Try again.";

/** Ask for ideas. The old ones stay until new ones have been read. `wanted` says no when the user has cancelled. */
export async function suggestIdeas(projectId: string, source: IdeaSource, note: string, wanted: () => boolean): Promise<Pick<AskResult, "error" | "needKey">> {
  const got = await askAi("upgrades", ideasContext(source), ideasRequest(note));
  if (!wanted()) return {};
  if (!got.answer) return { error: got.error, needKey: got.needKey };
  const ideas = readIdeas(got.answer, source, newId);
  if (!ideas) return { error: IDEAS_UNREAD };
  changeRun(projectId, (run) => ({ ...withIdeas(run, ideas), stage: "suggest", note }));
  return {};
}

/** What to ask for when the guide is too thin for good ideas. */
export function rulesRequest(missing: { rules: boolean; colors: boolean }): { sections: GuideSectionId[]; request: string } {
  const sections: GuideSectionId[] = [...(missing.rules ? (["upgrades"] as const) : []), ...(missing.colors ? (["colors"] as const) : [])];
  return { sections, request: `Write only ${sections.map((s) => `"${s}"`).join(" and ")} for this game's art guide. Leave every other section out.${missing.rules ? " For upgrades, say what stays the same at every tier, and what each new tier may change." : ""}` };
}
