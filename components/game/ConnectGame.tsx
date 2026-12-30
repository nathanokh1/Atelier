"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, FolderOpen, Github, Loader2, RefreshCw, Sparkles, TriangleAlert, Wand2 } from "lucide-react";
import { loadAi } from "@/components/home/ai-settings";
import { cn } from "@/components/ui/cn";
import { desktop } from "@/core/desktop";
import { HANDSHAKE_FILE } from "@/core/game";
import { canLinkFolders, droppedFolder } from "@/state/game-folder";
import type { GameKind } from "@/state/game-finder";
import { CONNECT_STEPS, isWatching, useGame, type Connecting, type SetupRun } from "@/state/game-store";
import { gameNotes } from "@/state/game-notes";
import { getProject, onProjectsChange, setGameLink } from "@/state/projects";
import { studioPath } from "@/state/studio";
import { ConnectionPill } from "./ConnectionPill";
import { GitHubDownload, GitHubRow, PRIMARY, SECONDARY } from "./GitHubPanel";
import { LivePreviewSetup } from "./LivePreviewSetup";

/**
 * A project's game, on Overview. Choose the game's folder and Atelier does the
 * rest; after that this shows what is connected and what isn't.
 */
export function ConnectGame({ projectId, onNew }: { projectId: string; onNew?: () => void }) {
  const connecting = useGame((s) => (s.connecting?.projectId === projectId ? s.connecting : null));
  const [connected, setConnected] = useState(() => Boolean(getProject(projectId)?.game?.connected));
  const [madeWith, setMadeWith] = useState(() => getProject(projectId)?.game?.madeWith);
  useEffect(() => {
    const read = () => {
      const game = getProject(projectId)?.game;
      setConnected(Boolean(game?.connected));
      setMadeWith(game?.madeWith);
    };
    read();
    return onProjectsChange(read);
  }, [projectId]);
  return (
    <section aria-label="Your game" className="rounded-xl border border-panel-border bg-panel">
      <h2 className="border-b border-panel-border px-5 py-3 text-sm font-semibold">Your game</h2>
      <div className="p-5">
        {connecting?.phase === "running" ? <Progress state={connecting} />
          : connecting?.phase === "setup" ? <Setup state={connecting} />
          : connected && !connecting ? <Connected projectId={projectId} />
          : madeWith && !connecting ? <Linked projectId={projectId} kind={madeWith as GameKind} />
          : <Choose projectId={projectId} error={connecting?.error} onNew={onNew} />}
      </div>
    </section>
  );
}

const CARD = "flex flex-1 basis-44 flex-col items-start gap-1.5 rounded-xl border border-panel-border bg-panel-sunken p-4 text-left hover:border-[#ffb38a] disabled:opacity-50";

/** Where the game is: GitHub, a folder here, or nowhere yet. */
function Choose({ projectId, error, onNew }: { projectId: string; error?: string; onNew?: () => void }) {
  const connectGame = useGame((s) => s.connectGame);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [can, setCan] = useState(true);
  const [github, setGithub] = useState(() => new URLSearchParams(window.location.search).get("connect") === "github");
  const pick = () => { setBusy(true); void connectGame(projectId).finally(() => setBusy(false)); };
  useEffect(() => setCan(canLinkFolders()), []);
  if (github) return <GitHubDownload projectId={projectId} onBack={() => setGithub(false)} />;
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void connectGame(projectId, droppedFolder(e.dataTransfer)); }}
      className={cn("flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-8 text-center", over ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border")}
    >
      <p className="text-lg font-semibold text-ink">Connect your game</p>
      <p className="max-w-md text-sm text-ink-dim">Where is it? Atelier finds the art and does the rest.</p>
      {error && <p role="alert" className="flex max-w-lg items-start gap-2 text-left text-sm text-amber-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" />{error}</p>}
      <div className="flex w-full max-w-3xl flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => setGithub(true)} className={CARD}>
          <Github size={18} className="text-[#ffb38a]" /><span className="font-semibold text-ink">From GitHub</span>
          <span className="text-xs text-ink-dim">Downloads the game here and tells you when it changes.</span>
        </button>
        {can && (
          <button type="button" disabled={busy} onClick={pick} aria-label="Choose game folder" className={CARD}>
            {busy ? <Loader2 size={18} className="animate-spin text-[#ffb38a]" /> : <FolderOpen size={18} className="text-[#ffb38a]" />}<span className="font-semibold text-ink">{busy ? "Waiting for your folder…" : "Folder on this computer"}</span>
            <span className="text-xs text-ink-dim">Choose the game&apos;s main folder, with the whole project in it.</span>
          </button>
        )}
        {onNew && (
          <button type="button" disabled={busy} onClick={onNew} className={CARD}>
            <Wand2 size={18} className="text-[#ffb38a]" /><span className="font-semibold text-ink">New game</span>
            <span className="text-xs text-ink-dim">There&apos;s no game yet. Start with the art.</span>
          </button>
        )}
      </div>
      {can ? <p className="text-xs text-ink-faint">Or drag the folder here. Connecting doesn&apos;t change your game&apos;s files.</p>
        : <p className="text-sm text-ink-dim">This browser can&apos;t open folders. Use Chrome or Edge, or load the sprite list from your game.</p>}
      <HandshakeFile projectId={projectId} />
    </div>
  );
}

function HandshakeFile({ projectId }: { projectId: string }) {
  const connectFile = useGame((s) => s.connectFile);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const read = async (f: File) => {
    setBusy(true);
    try {
      await connectFile(projectId, await f.text());
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={() => input.current?.click()} className="text-xs text-ink-dim underline hover:text-ink">{busy ? "Reading the file…" : "Load a sprite list file instead"}</button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
    </>
  );
}

function Progress({ state }: { state: Connecting }) {
  return (
    <div className="mx-auto max-w-md py-6" role="status" aria-label="Connecting your game">
      <p className="mb-4 text-lg font-semibold text-ink">Connecting {state.root?.name}…</p>
      <ol className="space-y-3">
        {CONNECT_STEPS.map((label, i) => {
          const done = i < state.step;
          const now = i === state.step;
          return (
            <li key={label} className={cn("flex items-start gap-3 text-sm transition-opacity duration-300", !done && !now && "opacity-40")}>
              <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full", done ? "bg-emerald-500/20 text-[#6fd39a]" : "text-[#ffb38a]")}>
                {done ? <Check size={13} /> : now ? <Loader2 size={16} className="animate-spin" /> : <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" />}
              </span>
              <span>
                <span className="text-ink">{label}</span>
                {state.notes[i] && <span className="block animate-fade-in text-xs text-ink-faint">{state.notes[i]}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-5 h-1 overflow-hidden rounded-full bg-panel-sunken">
        <div className="h-full rounded-full bg-[#ffb38a] transition-[width] duration-500" style={{ width: `${((state.step + 1) / CONNECT_STEPS.length) * 100}%` }} />
      </div>
    </div>
  );
}

const KIND_LABEL: Record<GameKind, string> = { swift: "a Swift game", unity: "a Unity game", godot: "a Godot game", unreal: "an Unreal game", web: "a web project", unknown: "a folder Atelier doesn't recognize" };

/** The folder is a game Atelier has never met: hand the setup to an AI and wait for it. */
function Setup({ state }: { state: Connecting }) {
  const { recheckSetup, prepareSetup, cancelConnect, runSetup } = useGame.getState();
  const run = useGame((s) => s.setupRun);
  const report = useGame((s) => s.setupReport);
  const [canRun, setCanRun] = useState(false);
  useEffect(() => { void desktop()?.setup.available().then(setCanRun); }, []);
  const [copied, setCopied] = useState<"claude" | "other" | null>(null);
  const [error, setError] = useState("");
  const swift = state.kind === "swift";
  useEffect(() => {
    let busy = false;
    const t = setInterval(() => {
      if (busy) return;
      busy = true;
      void recheckSetup().finally(() => { busy = false; });
    }, 3000);
    return () => clearInterval(t);
  }, [recheckSetup]);
  const copy = async (who: "claude" | "other") => {
    setError("");
    try {
      await navigator.clipboard.writeText(await prepareSetup(who === "other"));
      setCopied(who);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  if (run) return <ClaudeAtWork run={run} name={state.root?.name ?? "your game"} />;
  return (
    <div className="mx-auto max-w-xl space-y-4 py-4">
      <div>
        <p className="text-lg font-semibold text-ink">{swift ? `${state.root?.name} needs a one-time setup` : `Atelier can't connect ${state.root?.name} yet`}</p>
        <p className="mt-1 text-sm text-ink-dim">
          This looks like {KIND_LABEL[state.kind ?? "unknown"]}{state.repo ? ` (${state.repo} on GitHub)` : ""}.{" "}
          {swift ? "An AI can teach it to use Atelier's art. You only do this once per game." : "Only Swift games can connect so far. If this is the wrong folder, choose your game's main folder."}
        </p>
      </div>
      {report && !report.ok && <Notice text={report.message} />}
      {swift && canRun && (
        <>
          <button type="button" onClick={() => void runSetup()} className={PRIMARY}><Sparkles size={16} /> {report ? "Try again with Claude Code" : "Set it up with Claude Code"}</button>
          <p className="text-xs text-ink-faint">Works on a separate branch of your game and uses your Claude plan. Atelier asks before it starts.</p>
          <p className="border-t border-panel-border pt-4 text-sm font-medium text-ink">Or use another AI</p>
        </>
      )}
      {swift && (
        <>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-dim">
            <li>Copy the instructions. This also adds one file, <code className="font-mono text-xs">ATELIER.md</code>, to your game.</li>
            <li>Open your AI in the game&apos;s folder and paste.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copy("claude")} className={canRun ? SECONDARY : PRIMARY}><Copy size={15} /> {copied === "claude" ? "Copied. Paste it into Claude Code" : "Copy for Claude Code"}</button>
            <button type="button" onClick={() => void copy("other")} className={SECONDARY}><Copy size={13} /> {copied === "other" ? "Copied. Paste it into your AI" : "Copy for another AI"}</button>
          </div>
          <p role="status" className="flex items-center gap-2 text-sm text-ink-dim"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> Watching the folder. Atelier connects by itself when your AI is done.</p>
        </>
      )}
      {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
      <button type="button" onClick={cancelConnect} className={SECONDARY}>Choose a different folder</button>
    </div>
  );
}

/** A game from GitHub that Atelier can follow and read, but not put art in. */
function Linked({ projectId, kind }: { projectId: string; kind: GameKind }) {
  const [game, setGame] = useState(() => getProject(projectId)?.game);
  useEffect(() => onProjectsChange(() => setGame(getProject(projectId)?.game)), [projectId]);
  const [notes, setNotes] = useState<number | null>(null);
  useEffect(() => { void gameNotes(projectId).then((n) => setNotes(n.length)); }, [projectId]);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-lg font-semibold text-ink">{game?.repo?.split("/")[1] ?? "Your game"}</p>
        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-[#6fd39a]">Linked</span>
        <Link href={studioPath(projectId, "library")} className={cn(PRIMARY, "ml-auto")}>Open the Library</Link>
      </div>
      <ul className="mt-3 divide-y divide-panel-border border-y border-panel-border">
        <Row ok={Boolean(game?.github)} label="GitHub"><GitHubRow projectId={projectId} repo={game?.repo} github={Boolean(game?.github)} startOpen={false} canSend={false} /></Row>
        <Row ok={Boolean(notes)} label="Notes">{notes === null ? "Reading…" : notes ? `${notes} of the game's own documents, ready for your Game Guide` : "No documents found in the game"}</Row>
        <Row ok={false} label="Sending art"><span className="text-ink-dim">By hand for now. This is {KIND_LABEL[kind] ?? KIND_LABEL.unknown}, and Atelier can only put art straight into Swift games. Open a sprite, choose Export to save a PNG, and add it to your game.</span></Row>
      </ul>
      <button type="button" onClick={() => setGameLink(projectId, null)} className={cn(SECONDARY, "mt-4")}>Choose a different game</button>
    </div>
  );
}

/** An AI's own words: line breaks kept, its Markdown marks dropped. */
function Notice({ text, good }: { text: string; good?: boolean }) {
  return (
    <div role={good ? "status" : "alert"} className={cn("flex items-start gap-2 rounded-lg border p-3 text-sm", good ? "border-emerald-500/30 bg-emerald-500/10 text-ink" : "border-amber-500/30 bg-amber-500/10 text-amber-200")}>
      {good ? <Check size={16} className="mt-0.5 shrink-0 text-[#6fd39a]" /> : <TriangleAlert size={16} className="mt-0.5 shrink-0" />}
      <p className="min-w-0 whitespace-pre-wrap break-words">{text.replace(/\*\*|`/g, "")}</p>
    </div>
  );
}

function ClaudeAtWork({ run, name }: { run: SetupRun; name: string }) {
  const [now, setNow] = useState(Date.now());
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - run.startedAt) / 1000));
  const recent = run.lines.slice(-6);
  return (
    <div className="mx-auto max-w-md py-6" role="status" aria-label="Claude Code is setting up your game">
      <div className="mb-4 flex items-baseline gap-3">
        <p className="text-lg font-semibold text-ink">Claude is setting up {name}…</p>
        <span className="ml-auto font-mono text-xs text-ink-faint">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
      </div>
      <ol className="min-h-[11rem] space-y-2.5">
        {recent.map((line, i) => {
          const latest = i === recent.length - 1;
          return (
            <li key={run.lines.length - recent.length + i} className={cn("flex animate-fade-in items-center gap-3 text-sm", latest ? "text-ink" : "text-ink-faint")}>
              <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full", latest ? "text-[#ffb38a]" : "bg-emerald-500/20 text-[#6fd39a]")}>{latest ? <Loader2 size={16} className="animate-spin" /> : <Check size={13} />}</span>
              {line}
            </li>
          );
        })}
        {!recent.length && <li className="flex items-center gap-3 text-sm text-ink-dim"><Loader2 size={16} className="animate-spin text-[#ffb38a]" /> Waiting for your OK</li>}
      </ol>
      <p className="mt-4 text-xs text-ink-faint">This can take several minutes. You can use the rest of Atelier while it works.</p>
      {recent.length > 0 && <button type="button" disabled={stopping} onClick={() => { setStopping(true); desktop()?.setup.stop(); }} className={cn(SECONDARY, "mt-3")}>{stopping ? "Stopping…" : "Stop"}</button>}
    </div>
  );
}

function Row({ ok, label, children }: { ok: boolean; label: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-2.5 text-sm">
      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full", ok ? "bg-emerald-500/20 text-[#6fd39a]" : "bg-zinc-600/30")}>{ok ? <Check size={13} /> : <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />}</span>
      <span className="w-28 shrink-0 text-ink-faint">{label}</span>
      <div className="min-w-0 flex-1 text-ink">{children}</div>
    </li>
  );
}

/** Are we connected correctly? One line for each thing that matters. */
function Connected({ projectId }: { projectId: string }) {
  const project = useGame((s) => (s.project?.id === projectId ? s.project : null));
  const handshake = useGame((s) => s.handshake);
  const folder = useGame((s) => s.folder);
  const writable = useGame((s) => s.folderWritable);
  const watching = useGame((s) => isWatching(s.heartbeatAt));
  const error = useGame((s) => s.connectionError);
  const report = useGame((s) => (s.setupReport?.projectId === projectId && s.setupReport.ok ? s.setupReport : null));
  const { connectGame, checkHandshake, disconnect } = useGame.getState();
  const [ai, setAi] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [checking, setChecking] = useState(false);
  // "Connect GitHub" in the project menu opens the sign-in here.
  const [github] = useState(() => new URLSearchParams(window.location.search).get("connect") === "github");
  useEffect(() => {
    const s = loadAi();
    setAi(Boolean((s.useAnthropic && s.anthropicKey) || (s.useOpenai && s.openaiKey)));
  }, []);
  if (!project || !handshake) return <p className="flex items-center gap-2 text-sm text-ink-dim"><Loader2 size={15} className="animate-spin" /> Opening your game…</p>;
  const colors = handshake.palette.colors;
  const last = project.game.lastExport;
  const check = () => { setChecking(true); void Promise.all([checkHandshake(), new Promise((r) => setTimeout(r, 400))]).finally(() => setChecking(false)); };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-lg font-semibold text-ink">{handshake.game.name}</p>
        <ConnectionPill />
        <Link href={studioPath(projectId, "library")} className={cn(PRIMARY, "ml-auto")}>Open the Library</Link>
      </div>
      {report && (
        <div className="mt-3 space-y-2">
          <Notice good text={`${report.message}\n\nThe changes are on a branch called "${report.branch}"${report.from ? `. Your "${report.from}" branch is as it was. Merge them when you're happy with it` : ""}.`} />
          <button type="button" onClick={() => useGame.setState({ setupReport: null })} className="text-xs text-ink-dim underline hover:text-ink">Got it</button>
        </div>
      )}
      <ul className="mt-3 divide-y divide-panel-border border-y border-panel-border">
        <Row ok={Boolean(folder && writable)} label="Folder">
          {folder ? (
            <>
              <span className="font-mono text-xs">{project.game.folderLabel}</span>
              {!writable && <button type="button" onClick={check} className="ml-2 text-accent underline">Allow saving</button>}
            </>
          ) : (
            <span className="text-ink-dim">Not linked, so exports download as a zip. {canLinkFolders() && <button type="button" onClick={() => void connectGame(projectId)} className="text-accent underline">Choose game folder</button>}</span>
          )}
        </Row>
        <Row ok={Boolean(project.game.github)} label="GitHub"><GitHubRow projectId={projectId} repo={project.game.repo} github={Boolean(project.game.github)} startOpen={github} /></Row>
        <Row ok label="Sprites">{handshake.sprites.length} sprites from {handshake.game.name}</Row>
        <Row ok={colors.length > 0} label="Colors">
          <div className="flex flex-wrap gap-1" aria-label="Palette swatches">
            {colors.map((c, i) => <span key={`${c}-${i}`} title={c} className="h-4 w-4 rounded-sm border border-black/30" style={{ background: c }} />)}
          </div>
        </Row>
        <Row ok={ai} label="AI drawing">{ai ? "On, with your key" : <span className="text-ink-dim">Off. <Link href="/settings" className="text-accent underline">Add your key</Link></span>}</Row>
        <Row ok={watching} label="Live preview">
          {watching ? "The Simulator is showing your changes" : (
            <div className="space-y-2">
              <p className="text-ink-dim">Off. See your art in the running game as you draw. <Link href="/help/live-preview" target="_blank" className="text-accent underline">How it works</Link></p>
              <LivePreviewSetup projectId={projectId} />
            </div>
          )}
        </Row>
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
      <p className="mt-3 text-xs text-ink-faint">Last sent to the game: {last ? `${new Date(last.at).toLocaleString()}, ${last.files.length} files` : "never"}. Want Claude Code to draw here too? <Link href="/settings?section=connections" className="text-accent underline">Connect it in Settings</Link>.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {folder && <button type="button" disabled={checking} onClick={check} title={`Read ${HANDSHAKE_FILE} again, after the game's own art changed`} className={SECONDARY}><RefreshCw size={13} className={cn(checking && "animate-spin")} /> {checking ? "Checking…" : "Check for new art"}</button>}
        {folder && <button type="button" onClick={() => void connectGame(projectId)} className={SECONDARY}><FolderOpen size={13} /> Change folder</button>}
        {confirm ? (
          <span role="alertdialog" aria-label="Disconnect game" className="flex items-center gap-2 text-xs text-ink-dim">
            Your sprites stay in Atelier. Disconnect?
            <button type="button" onClick={() => void disconnect()} className="rounded-md bg-red-500/80 px-2.5 py-1 font-medium text-white">Disconnect</button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-md border border-panel-border px-2.5 py-1">Cancel</button>
          </span>
        ) : <button type="button" onClick={() => setConfirm(true)} className="px-2 text-xs text-ink-faint hover:text-red-300">Disconnect game</button>}
      </div>
    </div>
  );
}
