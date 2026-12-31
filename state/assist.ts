"use client";

// Ask Atelier: takes a request in plain words and does it, with the same
// commands the buttons use. Plain requests need no AI. Anything that costs
// money, removes or replaces art, or leaves this computer waits for a yes.

import { create } from "zustand";
import { askAi } from "@/components/home/ai-ask";
import { activeProviders, capStatus, loadAi, saveAi } from "@/components/home/ai-settings";
import { agentUrl } from "@/core/desktop";
import { actionDef, readAnswer, readPlainly, type Asks, type Step } from "@/core/assist/actions";
import { cleanName, guideMarkdown, isSection, matchRows, readRow, rowProblem, sectionLabel, sequenceFor, slotSpec, type PlanRow } from "@/core/game";
import { useEditor } from "./editor-store";
import { useGame } from "./game-store";
import { useGitHub } from "./github";
import { loadGuide, suggest } from "./guides";
import { useLivePreview } from "./live-preview";
import { usePanels, DEFAULT_LAYOUT } from "./panel-layout";
import { deleteProject, downloadProject, duplicateProject, renameProject } from "./project-actions";
import { addSlot, cleanLabel, createGameProject, getProject, loadProjects, stampPrompt, statusLabel, updateSlotPrompt, updateSlots, type SpriteSlot } from "./projects";
import { asksFor, guessCents, planFor, redrawAll, type RedrawAsk } from "./redraw";
import { agentFrames, keepInLibrary, loadInbox, removeFromInbox } from "./review-inbox";
import { SANDBOX_ID, studioPath } from "./studio";
import { useTimeline } from "./timeline-store";

/** Where the user is. The layout keeps this up to date. */
export interface Place {
  page: string;
  projectId?: string;
  sprite?: string;
  go: (path: string) => void;
}

export interface Line {
  id: number;
  who: "you" | "atelier";
  text: string;
  bad?: boolean;
}

interface Waiting {
  question: string;
  detail: string;
  asks: Asks;
  yes: string;
  run: () => Promise<string>;
  rest: Step[];
}

interface Assist {
  open: boolean;
  lines: Line[];
  next: string[];
  busy: string;
  waiting: Waiting | null;
  needKey: boolean;
  setOpen: (open: boolean) => void;
  send: (text: string) => Promise<void>;
  answer: (yes: boolean) => Promise<void>;
  stop: () => void;
  clear: () => void;
}

let place: Place = { page: "home", go: () => undefined };
export const setPlace = (next: Place) => { place = next; };

/** The Library listens for this while it is open. */
export const SHOW_SPRITES = "atelier-show-sprites";

export type LibraryViewId = "all" | "unfinished" | "archived" | SpriteSlot["status"];
export const inView = (s: SpriteSlot, view: LibraryViewId) => {
  if (view === "archived") return Boolean(s.archived);
  if (s.archived) return false;
  return view === "all" || (view === "unfinished" ? s.status === "planned" || s.status === "in-progress" : s.status === view);
};

const MAX_SPRITES = 250;
const plural = (n: number, one = "sprite", many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (list: string[]) => (list.length > 6 ? `${list.slice(0, 6).join(", ")} and ${list.length - 6} more` : list.join(", "));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const number = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" && v !== undefined ? Number(v) : fallback);
const HEX = /^#[0-9a-f]{6}$/i;

class Cannot extends Error {}
const cannot = (why: string): never => { throw new Cannot(why); };

function project() {
  const found = place.projectId ? getProject(place.projectId) : undefined;
  return found ?? cannot("Open a project first.");
}

/** Sprites by name, however the case was typed. "all" means every one that isn't archived. */
function pick(args: Record<string, unknown>): SpriteSlot[] {
  const { slots } = project();
  const wanted = (Array.isArray(args.names) ? args.names : [args.names ?? args.name]).map((n) => text(n).toLowerCase()).filter(Boolean);
  if (wanted.includes("all")) return slots.filter((s) => !s.archived);
  const found = wanted.map((n) => slots.find((s) => s.name.toLowerCase() === n) ?? slots.find((s) => s.name.toLowerCase() === cleanName(n)));
  const lost = wanted.filter((_, i) => !found[i]);
  if (lost.length) cannot(`There's no sprite called ${names(lost)} here.`);
  if (!found.length) cannot("Say which sprites.");
  return [...new Set(found as SpriteSlot[])];
}

function editor() {
  const state = useEditor.getState();
  if (place.page !== "sprite" || !place.sprite || !state.engine || state.documentKind !== "sprite") cannot("Open a sprite in the Sprite editor first.");
  return { state, engine: state.engine! };
}

function frame(n: unknown) {
  const { state, engine } = editor();
  const frames = engine.graph.getFrames();
  const at = n === undefined ? frames.findIndex((f) => f.id === engine.graph.getActiveFrameId()) : Math.round(number(n, 0)) - 1;
  return { state, engine, frames, at, one: frames[at] ?? cannot(`This sprite has ${plural(frames.length, "frame")}.`) };
}

function layer(name: unknown) {
  const { state } = editor();
  const wanted = text(name).toLowerCase();
  const found = state.layers.find((l) => l.name.toLowerCase() === wanted) ?? (wanted ? undefined : state.layers.find((l) => l.id === state.activeLayerId));
  return { state, one: found ?? cannot(`There's no layer called "${text(name)}".`) };
}

interface Ready {
  /** For the yes/no question. Without `asks` it just runs. */
  asks?: Asks | null;
  question?: string;
  detail?: string;
  yes?: string;
  run: () => string | Promise<string>;
}

const money = (cents: number) => (cents < 1 ? "less than $0.01" : `about $${(cents / 100).toFixed(2)}`);
let stopped = false;

/** A drawing job, priced before it is agreed to. */
async function drawing(slots: SpriteSlot[], note: string, frames?: number, append?: boolean): Promise<Ready> {
  const provider = activeProviders()[0];
  if (!provider) {
    useAssist.setState({ needKey: true });
    cannot("Drawing needs an AI key. Add one in Settings.");
  }
  if (capStatus(loadAi()).blocked) cannot("This month's AI cap is used. You can raise it in Settings.");
  const all = (await asksFor(project().id, slots, { note, source: "Ask Atelier", frames: () => frames })).map((a): RedrawAsk => (append ? { ...a, append } : a));
  const able = all.filter((a) => !planFor(a).problem);
  if (!able.length) cannot(planFor(all[0]).problem ?? "That can't be drawn.");
  const cents = able.reduce((n, a) => n + guessCents(a, provider), 0);
  const left = all.length - able.length;
  return {
    question: append ? `Draw ${plural(frames ?? 1, "more frame")} for ${able[0].slot.name}?` : `Draw ${plural(able.length)} with AI?`,
    detail: `${names(able.map((a) => a.slot.name))}. Costs ${money(cents)}. ${able.length === 1 ? "It waits" : "They wait"} on Review.${left ? ` ${left} can't be drawn and will be left alone.` : ""}`,
    yes: "Draw",
    run: async () => {
      let done = 0;
      const failed: string[] = [];
      await redrawAll(able, provider, (ask, result) => {
        if (result.item) done++;
        else failed.push(`${ask.slot.name}: ${result.error}`);
        useAssist.setState({ busy: `Drawing ${done + failed.length} of ${able.length}` });
      }, () => stopped);
      return `${done ? `${done} drawn. ${done === 1 ? "It's" : "They're"} waiting on Review.` : "Nothing was drawn."}${failed.length ? ` ${names(failed)}` : ""}`;
    },
  };
}

type AgentItem = { id: string; projectId: string; name: string; category: string; width: number; height: number; prompt: string; grid?: number[][]; palette?: string[]; createdAt: string } & Parameters<typeof agentFrames>[0];

/** Everything waiting on Review: Atelier's own drawings, and any from agents. */
async function waitingDrawings(args: Record<string, unknown>) {
  const { id, palette } = project();
  const agents = await fetch(`${agentUrl()}/review`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json() as Promise<{ inbox?: AgentItem[] }>).then((d) => d.inbox ?? []).catch(() => []);
  const take = async (one: string) => { await fetch(`${agentUrl()}/review/take`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: one }) }); };
  const all = [
    ...loadInbox().filter((i) => i.projectId === id).map((item) => ({ item, done: async () => removeFromInbox(item.id) })),
    ...agents.filter((i) => i.projectId === id && i.grid?.length).map((a) => ({ item: { ...a, sequence: "still" as const, palette: a.palette ?? palette, grid: a.grid!, ...agentFrames(a) }, done: () => take(a.id) })),
  ].sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt));
  const wanted = (Array.isArray(args.names) ? args.names : [args.names ?? "all"]).map((n) => text(n).toLowerCase());
  const found = wanted.includes("all") ? all : all.filter((w) => wanted.includes(w.item.name.toLowerCase()));
  if (!found.length) cannot(all.length ? "Those aren't waiting on Review." : "Nothing is waiting on Review.");
  return found;
}

function show(args: Record<string, unknown>): Ready {
  const { id, slots } = project();
  const query = new URLSearchParams();
  for (const key of ["status", "category", "type", "label", "text"] as const) if (text(args[key])) query.set(key === "text" ? "q" : key, text(args[key]));
  const category = slots.find((s) => s.category.toLowerCase() === query.get("category")?.toLowerCase())?.category;
  if (category) query.set("category", category);
  return {
    run: () => {
      if (place.page === "library") window.dispatchEvent(new CustomEvent(SHOW_SPRITES, { detail: query.toString() }));
      else place.go(`${studioPath(id, "library")}?${query}`);
      const status = (query.get("status") ?? "all") as LibraryViewId;
      return slots.some((s) => inView(s, status) && (!category || s.category === category)) ? "Here they are." : "No sprites match that right now.";
    },
  };
}

function goTo(page: string): string {
  const id = place.projectId ?? loadProjects().find((p) => p.id !== SANDBOX_ID)?.id;
  if (page === "home") place.go("/home");
  else if (page === "projects") place.go("/studio");
  else if (page === "settings") place.go("/settings");
  else if (page === "help") place.go("/help");
  else if (!id) return cannot("Make a project first.");
  else if (page === "overview") place.go(studioPath(id));
  else if (["plan", "library", "upgrades", "review", "export", "sprite"].includes(page)) place.go(studioPath(id, page as "plan"));
  else return cannot("There's no such page.");
  return `Opened ${page === "sprite" ? "the Sprite editor" : page === "home" ? "Home" : page === "projects" ? "your projects" : page[0].toUpperCase() + page.slice(1)}.`;
}

/** Check a step against what's really there, and say what it will do. Nothing changes until run(). */
async function prepare({ action, args }: Step): Promise<Ready> {
  switch (action) {
    case "go": return { run: () => goTo(text(args.page)) };
    case "open_sprite": {
      const [slot] = pick({ names: [args.name] });
      if (slotSpec(slot).type === "code") cannot(`The game's code draws ${slot.name}, so there's nothing to edit here.`);
      return { run: () => { place.go(studioPath(project().id, "sprite", slot.name)); return `Opened ${slot.name}.`; } };
    }
    case "find_help": return { run: () => { place.go(`/help?q=${encodeURIComponent(text(args.about))}`); return "Here's what the help has."; } };
    case "open_project": {
      const wanted = text(args.name).toLowerCase();
      const found = loadProjects().find((p) => p.name.toLowerCase() === wanted) ?? cannot(`There's no project called "${text(args.name)}".`);
      return { run: () => { place.go(studioPath(found.id)); return `Opened ${found.name}.`; } };
    }
    case "show_sprites": return show(args);

    case "new_project": {
      const name = text(args.name) || "New game";
      return { run: () => { place.go(studioPath(createGameProject({ name, palette: [], slots: [], game: null, setup: 0 }).id)); return `Made ${name}. Follow the setup steps.`; } };
    }
    case "rename_project": {
      const { id } = project();
      const name = text(args.name) || cannot("Say the new name.");
      if (id === SANDBOX_ID) cannot("Sandbox can't be renamed.");
      return { run: () => { renameProject(id, name); return `Renamed to ${name}.`; } };
    }
    case "duplicate_project": { const { id } = project(); return { run: async () => `Made ${(await duplicateProject(id)).name}.` }; }
    case "save_project_file": { const { id } = project(); return { run: async () => { await downloadProject(id); return "Saved. Look in your Downloads."; } }; }
    case "remove_project": {
      const { id, name, slots } = project();
      if (id === SANDBOX_ID) cannot("Sandbox can't be removed.");
      return { question: `Remove ${name} from Atelier?`, detail: `Its ${plural(slots.length)} will be gone, and this can't be undone. Your game's folder isn't touched.`, yes: "Remove project", run: async () => { await deleteProject(id); place.go("/studio"); return `Removed ${name}.`; } };
    }

    case "add_sprites": {
      const p = project();
      const rows = matchRows((Array.isArray(args.sprites) ? args.sprites : []).map(readRow).filter((r): r is PlanRow => Boolean(r)), p.slots);
      const fresh = rows.filter((r) => r.include && !rowProblem(r, rows));
      if (!fresh.length) cannot(rows.length ? "Those are already in the Library." : "Say which sprites to add.");
      return { run: () => { addRows(p.id, fresh); return `Added ${plural(fresh.length)} to the Library: ${names(fresh.map((r) => r.name))}.`; } };
    }
    case "mark": {
      const { id } = project();
      const status = (["ready", "in-progress", "planned"] as const).find((s) => s === text(args.status)) ?? cannot("Sprites can be Ready, In progress or Planned.");
      const slots = pick(args).filter((s) => slotSpec(s).type !== "code");
      const drawn = new Set((await asksFor(id, slots, { source: "" })).filter((a) => a.art).map((a) => a.slot.id));
      const can = status === "ready" ? slots.filter((s) => drawn.has(s.id)) : slots;
      if (!can.length) cannot("Nothing is drawn for those yet.");
      return { run: () => { updateSlots(id, can.map((s) => s.id), (s) => { s.status = status; if (status === "ready" && s.plan === "keep") s.plan = "replace-pixels"; }); return `${names(can.map((s) => s.name))}: ${statusLabel(status)}.${can.length < slots.length ? " The rest have nothing drawn yet." : ""}`; } };
    }
    case "label": {
      const { id } = project();
      const label = cleanLabel(text(args.label)) || cannot("Say which label.");
      const slots = pick(args);
      return { run: () => { updateSlots(id, slots.map((s) => s.id), (s) => { const rest = (s.labels ?? []).filter((l) => l !== label); if (args.remove === true) s.labels = rest; else s.labels = [...rest, label]; }); return `${args.remove === true ? "Removed" : "Added"} "${label}" on ${plural(slots.length)}.`; } };
    }
    case "archive": {
      const { id } = project();
      const slots = pick(args);
      return { run: () => { updateSlots(id, slots.map((s) => s.id), (s) => { if (args.restore === true) delete s.archived; else s.archived = true; }); return `${args.restore === true ? "Brought back" : "Archived"} ${names(slots.map((s) => s.name))}.`; } };
    }
    case "set_prompt": {
      const { id } = project();
      const [slot] = pick({ names: [args.name] });
      const words = text(args.text) || cannot("Say what the prompt should be.");
      return { run: () => { updateSlotPrompt(id, slot.id, words.slice(0, 2000)); return `Saved ${slot.name}'s prompt.`; } };
    }
    case "add_to_prompts": {
      const { id } = project();
      const slots = pick(args);
      const words = text(args.text) || cannot("Say what to add.");
      return { run: () => { updateSlots(id, slots.map((s) => s.id), (s) => { s.prompt = stampPrompt(s.prompt || s.name, words); }); return `Added to ${plural(slots.length, "prompt")}.`; } };
    }

    case "draw": return drawing(pick(args), text(args.change), args.frames === undefined ? undefined : Math.min(12, Math.max(1, Math.round(number(args.frames, 1)))));
    case "add_frames": return drawing(pick({ names: [args.name] }).slice(0, 1), text(args.what) || "The movement carries on", Math.min(12, Math.max(1, Math.round(number(args.count, 2)))), true);
    case "keep": {
      const all = await waitingDrawings(args);
      // Newest first: older drawings of the same sprite stay on Review.
      const newest = all.filter((w, i) => all.findIndex((o) => o.item.name === w.item.name) === i);
      return {
        question: `Keep ${plural(newest.length, "drawing")}?`, detail: `${names(newest.map((w) => w.item.name))}. ${newest.length === 1 ? "It takes" : "They take"} the place of what's there now.`, yes: "Keep",
        run: async () => {
          let kept = 0;
          for (const { item, done } of newest) if (!keepInLibrary(item).error) { await done(); kept++; }
          return `Kept ${plural(kept, "drawing")}.`;
        },
      };
    }
    case "discard": {
      const all = await waitingDrawings(args);
      return { question: `Throw away ${plural(all.length, "drawing")}?`, detail: `${names([...new Set(all.map((w) => w.item.name))])}. This can't be undone.`, yes: "Throw away", run: async () => { for (const w of all) await w.done(); return `Threw away ${plural(all.length, "drawing")}.`; } };
    }

    case "suggest_guide": {
      const { id } = project();
      const { section } = args;
      if (!isSection(section)) return cannot("The Game Guide has no such section.");
      if (loadGuide(id).sections[section]?.locked) cannot(`${sectionLabel(section)} is locked in the Game Guide.`);
      return { run: () => (suggest(id, { [section]: text(args.text) }, "Ask Atelier", args.mode === "replace" ? "replace" : "add") ? `Suggested for ${sectionLabel(section)}. Approve it on Overview.` : "The Game Guide already says that.") };
    }

    case "export": {
      const game = await openGame();
      const ready = game.project!.slots.filter((s) => !s.archived && (s.status === "ready" || s.status === "changed") && slotSpec(s).type !== "code");
      const wanted = args.names === undefined ? ready : pick(args).filter((s) => ready.includes(s) || ready.some((r) => r.id === s.id));
      if (!wanted.length) cannot("No sprites are Ready. Mark one Ready first.");
      const skip = ready.filter((s) => !wanted.some((w) => w.id === s.id)).map((s) => s.name);
      return { question: `Send ${plural(wanted.length)} to ${game.handshake!.game.name}?`, detail: `${names(wanted.map((s) => s.name))}. ${game.folder ? "The files go in your game's folder." : "No folder is linked, so it downloads a zip."}`, yes: "Send", run: async () => { await useGame.getState().exportToGame({ skip }); return useGame.getState().exportMessage ?? "Sent."; } };
    }
    case "export_on_save": {
      await openGame();
      const on = args.on !== false;
      return { asks: on ? "send" : null, question: "Export on every save?", detail: "While the Simulator is watching, Ready sprites go to your game's folder each time you save.", yes: "Turn on", run: async () => { await useGame.getState().updateProject({ exportOnSave: on }); return on ? "On." : "Off."; } };
    }
    case "check_game_art": { await openGame(); return { run: async () => { await useGame.getState().checkHandshake(); return useGame.getState().connectionError ?? "Up to date with your game's own art."; } }; }
    case "live_preview": { const { id } = project(); return { run: () => useLivePreview.getState().start(id) }; }
    case "get_latest": case "send_to_github": {
      const p = project();
      if (!p.game?.github) cannot("Connect this project to GitHub on Overview first.");
      const act = useGitHub.getState();
      if (action === "get_latest") return { run: () => act.getLatest(p.id) };
      // The desktop app asks, once it knows what would be sent.
      return { asks: null, run: () => act.send(p.id) };
    }
    case "disconnect_game": { const game = await openGame(); return { question: `Disconnect ${game.handshake!.game.name}?`, detail: "Your sprites stay in Atelier, and your game's files aren't touched.", yes: "Disconnect", run: async () => { await useGame.getState().disconnect(); return "Disconnected."; } }; }

    case "set_ai_model": {
      const model = args.model === "haiku" || args.model === "sonnet" ? args.model : cannot("Choose Haiku or Sonnet.");
      return { run: () => { saveAi({ ...loadAi(), model }); return `Drawing with ${model === "haiku" ? "Haiku" : "Sonnet"} now.`; } };
    }
    case "set_monthly_cap": {
      const dollars = Math.round(number(args.dollars, 0));
      if (dollars < 1 || dollars > 500) cannot("The cap can be $1 to $500 a month.");
      const now = loadAi().monthlyCap;
      return { asks: dollars > now ? "money" : null, question: `Raise the monthly AI cap to $${dollars}?`, detail: `It's $${now} now.`, yes: "Raise it", run: () => { saveAi({ ...loadAi(), monthlyCap: dollars }); return `The cap is $${dollars} a month.`; } };
    }

    case "undo": case "redo": {
      const { state } = editor();
      const times = Math.min(50, Math.max(1, Math.round(number(args.times, 1))));
      return { run: () => { for (let i = 0; i < times; i++) state[action](); return action === "undo" ? "Undone." : "Redone."; } };
    }
    case "play": { editor(); return { run: () => { useTimeline.getState().setPlaying(true); return "Playing."; } }; }
    case "stop": { editor(); return { run: () => { useTimeline.getState().setPlaying(false); return "Stopped."; } }; }
    case "add_frame": { const { state, engine } = editor(); return { run: () => { if (args.copy === true) engine.duplicateFrame(); else state.addFrame(); return "Added a frame."; } }; }
    case "delete_frame": {
      const { engine, frames, one, at } = frame(args.frame);
      if (frames.length < 2) cannot("A sprite needs at least one frame.");
      return { question: `Delete frame ${at + 1}?`, detail: "Undo brings it back.", yes: "Delete", run: () => { engine.deleteFrame(one.id); return `Deleted frame ${at + 1}.`; } };
    }
    case "go_to_frame": { const { state, one, at } = frame(args.frame ?? 0); return { run: () => { state.showFrame(one.id); return `Frame ${at + 1}.`; } }; }
    case "frame_time": {
      const { engine, frames, one } = frame(args.frame);
      const ms = Math.min(5000, Math.max(16, Math.round(number(args.ms, 0)))) || cannot("Say how long, in milliseconds.");
      return { run: () => { engine.setFrameDuration(args.frame === undefined ? frames.map((f) => f.id) : [one.id], ms); return `${ms} ms a frame.`; } };
    }
    case "onion_skin": { const { engine } = editor(); const on = args.on !== false; return { run: () => { engine.setOnionSkin(on); useTimeline.getState().setOnion(on); return on ? "Onion skin is on." : "Onion skin is off."; } }; }
    case "tool": {
      const { state } = editor();
      const tool = (["pencil", "eraser", "bucket", "eyedropper", "line", "rect", "ellipse", "select", "lasso", "wand", "move", "hand"] as const).find((t) => t === args.tool) ?? cannot("There's no such tool for sprites.");
      return { run: () => { state.setTool(tool); return `Picked the ${tool}.`; } };
    }
    case "color": { const { engine } = editor(); const hex = HEX.test(text(args.hex)) ? text(args.hex).toLowerCase() : cannot("Say the color as a code like #ff8800."); return { run: () => { engine.setPaintStyle({ color: hex }); return `Drawing with ${hex}.`; } }; }
    case "flip": { const { state } = editor(); const way = args.way === "vertical" ? "vertical" : "horizontal"; return { run: () => { state.flipSprite(way); return "Flipped."; } }; }
    case "rotate": { const { state } = editor(); const turns = ((Math.round(number(args.quarter_turns, 1)) % 4) + 4) % 4; return { run: () => { if (turns >= 2) state.rotateSprite(2); if (turns % 2) state.rotateSprite(1); return "Turned."; } }; }
    case "move_art": { const { state } = editor(); const dx = Math.round(number(args.right, 0)), dy = Math.round(number(args.down, 0)); return { run: () => { state.nudge(dx, dy); return "Moved."; } }; }
    case "add_layer": { const { state } = editor(); return { run: async () => { await state.addEmptyLayer(); const id = useEditor.getState().activeLayerId; if (id && text(args.name)) state.renameLayer(id, text(args.name).slice(0, 40)); return "Added a layer."; } }; }
    case "rename_layer": { const { state, one } = layer(args.layer); const name = text(args.name) || cannot("Say the new name."); return { run: () => { state.renameLayer(one.id, name.slice(0, 40)); return `Renamed to ${name}.`; } }; }
    case "delete_layer": { const { state, one } = layer(args.layer); return { question: `Delete the layer "${one.name}"?`, detail: "Undo brings it back.", yes: "Delete", run: () => { state.deleteLayer(one.id); return `Deleted ${one.name}.`; } }; }
    case "show_layer": { const { state, one } = layer(args.layer); const on = args.on !== false; return { run: () => { if (one.visible !== on) state.toggleVisibility(one.id); return on ? `${one.name} shows.` : `${one.name} is hidden.`; } }; }
    case "select": { const { state } = editor(); return { run: () => { if (args.what === "none") state.deselect(); else if (args.what === "invert") state.invertSelection(); else state.selectAll(); return "Done."; } }; }
    case "delete_selected": { const { state } = editor(); return { question: "Clear the selected pixels?", detail: "Undo brings them back.", yes: "Clear", run: async () => { await state.deleteSelectionContents(); return "Cleared."; } }; }
    case "fill_selected": { const { state } = editor(); const hex = HEX.test(text(args.hex)) ? text(args.hex) : cannot("Say the color as a code like #ff8800."); return { run: async () => { await state.fillSelection(hex); return "Filled."; } }; }
    case "zoom": { const { state } = editor(); return { run: () => { if (args.to === "in") state.zoomIn(); else if (args.to === "out") state.zoomOut(); else state.fitToView(); return "Done."; } }; }
    case "save_file": { const { state } = editor(); return { run: async () => { await state.saveProject(); return "Saved. Look in your Downloads."; } }; }
    case "reset_panels": return { run: () => { usePanels.getState().change(DEFAULT_LAYOUT); return "The panels are back where they started."; } };
  }
}

/** The connected game, open and ready to use. */
async function openGame() {
  const { id, game } = project();
  if (!game?.connected) cannot("Connect a game on Overview first.");
  const store = useGame.getState();
  await store.load();
  if (useGame.getState().project?.id !== id) await store.selectProject(id);
  const now = useGame.getState();
  return now.project && now.handshake ? now : cannot("Connect a game on Overview first.");
}

/** Put planned rows in the Library. Rows it already has are skipped. */
export function addRows(projectId: string, rows: PlanRow[]): SpriteSlot[] {
  return rows.filter((r) => !r.slotId).map((r) => addSlot(projectId, { name: r.name, category: r.category, width: r.width, height: r.height, sequence: sequenceFor(r.frames), prompt: r.prompt || undefined, plan: "new", status: "planned" }));
}

// ---------------------------------------------------------------------------
// What the model is told
// ---------------------------------------------------------------------------

export function describePlace(): string {
  const p = place.projectId ? getProject(place.projectId) : undefined;
  const lines = [`Page: ${place.page}`];
  if (!p) return [...lines, `Projects: ${loadProjects().map((x) => x.name).join(", ")}`].join("\n");
  const live = p.slots.filter((s) => !s.archived);
  lines.push(`Project: ${p.name}. Game connected: ${p.game?.connected ? "yes" : "no"}. GitHub connected: ${p.game?.github ? "yes" : "no"}.`);
  const waiting = [...new Set(loadInbox().filter((i) => i.projectId === p.id).map((i) => i.name))];
  if (waiting.length) lines.push(`Waiting on Review: ${waiting.join(", ")}`);
  const editing = place.page === "sprite" && place.sprite ? useEditor.getState() : null;
  if (editing?.engine) {
    const frames = editing.engine.graph.getFrames();
    lines.push(`Sprite open in the editor: ${place.sprite}. Frames: ${frames.length}, on frame ${frames.findIndex((f) => f.id === editing.engine!.graph.getActiveFrameId()) + 1}. Layers: ${editing.layers.map((l) => l.name).join(", ")}. Tool: ${editing.activeTool}.`);
  }
  const colors = p.palette.slice(0, 32).join(" ");
  if (colors) lines.push(`Colors: ${colors}`);
  const guide = guideMarkdown(loadGuide(p.id), p.name).trim();
  if (guide.includes("##")) lines.push(`Game Guide:\n${guide}`);
  lines.push(`Sprites (${live.length}), as name|category|size|status|type|labels:`);
  lines.push(...live.slice(0, MAX_SPRITES).map((s) => [s.name, s.category, `${s.width}x${s.height}`, s.status, slotSpec(s).type, (s.labels ?? []).join(" ")].join("|")));
  if (live.length > MAX_SPRITES) lines.push(`and ${live.length - MAX_SPRITES} more`);
  return lines.join("\n");
}

/** A few things worth doing from here, worked out without AI. */
export function ideas(): string[] {
  const p = place.projectId ? getProject(place.projectId) : undefined;
  if (!p) return ["Open my projects", "Open help"];
  if (place.page === "sprite") return ["Add a frame", "Play", "Flip it"];
  const out: string[] = [];
  const live = p.slots.filter((s) => !s.archived);
  if (loadInbox().some((i) => i.projectId === p.id) && place.page !== "review") out.push("Open Review");
  if (!live.length) out.push("Open the Plan");
  if (live.some((s) => s.status === "planned" || s.status === "in-progress")) out.push("Show my unfinished sprites");
  if (p.game?.connected && live.some((s) => s.status === "ready" || s.status === "changed") && place.page !== "export") out.push("Open Export");
  if (place.page !== "library" && live.length) out.push("Open the Library");
  return out.slice(0, 3);
}

// ---------------------------------------------------------------------------
// The conversation
// ---------------------------------------------------------------------------

const KEEP_LINES = 40;
let nextId = 1;

export const useAssist = create<Assist>((set, get) => {
  const say = (who: Line["who"], words: string, bad?: boolean) => {
    if (words) set({ lines: [...get().lines, { id: nextId++, who, text: words, ...(bad ? { bad } : {}) }].slice(-KEEP_LINES) });
  };

  /** Do steps in order. The first one that needs a yes stops the rest until it has one. */
  async function work(steps: Step[]): Promise<void> {
    for (let i = 0; i < steps.length && !stopped; i++) {
      try {
        const ready = await prepare(steps[i]);
        // A step that comes with a question is never run without asking it.
        const asks = ready.asks === undefined ? actionDef(steps[i].action).asks ?? (ready.question ? "remove" : undefined) : ready.asks;
        if (asks) {
          set({ waiting: { asks, question: ready.question ?? `${actionDef(steps[i].action).does}?`, detail: ready.detail ?? "", yes: ready.yes ?? "Yes", run: async () => ready.run(), rest: steps.slice(i + 1) } });
          return;
        }
        say("atelier", await ready.run());
      } catch (err) {
        say("atelier", err instanceof Cannot ? err.message : `That didn't work: ${(err as Error).message}`, true);
        return;
      }
    }
  }

  return {
    open: false,
    lines: [],
    next: [],
    busy: "",
    waiting: null,
    needKey: false,
    setOpen: (open) => set({ open }),
    clear: () => set({ lines: [], next: [], waiting: null, needKey: false }),
    stop: () => { stopped = true; },

    send: async (words) => {
      const request = words.trim();
      if (!request || get().busy) return;
      stopped = false;
      // Asking for something else is a no to whatever was waiting.
      set({ open: true, waiting: null, next: [], needKey: false, busy: "Thinking" });
      const before = get().lines.slice(-6).map((l) => `${l.who === "you" ? "User" : "Atelier"}: ${l.text}`);
      say("you", request);
      try {
        const sprites = place.projectId ? getProject(place.projectId)?.slots.map((s) => s.name) ?? [] : [];
        let answer = readPlainly(request, sprites, place.page === "sprite");
        if (!answer) {
          const got = await askAi("ask", `${describePlace()}${before.length ? `\nEarlier:\n${before.join("\n")}` : ""}`, request);
          if (stopped) return;
          if (got.needKey) {
            set({ needKey: true });
            return say("atelier", "I can do simple things like \"show my unfinished sprites\" for free. For the rest, add your AI key.", true);
          }
          answer = got.answer ? readAnswer(got.answer) : null;
          if (!answer) return say("atelier", got.error ?? "I didn't get that. Say it another way.", true);
        }
        say("atelier", answer.say);
        await work(answer.steps);
        set({ next: answer.next });
      } finally {
        set({ busy: "" });
      }
    },

    answer: async (yes) => {
      const { waiting } = get();
      if (!waiting || get().busy) return;
      set({ waiting: null });
      if (!yes) return say("atelier", "OK, I didn't do that.");
      stopped = false;
      set({ busy: "Working" });
      try {
        say("atelier", await waiting.run());
        await work(waiting.rest);
      } catch (err) {
        say("atelier", `That didn't work: ${(err as Error).message}`, true);
      } finally {
        set({ busy: "" });
      }
    },
  };
});
