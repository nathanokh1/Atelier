import { appGameFolder } from "./app-folder";
import { NOTES_KEY, readGameNotes, type GameNote } from "./game-finder";
import { desktop } from "@/core/desktop";
import { loadGameValue } from "./persistence";
import { getProject } from "./projects";

/** The game's own documents: read fresh in the desktop app, else as they were when the game was connected. */
export async function gameNotes(projectId: string): Promise<GameNote[]> {
  // In a browser, only a game from GitHub has a folder the helper can open.
  const root = desktop() || getProject(projectId)?.game?.github ? await appGameFolder(projectId) : null;
  const fresh = root && (await readGameNotes(root).catch(() => null));
  return fresh ?? (await loadGameValue<GameNote[]>(NOTES_KEY + projectId).catch(() => null)) ?? [];
}
