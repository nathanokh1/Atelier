import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { SpriteProject } from "../../state/projects";
import {
  bearerOk,
  createSlots,
  draftAllowed,
  draftTarget,
  library,
  listProjects,
  planNames,
  queueDraft,
  readState,
  readToken,
  rememberKeys,
  rememberOrigin,
  reviewQueue,
  setEnabled,
  setPermissions,
  syncProjects,
  takeReview,
  writePixels,
  type AgentKeys,
} from "./store";
import { answer, mayAsk, stopLocal } from "./local";

const PORT = Number(process.env.ATELIER_AGENT_PORT ?? 4319);

function text(value: unknown, isError = false) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }], isError };
}

/** Each open project's Game Guide, as Atelier last sent it. */
let guides: Record<string, string> = {};

function buildMcp(): McpServer {
  const mcp = new McpServer({ name: "atelier", version: "0.1.0" });
  mcp.registerTool("list_projects", {
    description: "List game projects currently open in Atelier on this computer.",
    inputSchema: {},
  }, async () => text(listProjects()));

  mcp.registerTool("get_library", {
    description: "Read one project's palette, sprite slots and Game Guide. Pass the project name or id. Follow the guide in everything you draw.",
    inputSchema: { project: z.string() },
  }, async ({ project }) => {
    const found = library(project);
    if (!found) return text({ error: "That project is not open in Atelier." }, true);
    return text({ ...found, guide: guides[found.id] ?? "" });
  });

  mcp.registerTool("plan_sprites", {
    description: "Turn a short description into sprite names and prompts. Does not draw and does not spend money.",
    inputSchema: { description: z.string() },
  }, async ({ description }) => text(planNames(description)));

  mcp.registerTool("create_slots", {
    description: "Add Planned slots to a project. Width and height go up to 96. Cannot change a sprite that is already there, and cannot export.",
    inputSchema: {
      project: z.string(),
      source: z.string().optional(),
      slots: z.array(z.object({
        name: z.string(),
        category: z.string().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        sequence: z.string().optional(),
        prompt: z.string().optional(),
      })),
    },
  }, async ({ project, source, slots }) => {
    const result = createSlots(project, slots, source || "Agent");
    return text(result, Boolean(result.error));
  });

  mcp.registerTool("write_pixels", {
    description: "Leave a drawing in the Review inbox. Send grid for one picture, or frames for an animation, which becomes all of the sprite's frames. Name the moves with tags, such as walk from 4 to 9; the first frame is 1. The pixels come from your own model, so Atelier's key is not used. The user keeps or discards it. Cannot change a Ready sprite.",
    inputSchema: {
      project: z.string(),
      name: z.string(),
      source: z.string().optional(),
      note: z.string().optional(),
      grid: z.array(z.array(z.number())).optional(),
      frames: z.array(z.array(z.array(z.number()))).optional(),
      durations: z.array(z.number()).optional(),
      tags: z.array(z.object({ name: z.string(), from: z.number(), to: z.number() })).optional(),
    },
  }, async ({ project, name, source, note, grid, frames, durations, tags }) => {
    const result = writePixels({ project, name, source: source || "Agent", note, grid, frames, durations, tags });
    return text(result, Boolean(result.error));
  });

  mcp.registerTool("draft_sprite", {
    description: "Ask Atelier to draw a planned slot with the user's saved key. This spends their cap. The result waits in the Review inbox.",
    inputSchema: {
      project: z.string(),
      name: z.string(),
      prompt: z.string(),
      source: z.string().optional(),
    },
  }, async ({ project, name, prompt, source }) => {
    const blocked = draftAllowed();
    if (blocked) return text({ error: blocked }, true);
    const target = draftTarget();
    const found = library(project);
    const slot = found?.slots.find((item) => item.name === name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
    if (!target || !slot) return text({ error: "Create the slot first, with Atelier open." }, true);
    try {
      const res = await fetch(`${target.origin}/api/sprite-draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          apiKey: target.apiKey,
          provider: target.provider,
          prompt,
          guide: found ? guides[found.id] : "",
          width: slot.width,
          height: slot.height,
          model: target.model,
        }),
      });
      const data = (await res.json()) as { error?: string; grid?: { palette: string[]; rows: string[] } };
      if (!res.ok || !data.grid) return text({ error: data.error || "Draft failed." }, true);
      const grid = data.grid.rows.map((row) => [...row].map((ch) => {
        const n = Number.parseInt(ch, 16);
        return Number.isInteger(n) ? n : -1;
      }));
      const queued = queueDraft({
        project,
        name,
        source: source || "Agent",
        prompt,
        grid,
        palette: data.grid.palette,
      });
      return text(queued, Boolean(queued.error));
    } catch {
      return text({ error: "Could not reach Atelier's draw route. Keep the Atelier dev server open." }, true);
    }
  });

  mcp.registerTool("review_queue", {
    description: "List sprites waiting for the user to keep or discard. Agents cannot export these.",
    inputSchema: {},
  }, async () => text(reviewQueue()));

  return mcp;
}

function allowOrigin(origin: string | undefined): string {
  if (!origin) return "http://127.0.0.1:3000";
  try {
    const url = new URL(origin);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return origin;
  } catch {
    /* A missing or odd Origin gets the local default. */
  }
  return "http://127.0.0.1:3000";
}

function send(res: ServerResponse, status: number, body: unknown, origin: string | undefined): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": allowOrigin(origin),
    "access-control-allow-headers": "content-type, authorization",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "content-length": Buffer.byteLength(json),
  });
  res.end(json);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const origin = req.headers.origin;
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": allowOrigin(origin),
      "access-control-allow-headers": "content-type, authorization, accept",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    });
    res.end();
    return;
  }
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname === "/health" && req.method === "GET") {
    const state = readState();
    send(res, 200, {
      ok: true,
      // GitHub and game folders work through this helper. `pid` lets an update replace it.
      local: true,
      pid: process.pid,
      enabled: state.enabled,
      token: readToken(),
      permissions: state.permissions,
      inbox: state.inbox.length,
    }, origin);
    return;
  }
  if (url.pathname === "/sync" && req.method === "POST") {
    const body = JSON.parse(await readBody(req)) as { projects?: SpriteProject[]; removed?: string[]; keys?: AgentKeys; origin?: string; guides?: Record<string, string> };
    if (body.origin) rememberOrigin(body.origin);
    if (body.keys) rememberKeys(body.keys);
    if (body.guides && typeof body.guides === "object") guides = body.guides;
    const projects = syncProjects(Array.isArray(body.projects) ? body.projects : [], Array.isArray(body.removed) ? body.removed : []);
    send(res, 200, { projects, inbox: reviewQueue() }, origin);
    return;
  }
  if (url.pathname === "/control" && req.method === "POST") {
    const body = JSON.parse(await readBody(req)) as { enabled?: boolean; permissions?: Partial<ReturnType<typeof readState>["permissions"]> };
    if (typeof body.enabled === "boolean") setEnabled(body.enabled);
    if (body.permissions) setPermissions(body.permissions);
    const state = readState();
    send(res, 200, { enabled: state.enabled, permissions: state.permissions }, origin);
    return;
  }
  if (url.pathname === "/review" && req.method === "GET") {
    send(res, 200, { inbox: reviewQueue() }, origin);
    return;
  }
  if (url.pathname === "/review/take" && req.method === "POST") {
    const body = JSON.parse(await readBody(req)) as { id?: string };
    const item = body.id ? takeReview(body.id) : undefined;
    send(res, item ? 200 : 404, { item: item ?? null }, origin);
    return;
  }
  if (url.pathname.startsWith("/local/") && req.method === "POST") {
    if (!mayAsk(req, url)) {
      send(res, 401, { error: "Only Atelier on this computer can do this." }, origin);
      return;
    }
    await answer(url.pathname.slice("/local/".length), JSON.parse(await readBody(req)) as Record<string, unknown>, res, { "access-control-allow-origin": allowOrigin(origin) });
    return;
  }
  if (url.pathname === "/mcp") {
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
    if (!bearerOk(header, url)) {
      send(res, 401, { error: "This agent server needs the token from Settings → Connections." }, origin);
      return;
    }
    const raw = req.method === "POST" ? await readBody(req) : undefined;
    const parsed = raw ? JSON.parse(raw) as unknown : undefined;
    const mcp = buildMcp();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
    return;
  }
  send(res, 404, { error: "Not found." }, origin);
}

const server = createServer((req, res) => {
  void handle(req, res).catch(() => {
    if (!res.headersSent) send(res, 400, { error: "The request could not be read." }, req.headers.origin);
  });
});

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { stopLocal(); process.exit(0); });

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") process.exit(0);
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Atelier agent server listening on 127.0.0.1:${PORT}`);
});
