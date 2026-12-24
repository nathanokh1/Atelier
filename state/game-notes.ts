import { appGameFolder } from "./app-folder";
import { NOTES_KEY, readGameNotes, type GameNote } from "./game-finder";
import { loadGameValue } from "./persistence";

/** The game's own documents: read fresh in the desktop app, else as they were when the game was connected. */
export async function gameNotes(projectId: string): Promise<GameNote[]> {
  const root = await appGameFolder(projectId);
  const fresh = root && (await readGameNotes(root).catch(() => null));
  return fresh ?? (await loadGameValue<GameNote[]>(NOTES_KEY + projectId).catch(() => null)) ?? [];
}
