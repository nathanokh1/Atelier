/** What the desktop app gives the page (NOK-170). Undefined in a browser. */
export interface DesktopKeys {
  anthropicKey: string;
  openaiKey: string;
}

export interface SetupResult {
  ok: boolean;
  /** Said no in the confirmation: nothing happened. */
  cancelled?: boolean;
  message: string;
  /** The branch the changes are on, and the one the game was on before. */
  branch?: string;
  from?: string;
}

export interface StepResult {
  ok: boolean;
  message: string;
}

export interface GitHubStatus {
  /** GitHub's own tool, `gh`, is on this computer. */
  installed: boolean;
  signedIn: boolean;
  login?: string;
  /** Why GitHub can't be asked at all, in words for the user. */
  problem?: string;
}

export interface GitHubRepo {
  /** "owner/name" */
  name: string;
  private: boolean;
  language: string;
  updated: string;
}

export interface GitHubState {
  ok: boolean;
  repo: string;
  branch: string;
  /** Changes on GitHub that aren't here yet. */
  behind: number;
  ahead: number;
  /** Files changed here and not committed. */
  unsaved: number;
  message?: string;
}

export type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";
export type MenuCommand = EditCommand | "deselect" | "new" | "open" | "import" | "save" | "export";

export interface DesktopBridge {
  platform: string;
  /** The app's menu bar. Missing in apps from before it worked on the art. */
  menu?: {
    on(listener: (command: MenuCommand) => void): () => void;
    /** Do it the ordinary way, to the text on the page. */
    native(command: EditCommand): void;
    /** Which items make sense on the page on screen. */
    state(page: { editing: boolean; photo: boolean }): void;
  };
  /** The app's own agent server, apart from the one a browser copy uses. */
  agentUrl: string;
  /** Kept encrypted, with the encryption key in the system keychain. */
  keys: { load(): DesktopKeys; save(keys: DesktopKeys): void };
  /** Claude Code, setting up a game by itself. Takes the name of a folder the page was given, never a path. */
  setup: {
    available(): Promise<boolean>;
    start(folderName: string, game: string, artFolder: string): Promise<SetupResult>;
    stop(): void;
    onProgress(listener: (line: string) => void): () => void;
    /** Claude Code reads the game and answers with a Game Guide in Markdown. It can't change anything. */
    writeGuide(projectId: string): Promise<StepResult & { cancelled?: boolean }>;
  };
  /** Each project's game folder. Pages name a project and a place inside its folder, never a path. */
  games: {
    /** The name of the game's folder, or null when the app doesn't know it. */
    known(projectId: string): Promise<string | null>;
    /** The page has just been given this folder: the app notes which project it's for. */
    remember(projectId: string, folderName: string, artFolder: string): Promise<boolean>;
    /** The project now uses a folder only the browser can open. */
    forget?(projectId: string): Promise<void>;
    list(projectId: string, at: string): Promise<{ name: string; folder: boolean }[]>;
    kind(projectId: string, at: string): Promise<"folder" | "file" | null>;
    read(projectId: string, at: string): Promise<{ data: Uint8Array; lastModified: number }>;
    write(projectId: string, at: string, data: string | Uint8Array): Promise<void>;
    mkdir(projectId: string, at: string): Promise<void>;
    remove(projectId: string, at: string): Promise<void>;
  };
  /** The app updating itself. Missing in apps from before it could. */
  update?: {
    check(now?: boolean): Promise<{ available: boolean; checked?: boolean; version?: string }>;
    /** Closes and reopens the app when it works, so an answer means it didn't. */
    install(): Promise<StepResult>;
  };
  github: {
    status(): Promise<GitHubStatus>;
    signIn(): Promise<StepResult>;
    /** The one-time code to type on GitHub's page. */
    onCode(listener: (code: string) => void): () => void;
    stop(): void;
    repos(): Promise<{ repos: GitHubRepo[]; error?: string }>;
    /** Where games usually go. Only where the page has to ask for the place itself. */
    suggestFolder?(): Promise<string>;
    /** Downloads it into `parent`, or asks where to put it. */
    download(projectId: string, repo: string, parent?: string): Promise<StepResult & { cancelled?: boolean; folder?: string }>;
    onProgress(listener: (line: string) => void): () => void;
    check(projectId: string): Promise<GitHubState>;
    getLatest(projectId: string): Promise<StepResult>;
    /** Asks first, then puts the art on its own branch. `url` is where to look it over. */
    send(projectId: string): Promise<StepResult & { cancelled?: boolean; url?: string }>;
  };
  /** Builds the game and runs it in the iPhone Simulator. Asks first. */
  preview: {
    available(): Promise<{ ok: boolean; reason: string }>;
    start(projectId: string): Promise<StepResult & { cancelled?: boolean }>;
    stop(): void;
    onProgress(listener: (line: string) => void): () => void;
  };
}

export function desktop(): DesktopBridge | undefined {
  return typeof window === "undefined" ? undefined : (window as { atelierDesktop?: DesktopBridge }).atelierDesktop;
}

/**
 * Where this copy's agent server is. Copies that share one also share their
 * project lists, so the desktop app has its own.
 */
export function agentUrl(): string {
  return desktop()?.agentUrl ?? `http://127.0.0.1:${process.env.NEXT_PUBLIC_ATELIER_AGENT_PORT ?? 4319}`;
}
