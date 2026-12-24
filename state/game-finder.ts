/**
 * Works out what a picked folder is: finds the game's handshake anywhere in the
 * project, and says what kind of game it is when there is none yet.
 */
import { HANDSHAKE_FILE } from "@/core/game";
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

/** Where a game's own notes are kept, next to the project. */
export const NOTES_KEY = "notes:";
const NOTE_FILES = 6;
const NOTE_SIZE = 9000;

export interface GameNote {
  name: string;
  text: string;
}

/** The documents most likely to say what a game is and how it should look. */
export async function readGameNotes(root: Dir): Promise<GameNote[]> {
  const found: { path: string; score: number }[] = [];
  const score = (name: string) => (/style|art|design|brain|gdd|guide|look/i.test(name) ? 3 : /^readme|^claude|^agents|brief|overview|game/i.test(name) ? 2 : /licen|credit|changelog|contribut|kickoff|prompt|privacy|app_?store/i.test(name) ? 0 : 1);
  const look = async (dir: Dir, at: string) => {
    for await (const [name, handle] of (dir as unknown as { entries(): Entries }).entries()) {
      if (handle.kind === "file" && /\.(md|markdown|txt)$/i.test(name) && score(name)) found.push({ path: at + name, score: score(name) - (at ? 0.5 : 0) });
      else if (!at && handle.kind === "directory" && /^(docs?|design|documentation)$/i.test(name)) await look(handle as Dir, `${name}/`);
    }
  };
  await look(root, "");
  const best = found.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, NOTE_FILES);
  const notes = await Promise.all(best.map(async ({ path }) => ({ name: path, text: ((await readFolderFile(root, path))?.text ?? "").trim().slice(0, NOTE_SIZE) })));
  return notes.filter((n) => n.text);
}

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
