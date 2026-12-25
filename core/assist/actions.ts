// Everything Ask Atelier can do. One list: the model is told these, and
// state/assist.ts carries them out. An action not in here can't happen.
//
// `asks`: Atelier shows what will happen and waits for a yes. That is decided
// here, never by the model.

export type Asks = "money" | "replace" | "send" | "remove";

export interface ActionDef {
  /** Its arguments, as the model should send them. */
  args: string;
  does: string;
  asks?: Asks;
  /** Only while the Sprite editor is open. */
  editor?: true;
  /** Works with no project open. */
  anywhere?: true;
}

export const PAGES = ["home", "projects", "overview", "plan", "library", "upgrades", "sprite", "review", "export", "settings", "help"] as const;
export type PageId = (typeof PAGES)[number];

export const ACTIONS = {
  // Getting around
  go: { args: `{page:"${PAGES.join("|")}"}`, does: "Open a page", anywhere: true },
  open_sprite: { args: "{name}", does: "Open a sprite in the Sprite editor" },
  find_help: { args: "{about}", does: "Find a help article", anywhere: true },
  open_project: { args: "{name}", does: "Open another project", anywhere: true },
  show_sprites: { args: '{status?:"unfinished|in-game-code|planned|in-progress|ready|changed|exported|archived",category?,type?:"fixed|frames|nineSlice|states|parts|code",label?,text?}', does: "Show only these sprites in the Library" },
  // Projects
  new_project: { args: "{name}", does: "Make a project and start its setup", anywhere: true },
  rename_project: { args: "{name}", does: "Rename this project" },
  duplicate_project: { args: "{}", does: "Copy this project" },
  save_project_file: { args: "{}", does: "Save this project as a file to share" },
  remove_project: { args: "{}", does: "Remove this project from Atelier", asks: "remove" },
  // The plan and the Library
  add_sprites: { args: "{sprites:[{name,category,width,height,frames,prompt}]}", does: "Add planned sprites to the Library, not drawn yet" },
  mark: { args: '{names:[],status:"ready|in-progress|planned"}', does: "Change where sprites are in the work" },
  label: { args: "{names:[],label,remove?:true}", does: "Add or remove a label" },
  archive: { args: "{names:[],restore?:true}", does: "Hide sprites from the Library, or bring them back" },
  set_prompt: { args: "{name,text}", does: "Set the words a sprite is drawn from" },
  add_to_prompts: { args: "{names:[],text}", does: "Add words to several sprites' prompts" },
  // Drawing with AI
  draw: { args: "{names:[],change?,frames?}", does: "Draw sprites with AI, or redraw them with a change. Results go to Review", asks: "money" },
  add_frames: { args: "{name,what,count}", does: "Draw the frames that come next with AI. Results go to Review", asks: "money" },
  keep: { args: '{names:["all" or names]}', does: "Keep drawings waiting on Review", asks: "replace" },
  discard: { args: '{names:["all" or names]}', does: "Throw away drawings waiting on Review", asks: "remove" },
  // The Game Guide
  suggest_guide: { args: '{section:"game|style|colors|sizes|animation|ui|naming|rules",text,mode:"add|replace"}', does: "Suggest a change to the Game Guide, for the user to approve" },
  // The game
  export: { args: "{names?:[]}", does: "Send Ready sprites to the game's folder", asks: "send" },
  export_on_save: { args: "{on:true|false}", does: "Export by itself on every save while the Simulator is watching" },
  check_game_art: { args: "{}", does: "Read the game's own art again" },
  live_preview: { args: "{}", does: "Build the game and run it in the iPhone Simulator (Mac app)" },
  get_latest: { args: "{}", does: "Get the newest files from GitHub (Mac app)" },
  send_to_github: { args: "{}", does: "Send the game's art to its own branch on GitHub (Mac app)" },
  disconnect_game: { args: "{}", does: "Unlink the game from this project", asks: "remove" },
  // Settings
  set_ai_model: { args: '{model:"haiku|sonnet"}', does: "Choose the Claude model: haiku is cheaper, sonnet draws better", anywhere: true },
  set_monthly_cap: { args: "{dollars}", does: "Change the most Atelier spends on AI a month", asks: "money", anywhere: true },
  // The Sprite editor. All of these can be undone.
  undo: { args: "{times?}", does: "Undo", editor: true },
  redo: { args: "{times?}", does: "Redo", editor: true },
  play: { args: "{}", does: "Play the animation", editor: true },
  stop: { args: "{}", does: "Stop the animation", editor: true },
  add_frame: { args: "{copy?:true}", does: "Add an empty frame, or a copy of this one", editor: true },
  delete_frame: { args: "{frame?}", does: "Delete a frame, counted from 1", asks: "remove", editor: true },
  go_to_frame: { args: "{frame}", does: "Show a frame, counted from 1", editor: true },
  frame_time: { args: "{ms,frame?}", does: "How long frames show: one frame, or all of them", editor: true },
  onion_skin: { args: "{on:true|false}", does: "Show the frames before and after, faintly", editor: true },
  tool: { args: '{tool:"pencil|eraser|bucket|eyedropper|line|rect|ellipse|select|lasso|wand|move|hand"}', does: "Pick a drawing tool", editor: true },
  color: { args: '{hex:"#rrggbb"}', does: "Pick the drawing color", editor: true },
  flip: { args: '{way:"horizontal|vertical"}', does: "Flip the sprite", editor: true },
  rotate: { args: "{quarter_turns:1|2|3}", does: "Turn the sprite clockwise", editor: true },
  move_art: { args: "{right,down}", does: "Move the art by whole pixels. Negative goes left or up", editor: true },
  add_layer: { args: "{name}", does: "Add a layer", editor: true },
  rename_layer: { args: "{layer,name}", does: "Rename a layer", editor: true },
  delete_layer: { args: "{layer}", does: "Delete a layer", asks: "remove", editor: true },
  show_layer: { args: "{layer,on:true|false}", does: "Show or hide a layer", editor: true },
  select: { args: '{what:"all|none|invert"}', does: "Select pixels", editor: true },
  delete_selected: { args: "{}", does: "Clear the selected pixels", asks: "remove", editor: true },
  fill_selected: { args: '{hex:"#rrggbb"}', does: "Fill the selected pixels", editor: true },
  zoom: { args: '{to:"in|out|fit"}', does: "Zoom the canvas", editor: true },
  save_file: { args: "{}", does: "Save this sprite as a file", editor: true },
  reset_panels: { args: "{}", does: "Put the editor's panels back where they started", editor: true },
} as const satisfies Record<string, ActionDef>;

export type ActionId = keyof typeof ACTIONS;
export const actionDef = (id: ActionId): ActionDef => ACTIONS[id];
export const isAction = (id: unknown): id is ActionId => typeof id === "string" && Object.prototype.hasOwnProperty.call(ACTIONS, id);

export function actionList(): string {
  return (Object.entries(ACTIONS) as [ActionId, ActionDef][]).map(([id, a]) => `${id} ${a.args}: ${a.does}${a.editor ? " (Sprite editor only)" : ""}`).join("\n");
}

export interface Step {
  action: ActionId;
  args: Record<string, unknown>;
}

export interface Answer {
  say: string;
  steps: Step[];
  next: string[];
}

const MAX_STEPS = 12;

/** A model's answer made safe: only known actions, only plain text. */
export function readAnswer(raw: Record<string, unknown> | null): Answer | null {
  if (!raw) return null;
  const steps = (Array.isArray(raw.do) ? raw.do : []).flatMap((s): Step[] => {
    const step = s as { action?: unknown; args?: unknown } | null;
    if (!isAction(step?.action)) return [];
    const args = step!.args && typeof step!.args === "object" && !Array.isArray(step!.args) ? (step!.args as Record<string, unknown>) : {};
    return [{ action: step!.action, args }];
  }).slice(0, MAX_STEPS);
  const say = typeof raw.say === "string" ? raw.say.trim().slice(0, 600) : "";
  if (!say && !steps.length) return null;
  const next = (Array.isArray(raw.next) ? raw.next : []).filter((n): n is string => typeof n === "string" && Boolean(n.trim())).map((n) => n.trim().slice(0, 60)).slice(0, 3);
  return { say, steps, next };
}

// ---------------------------------------------------------------------------
// Plain requests that need no AI, so they're free and instant
// ---------------------------------------------------------------------------

const PAGE_WORDS: [RegExp, PageId][] = [[/^home( page)?$/, "home"], [/^(my |all )?projects$/, "projects"], [/^(the )?overview$/, "overview"], [/^(the )?plan$/, "plan"], [/^(the |my )?library$/, "library"], [/^(the )?upgrades$/, "upgrades"], [/^(the )?(sprite )?editor$/, "sprite"], [/^(the )?review$/, "review"], [/^(the )?export$/, "export"], [/^(the |my )?settings$/, "settings"], [/^(the )?(help|learning center)$/, "help"]];
const STATUS_WORDS: [RegExp, string][] = [[/\b(unfinished|not (done|finished)|left to do|to ?do)\b/, "unfinished"], [/\bplanned\b/, "planned"], [/\bin progress\b/, "in-progress"], [/\bready\b/, "ready"], [/\bchanged\b/, "changed"], [/\bexported\b/, "exported"], [/\barchived\b/, "archived"], [/\bin (the )?(game )?code\b/, "in-game-code"]];

/** What a short, clear request means, or null when it needs a model. */
export function readPlainly(text: string, sprites: string[], inEditor: boolean): Answer | null {
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, "").replace(/^(please|can you|could you)\s+/, "").replace(/\s+please$/, "");
  const one = (say: string, action: ActionId, args: Record<string, unknown> = {}): Answer => ({ say, steps: [{ action, args }], next: [] });
  const place = /^(?:open|go to|show(?: me)?|take me to)\s+(.+?)(?:\s+page)?$/.exec(t)?.[1];
  if (place) {
    const page = PAGE_WORDS.find(([re]) => re.test(place))?.[1];
    if (page) return one("", "go", { page });
    const name = sprites.find((s) => s.toLowerCase() === place);
    if (name) return one("", "open_sprite", { name });
  }
  if (/^(show|list|find|see|what)\b/.test(t) && /\bsprites?\b/.test(t) && !/\b(how|why)\b/.test(t)) {
    const rest = t.replace(/^(show|list|find|see|what)( me)?( are)?( all)?( of)?( my| the)?\s*/, "").replace(/\bsprites?\b/, "").replace(/\b(are|that are|which are)\b/g, "").trim();
    const status = STATUS_WORDS.find(([re]) => re.test(rest) && !rest.replace(re, "").trim())?.[1];
    if (status) return one("", "show_sprites", { status });
    if (!rest) return one("", "show_sprites");
  }
  const mark = /^mark\s+(.+?)\s+(?:as\s+)?ready$/.exec(t)?.[1];
  const marked = mark && sprites.find((s) => s.toLowerCase() === mark);
  if (marked) return one("", "mark", { names: [marked], status: "ready" });
  if (inEditor) {
    const simple: [RegExp, ActionId, Record<string, unknown>][] = [[/^undo$/, "undo", {}], [/^redo$/, "redo", {}], [/^play$/, "play", {}], [/^(stop|pause)$/, "stop", {}], [/^add a?n? ?(new )?frame$/, "add_frame", {}], [/^(copy|duplicate) (this |the )?frame$/, "add_frame", { copy: true }], [/^zoom in$/, "zoom", { to: "in" }], [/^zoom out$/, "zoom", { to: "out" }], [/^(zoom to fit|fit)$/, "zoom", { to: "fit" }], [/^flip( it| horizontally)?$/, "flip", { way: "horizontal" }], [/^flip vertically$/, "flip", { way: "vertical" }]];
    const hit = simple.find(([re]) => re.test(t));
    if (hit) return one("", hit[1], hit[2]);
  }
  return null;
}
