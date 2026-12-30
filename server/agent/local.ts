/**
 * What the desktop app does for a page, for Atelier in a browser on this
 * computer (Windows, or a Mac without the app): GitHub, and the folders of
 * games that came from it. The rules are the desktop app's own code.
 *
 * Only a page served from this computer may ask, and only with the token.
 */
import { existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { Games, gameFiles, type Game } from "../../desktop/src/games";
import { GitHub, validRepo } from "../../desktop/src/github";
import { bearerOk, dataFile } from "./store";

const LOCAL = new Set(["localhost", "127.0.0.1"]);
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

export function mayAsk(req: Pick<IncomingMessage, "headers">, url: URL): boolean {
  const { host, origin, authorization } = req.headers;
  return LOCAL.has(hostOf(`http://${host}`)) && LOCAL.has(hostOf(origin ?? "")) && Boolean(authorization) && bearerOk(authorization, url);
}

const LOST = { ok: false, message: "Atelier can only do this for a game it got from GitHub itself. Click Connect GitHub and pick this game. If it's already on this computer, Atelier uses that copy." };

const github = new GitHub();
const games = new Games(dataFile("games.json"));
/** Atelier's own folder usually sits beside the games. */
const suggested = () => (existsSync(path.join(process.cwd(), ".git")) ? path.dirname(process.cwd()) : GitHub.home());

type Body = Record<string, unknown>;
type Say = (event: { line?: string; code?: string }) => void;

function needGame(id: unknown): Game {
  const game = games.get(String(id));
  if (!game) throw new Error("Atelier doesn't know where this game is. Get it from GitHub again.");
  return game;
}

async function download(b: Body, say: Say) {
  const repo = String(b.repo), parent = String(b.parent ?? "").trim();
  if (!validRepo(repo)) return { ok: false, message: "That isn't a GitHub project." };
  if (!path.isAbsolute(parent) || !existsSync(parent) || !statSync(parent).isDirectory()) return { ok: false, message: `There's no folder at "${parent}". Type the full path of a folder that's already on this computer.` };
  const { root, ...result } = await github.download(repo, parent, (line) => say({ line }));
  if (!result.ok || !root) return result;
  games.set(String(b.id), { root });
  return { ...result, folder: path.basename(root) };
}

/** The page shows the question, then asks again with the answer. */
async function send(b: Body) {
  const game = games.get(String(b.id));
  if (!game) return LOST;
  let ask: { files: number; branch: string; repo: string } | undefined;
  const result = await github.send(game, async (files, branch, repo) => {
    ask = { files, branch, repo };
    return b.yes === true;
  });
  return result.cancelled ? { ...result, ask } : result;
}

const JOBS: Record<string, (b: Body, say: Say) => unknown> = {
  "github/status": () => github.status(),
  "github/signIn": (_b, say) => github.signIn((code) => say({ code })),
  "github/stop": () => github.stop(),
  "github/repos": () => github.repos(),
  "github/suggestFolder": () => suggested(),
  "github/download": download,
  "github/check": (b) => {
    const game = games.get(String(b.id));
    return game ? github.check(game.root) : { ...LOST, repo: "", branch: "", behind: 0, ahead: 0, unsaved: 0 };
  },
  "github/getLatest": (b) => {
    const game = games.get(String(b.id));
    return game ? github.getLatest(game.root) : LOST;
  },
  "github/send": send,
  "games/known": (b) => { const game = games.get(String(b.id)); return game ? path.basename(game.root) : null; },
  "games/remember": async (b) => {
    const game = games.get(String(b.id));
    if (!game || path.basename(game.root) !== String(b.name)) return false;
    await games.remember(String(b.id), game.root, String(b.art ?? ""));
    return true;
  },
  "games/forget": (b) => games.forget(String(b.id)),
  "games/list": (b) => gameFiles.list(needGame(b.id).root, String(b.at)),
  "games/kind": (b) => gameFiles.kind(needGame(b.id).root, String(b.at)),
  "games/read": (b) => {
    const { data, lastModified } = gameFiles.read(needGame(b.id).root, String(b.at));
    return { data: Buffer.from(data).toString("base64"), lastModified };
  },
  "games/write": (b) => gameFiles.write(needGame(b.id).root, String(b.at), Buffer.from(String(b.data), "base64")),
  "games/mkdir": (b) => gameFiles.mkdir(needGame(b.id).root, String(b.at)),
  "games/remove": (b) => gameFiles.remove(needGame(b.id).root, String(b.at)),
};

/** One JSON object a line: what is happening, then `result` or `error`. */
export async function answer(job: string, body: Body, res: ServerResponse, headers: Record<string, string>): Promise<void> {
  const run = Object.prototype.hasOwnProperty.call(JOBS, job) ? JOBS[job] : null;
  res.writeHead(run ? 200 : 404, { ...headers, "content-type": "application/x-ndjson", "cache-control": "no-store" });
  const line = (value: unknown) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(value)}\n`); };
  try {
    if (!run) throw new Error("Atelier's helper doesn't know how to do that.");
    line({ result: (await run(body, line)) ?? null });
  } catch (err) {
    line({ error: (err as Error).message });
  }
  res.end();
}

export const stopLocal = () => github.stop();
