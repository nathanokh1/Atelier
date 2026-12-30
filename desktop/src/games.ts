/**
 * Where each project's game is on this computer. Pages name a project, never a
 * path: this file is the only place that turns one into the other, and nothing
 * outside the game's folder can be reached through it.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gitTool, runTool } from "./tools";

export interface Game {
  /** The whole game: its Git folder when it has one. */
  root: string;
  /** Where Atelier's files go. */
  art?: string;
}

export class Games {
  private games: Record<string, Game>;

  constructor(private file: string) {
    try {
      this.games = JSON.parse(readFileSync(file, "utf8")) as Record<string, Game>;
    } catch {
      this.games = {};
    }
  }

  get(id: string): Game | null {
    const game = Object.prototype.hasOwnProperty.call(this.games, id) ? this.games[id] : undefined;
    return game && existsSync(game.root) ? game : null;
  }

  set(id: string, game: Game): void {
    this.games[id] = game;
    writeFileSync(this.file, JSON.stringify(this.games));
  }

  forget(id: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.games, id)) return;
    delete this.games[id];
    writeFileSync(this.file, JSON.stringify(this.games));
  }

  /** The user gave the page this folder: note which game it belongs to. */
  async remember(id: string, dir: string, art: string): Promise<Game> {
    const top = await runTool(gitTool(), ["-C", dir, "rev-parse", "--show-toplevel"], { timeoutMs: 10_000 });
    const real = realpathSync(dir);
    const root = top.code === 0 && top.out.trim() ? realpathSync(top.out.trim()) : real;
    const game = { root, art: art ? inside(real, art) : real };
    this.set(id, game);
    return game;
  }
}

/** Windows reads "C:", ".git." and "GIT~1" as other places than they look like. */
const oddOnWindows = (part: string) => process.platform === "win32" && (/:|[. ]$/.test(part) || /~\d+$/.test(part));

/** A path inside a folder, or an error. Links that lead out of it count as outside. */
export function inside(root: string, rel: string): string {
  const parts = rel.split("/").filter(Boolean);
  if (parts.some((p) => p === "." || p === ".." || /[\\\0]/.test(p) || oddOnWindows(p))) throw new Error("That isn't in the game's folder.");
  const base = realpathSync(root);
  const target = path.join(base, ...parts);
  let real = target;
  while (!existsSync(real)) real = path.dirname(real);
  const found = realpathSync(real);
  if (found !== base && !found.startsWith(base + path.sep)) throw new Error("That isn't in the game's folder.");
  return target;
}

/** Git runs programs named in its own folder, so a page may read there but never write. */
function writable(root: string, rel: string): string {
  if (!rel || rel.split("/").some((p) => p.toLowerCase() === ".git")) throw new Error("Atelier doesn't change that folder.");
  return inside(root, rel);
}

export const gameFiles = {
  list(root: string, rel: string): { name: string; folder: boolean }[] {
    return readdirSync(inside(root, rel), { withFileTypes: true }).filter((e) => e.isDirectory() || e.isFile()).map((e) => ({ name: e.name, folder: e.isDirectory() }));
  },
  kind(root: string, rel: string): "folder" | "file" | null {
    const at = inside(root, rel);
    return existsSync(at) ? (statSync(at).isDirectory() ? "folder" : "file") : null;
  },
  read(root: string, rel: string): { data: Uint8Array; lastModified: number } {
    const at = inside(root, rel);
    return { data: new Uint8Array(readFileSync(at)), lastModified: statSync(at).mtimeMs };
  },
  write(root: string, rel: string, data: string | Uint8Array): void {
    writeFileSync(writable(root, rel), data);
  },
  mkdir(root: string, rel: string): void {
    mkdirSync(writable(root, rel), { recursive: true });
  },
  remove(root: string, rel: string): void {
    rmSync(writable(root, rel), { recursive: true });
  },
};
