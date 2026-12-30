"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, ExternalLink, Github, Loader2, Lock, Search, TriangleAlert } from "lucide-react";
import { cn } from "@/components/ui/cn";
import type { GitHubRepo } from "@/core/desktop";
import { hasGitHub, useGitHub } from "@/state/github";
import { bridge } from "@/state/local-bridge";

export const PRIMARY = "flex items-center gap-2 rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-medium text-black disabled:opacity-50";
export const SECONDARY = "flex items-center gap-1.5 rounded-lg border border-panel-border bg-panel-sunken px-3 py-1.5 text-xs text-ink hover:bg-panel-raised disabled:opacity-50";

const DEVICE_PAGE = "https://github.com/login/device";

/** Sign in, with a code the user types on GitHub's own page. Shows its children once signed in. */
export function GitHubSignIn({ children }: { children: React.ReactNode }) {
  const { status, busy, code, message } = useGitHub();
  const { readStatus, signIn } = useGitHub.getState();
  const [copied, setCopied] = useState(false);
  const [here, setHere] = useState(true);
  useEffect(() => {
    setHere(hasGitHub());
    void readStatus();
  }, [readStatus]);
  if (!here) return (
    <div className="space-y-2 text-sm text-ink-dim">
      <p>You&apos;re on the Atelier website, which can&apos;t run Git on your computer. Connect GitHub in the Atelier installed on your computer, or choose the game&apos;s folder here.</p>
      <a href="http://localhost:3000/studio?connect=1" target="_blank" rel="noreferrer" className={cn(PRIMARY, "w-fit")}><ExternalLink size={15} /> Open Atelier on this computer</a>
      <p className="text-xs text-ink-faint">If that page doesn&apos;t load, start Atelier on this computer first. It has its own projects.</p>
    </div>
  );
  if (!status) return <p role="status" className="flex items-center gap-2 text-sm text-ink-dim"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> Looking for your GitHub sign-in…</p>;
  if (status.problem) return (
    <div className="space-y-2 text-sm">
      <p role="alert" className="flex items-start gap-2 text-amber-300"><TriangleAlert size={15} className="mt-0.5 shrink-0" />{status.problem}</p>
      <button type="button" onClick={() => void readStatus()} className={SECONDARY}>Try again</button>
    </div>
  );
  if (!status.installed) return (
    <div className="space-y-2 text-sm text-ink-dim">
      <p>Atelier uses GitHub&apos;s own free tool, called <span className="font-mono text-ink">gh</span>, and it isn&apos;t on this computer yet.</p>
      <a href="https://cli.github.com" target="_blank" rel="noreferrer" className={cn(PRIMARY, "w-fit")}><ExternalLink size={15} /> Get it from GitHub</a>
      <button type="button" onClick={() => void readStatus()} className={SECONDARY}>I&apos;ve installed it</button>
    </div>
  );
  if (status.signedIn) return <>{children}</>;
  if (busy === "signing-in") return (
    <div role="status" aria-label="Signing in to GitHub" className="space-y-3 text-sm">
      {code ? (
        <>
          <p className="text-ink-dim">Open GitHub and type this code. Atelier carries on by itself when you&apos;re done.</p>
          <p className="font-mono text-2xl font-bold tracking-widest text-ink">{code}</p>
          <div className="flex flex-wrap gap-2">
            <a href={DEVICE_PAGE} target="_blank" rel="noreferrer" className={PRIMARY}><ExternalLink size={15} /> Open GitHub</a>
            <button type="button" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))} className={SECONDARY}><Copy size={13} /> {copied ? "Copied" : "Copy the code"}</button>
            <button type="button" onClick={() => bridge()?.github.stop()} className={SECONDARY}>Cancel</button>
          </div>
        </>
      ) : <p className="flex items-center gap-2 text-ink-dim"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> Asking GitHub for a code…</p>}
    </div>
  );
  return (
    <div className="space-y-2 text-sm">
      {message && !message.ok && <p role="alert" className="text-amber-300">{message.text}</p>}
      <button type="button" disabled={Boolean(busy)} onClick={() => void signIn()} className={PRIMARY}><Github size={16} /> Sign in to GitHub</button>
      <p className="text-xs text-ink-faint">You sign in on GitHub&apos;s own page. Atelier never sees your password.</p>
    </div>
  );
}

/** Choose a game on GitHub and put it on this computer. */
export function GitHubDownload({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const { status, busy, line, message } = useGitHub();
  const [repos, setRepos] = useState<GitHubRepo[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  // The desktop app asks for the place in its own window. A browser can't, so it's typed here.
  const [place, setPlace] = useState<string | null>(null);
  const signedIn = Boolean(status?.signedIn);
  useEffect(() => {
    if (!signedIn) return;
    void bridge()?.github.repos().then((got) => { setRepos(got.repos); setError(got.error ?? ""); });
    void bridge()?.github.suggestFolder?.().then(setPlace);
  }, [signedIn]);
  const found = (repos ?? []).filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));
  const working = busy === "downloading";
  const step = !signedIn ? 0 : picked ? 2 : 1;
  return (
    <div className="mx-auto max-w-xl space-y-4 py-2">
      <ol aria-label="GitHub steps" className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
        {["Connect GitHub", "Put it on this computer", "Add Atelier's files"].map((label, i) => {
          const done = i < (step === 2 ? 1 : step);
          const now = i === (step === 0 ? 0 : 1);
          return <li key={label} aria-current={now ? "step" : undefined} className={cn("flex items-center gap-1.5", now ? "text-[#ffb38a]" : "text-ink-faint")}>{done ? <Check size={13} className="text-[#6fd39a]" /> : <span>{i + 1}.</span>} {label}</li>;
        })}
      </ol>
      <GitHubSignIn>
        <p className="text-sm text-ink-dim">Signed in{status?.login ? ` as ${status.login}` : ""}. Which one is your game?</p>
        <label className="flex items-center gap-2 rounded-lg border border-panel-border bg-panel-sunken px-3 py-2">
          <Search size={14} className="text-ink-faint" /><input aria-label="Search your GitHub projects" disabled={working} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="w-full bg-transparent text-sm outline-none" />
        </label>
        {!repos && !error && <p role="status" className="flex items-center gap-2 text-sm text-ink-dim"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> Getting your list…</p>}
        {repos && (
          <ul aria-label="Your GitHub projects" className="max-h-64 divide-y divide-panel-border overflow-y-auto rounded-lg border border-panel-border">
            {found.map((r) => (
              <li key={r.name}>
                <button type="button" disabled={working} aria-pressed={picked === r.name} onClick={() => setPicked(r.name)} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-sm", picked === r.name ? "bg-[#3a2a20] text-[#ffb38a]" : "hover:bg-panel-raised")}>
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                  {r.private && <Lock size={12} aria-label="Private" className="text-ink-faint" />}
                  <span className="text-xs text-ink-faint">{r.language}</span>
                </button>
              </li>
            ))}
            {!found.length && <li className="p-3 text-sm text-ink-dim">Nothing matches.</li>}
          </ul>
        )}
        {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
        {message && message.projectId === projectId && <p role="alert" className="flex items-start gap-2 text-sm text-amber-300"><TriangleAlert size={15} className="mt-0.5 shrink-0" />{message.text}</p>}
        {place !== null && (
          <label className="block text-xs text-ink-faint">Folder to put it in
            <input aria-label="Folder to put it in" disabled={working} value={place} onChange={(e) => setPlace(e.target.value)} spellCheck={false} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 font-mono text-sm text-ink" />
          </label>
        )}
        {working ? (
          <div className="flex items-center gap-3 text-sm text-ink-dim"><span role="status" className="flex items-center gap-2"><Loader2 size={15} className="animate-spin text-[#ffb38a]" /> {line || (place === null ? "Choose where to put it" : "Opening your game")}…</span><button type="button" onClick={() => bridge()?.github.stop()} className={SECONDARY}>Stop</button></div>
        ) : (
          <button type="button" disabled={!picked || Boolean(busy) || place === ""} onClick={() => void useGitHub.getState().download(projectId, picked, place ?? undefined)} className={PRIMARY}><Download size={16} /> {place === null ? "Choose where to put it" : "Put it here"}</button>
        )}
        <p className="text-xs text-ink-faint">It gets its own folder{place === null ? "" : " in there, or Atelier uses the copy you already have"}, and Atelier finds its sprites. Later, Overview tells you when GitHub has something newer.</p>
      </GitHubSignIn>
      <button type="button" disabled={working} onClick={onBack} className="text-xs text-ink-dim underline hover:text-ink">Use a folder instead</button>
    </div>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** GitHub, for a game whose folder is already here: connect, see what's new, get it, send art. */
export function GitHubRow({ projectId, repo, github, startOpen, canSend = true }: { projectId: string; repo?: string; github: boolean; startOpen: boolean; canSend?: boolean }) {
  const { status, busy, message } = useGitHub();
  const state = useGitHub((s) => s.games[projectId]);
  const { check, connect, getLatest, send } = useGitHub.getState();
  const [open, setOpen] = useState(startOpen);
  const [here, setHere] = useState(true);
  useEffect(() => setHere(hasGitHub()), []);
  // A browser's helper only knows the folders it got from GitHub itself, so it finds this game there first.
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const app = bridge();
    if (app?.github.suggestFolder && (open || github)) void app.games.known(projectId).then((name) => setLost(!name)).catch(() => undefined);
  }, [projectId, open, github, busy]);
  // See what's new each time the game is opened.
  useEffect(() => { if (github && hasGitHub()) void check(projectId); }, [github, projectId, check]);
  const mine = message?.projectId === projectId ? message : null;
  const note = mine && <p role={mine.ok ? "status" : "alert"} className={cn("text-xs", mine.ok ? "text-[#6fd39a]" : "text-amber-300")}>{mine.text} {mine.url && <a href={mine.url} target="_blank" rel="noreferrer" className="underline">Look it over on GitHub</a>}</p>;
  if (!github) return (
    <div className="space-y-2">
      <p className="text-ink-dim">Not connected.{repo ? ` This folder comes from ${repo}.` : ""} {!open && <button type="button" onClick={() => setOpen(true)} className="text-accent underline">Connect GitHub</button>}</p>
      {open && lost && <GitHubDownload projectId={projectId} onBack={() => setOpen(false)} />}
      {open && !lost && (
        <GitHubSignIn>
          <button type="button" disabled={Boolean(busy)} onClick={() => void connect(projectId)} className={SECONDARY}><Github size={13} /> {busy === "checking" ? "Connecting…" : `Connect${repo ? ` to ${repo}` : " this game"}${status?.login ? ` as ${status.login}` : ""}`}</button>
        </GitHubSignIn>
      )}
      {note}
    </div>
  );
  return (
    <div className="space-y-2">
      <p>
        <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer" className="underline decoration-panel-border underline-offset-2 hover:decoration-inherit">{repo}</a>{" "}
        <span className="text-ink-dim">
          {!here ? "Atelier on your own computer checks it for changes." : busy === "checking" ? "Checking…" : !state ? "" : !state.ok ? state.message : state.behind ? <span className="font-semibold text-[#ffb38a]">{plural(state.behind, "new change")} on GitHub.</span> : state.message ?? "Up to date."}
          {state?.ok && state.unsaved > 0 && ` ${plural(state.unsaved, "file")} here ${state.unsaved === 1 ? "isn't" : "aren't"} committed.`}
        </span>
      </p>
      {here && lost && (open ? <GitHubDownload projectId={projectId} onBack={() => setOpen(false)} />
        : <button type="button" onClick={() => setOpen(true)} className={SECONDARY}><Github size={13} /> Connect GitHub</button>)}
      {here && !lost && (
        <div className="flex flex-wrap gap-2">
          {state?.ok && state.behind > 0 && <button type="button" disabled={Boolean(busy)} onClick={() => void getLatest(projectId)} className={cn(SECONDARY, "border-[#ffb38a]")}>{busy === "getting" ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} {busy === "getting" ? "Getting it…" : "Get latest"}</button>}
          <button type="button" disabled={Boolean(busy)} onClick={() => void check(projectId)} className={SECONDARY}>Check now</button>
          {canSend && <button type="button" disabled={Boolean(busy)} title="Puts your art on its own branch, for you to look over and merge" onClick={() => void send(projectId)} className={SECONDARY}>{busy === "sending" ? <Loader2 size={13} className="animate-spin" /> : <Github size={13} />} {busy === "sending" ? "Sending…" : "Send art to GitHub"}</button>}
        </div>
      )}
      {here && !lost && state && !state.ok && <GitHubSignIn>{null}</GitHubSignIn>}
      {note}
    </div>
  );
}
