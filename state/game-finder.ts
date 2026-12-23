/**
 * Works out what a picked folder is: finds the game's handshake anywhere in the
 * project, and says what kind of game it is when there is none yet.
 */
import { ART_SWIFT_FILE, HANDSHAKE_FILE } from "@/core/game";
import { readFolderFile } from "./game-folder";

type Dir = FileSystemDirectoryHandle;
type Entries = AsyncIterable<[string, FileSystemHandle]>;

export type GameKind = "swift" | "unity" | "godot" | "unreal" | "web" | "unknown";

export interface FoundArt {
  dir: Dir;
  /** Path inside the picked folder; "" when the picked folder is the art folder itself. */
  path: string;
}

export interface GameScan {
  art: FoundArt[];
  kind: GameKind;
  /** "owner/name" when the folder is a GitHub repo. */
  repo: string | null;
}

/** Folders that are big and never hold the game's own files. */
const SKIP = new Set(["node_modules", "build", "Build", "DerivedData", "Library", "Pods", "Carthage", "dist", "out", "Temp", "TestResults", "vendor"]);
const MAX_DEPTH = 5;
const MAX_FOLDERS = 1500;

function kindOf(names: Set<string>): GameKind {
  const ends = (ext: string) => [...names].some((n) => n.endsWith(ext));
  if (ends(".xcodeproj") || ends(".xcworkspace") || names.has("Package.swift")) return "swift";
  if (names.has("ProjectSettings") && names.has("Assets")) return "unity";
  if (names.has("project.godot")) return "godot";
  if (ends(".uproject")) return "unreal";
  if (names.has("package.json")) return "web";
  return "unknown";
}

export function repoFromGitConfig(text: string): string | null {
  return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\s*$/m.exec(text)?.[1] ?? null;
}

export async function scanGame(root: Dir): Promise<GameScan> {
  const art: FoundArt[] = [];
  const kinds = new Set<GameKind>();
  let queue: { dir: Dir; path: string }[] = [{ dir: root, path: "" }];
  let seen = 0;
  // Level by level, so the nearest match comes first.
  for (let depth = 0; depth <= MAX_DEPTH && queue.length; depth++) {
    const next: typeof queue = [];
    for (const { dir, path } of queue) {
      if (++seen > MAX_FOLDERS) break;
      const names = new Set<string>();
      try {
        for await (const [name, handle] of (dir as unknown as { entries(): Entries }).entries()) {
          names.add(name);
          if (handle.kind === "directory" && !name.startsWith(".") && !SKIP.has(name) && !/\.(xcodeproj|xcworkspace|xcassets|app|framework)$/.test(name)) {
            next.push({ dir: handle as Dir, path: path ? `${path}/${name}` : name });
          }
        }
      } catch {
        continue; // a folder this user can't open
      }
      if (names.has(HANDSHAKE_FILE)) art.push({ dir, path });
      if (depth <= 2) kinds.add(kindOf(names));
    }
    queue = next;
  }
  const order: GameKind[] = ["swift", "unity", "godot", "unreal", "web"];
  const git = await readFolderFile(root, ".git/config");
  return { art, kind: order.find((k) => kinds.has(k)) ?? "unknown", repo: git ? repoFromGitConfig(git.text) : null };
}

/** What to paste into an AI that can open the game's folder. */
export function setupPrompt(game: string, folder: string): string {
  return `Connect ${game} to Atelier. Read ${folder}/ATELIER.md and do every step in it, on a new git branch.

Then run the step that writes ${folder}/${HANDSHAKE_FILE}, add ${folder}/${ART_SWIFT_FILE} to the app target, and check that the game still builds and looks the same as before. Tell me what you changed and anything I need to do by hand.`;
}
