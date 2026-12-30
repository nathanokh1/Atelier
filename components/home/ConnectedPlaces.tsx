"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GitHubSignIn } from "@/components/game/GitHubPanel";
import type { AiSettings } from "@/components/home/ai-settings";
import { loadFolder } from "@/state/app-folder";
import { useGitHub } from "@/state/github";
import { bridge } from "@/state/local-bridge";
import { useLivePreview } from "@/state/live-preview";
import { ensureProjectsMigrated, loadProjects, onProjectsChange, type SpriteProject } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

const CARD = "rounded-2xl border border-panel-border bg-panel p-4";

function State({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <span className={`text-xs ${on ? "text-[#6fd39a]" : "text-ink-faint"}`}>{children}</span>;
}

/** The game folder each project is linked to, by project id. Null when there's none. */
function useFolders(projects: SpriteProject[]): Record<string, string | null> {
  const [folders, setFolders] = useState<Record<string, string | null>>({});
  const ids = projects.map((p) => p.id).join("\n");
  useEffect(() => {
    let live = true;
    void Promise.all((ids ? ids.split("\n") : []).map(async (id) => {
      const picked = await loadFolder(id).catch(() => null);
      return [id, picked?.name ?? (await bridge()?.games.known(id).catch(() => null)) ?? null] as const;
    })).then((all) => { if (live) setFolders(Object.fromEntries(all)); });
    return () => { live = false; };
  }, [ids]);
  return folders;
}

/** Everything Atelier is connected to: GitHub, each project's game, AI and live preview. */
export function ConnectedPlaces({ ai, onAi }: { ai: AiSettings; onAi: () => void }) {
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  useEffect(() => {
    const read = () => setProjects(loadProjects().filter((p) => p.id !== SANDBOX_ID));
    void ensureProjectsMigrated().then(read);
    return onProjectsChange(read);
  }, []);
  const folders = useFolders(projects);
  const status = useGitHub((s) => s.status);
  const can = useLivePreview((s) => s.can);
  useEffect(() => { void useLivePreview.getState().look(); }, []);
  const providers = [
    { name: "Anthropic (Claude)", key: ai.anthropicKey, use: ai.useAnthropic },
    { name: "OpenAI", key: ai.openaiKey, use: ai.useOpenai },
  ];
  return (
    <div className="mx-auto mb-4 grid max-w-5xl gap-4 lg:grid-cols-2">
      <section aria-labelledby="connected-github" className={CARD}>
        <div className="mb-2 flex items-center gap-2">
          <h2 id="connected-github" className="text-lg font-bold">GitHub</h2>
          {status && <State on={status.signedIn}>{status.signedIn ? "Connected" : "Not connected"}</State>}
        </div>
        <GitHubSignIn>
          <p className="text-sm">Signed in{status?.login ? <> as <strong>{status.login}</strong></> : ""}.</p>
          <p className="mt-1 text-sm text-ink-dim">Atelier uses this sign-in for every project. To bring in a game, choose <Link href="/studio?connect=1" className="text-accent underline">New project from GitHub</Link>.</p>
        </GitHubSignIn>
      </section>
      <section aria-labelledby="connected-ai" className={CARD}>
        <h2 id="connected-ai" className="text-lg font-bold">AI providers</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {providers.map((p) => (
            <li key={p.name} className="flex items-center gap-2">{p.name} <State on={Boolean(p.key && p.use)}>{!p.key ? "Not set up" : p.use ? "Connected" : "Key saved, turned off"}</State></li>
          ))}
        </ul>
        <button type="button" onClick={onAi} className="mt-2 text-sm text-accent underline">Manage AI keys</button>
        <h2 className="mt-4 font-semibold">Live preview</h2>
        <p className="mt-1 text-sm text-ink-dim">{!can ? "Checking…" : can.ok ? "Ready. Start it from a project's Overview." : can.reason} <Link href="/help/live-preview" target="_blank" className="text-accent underline">How it works</Link></p>
      </section>
      <section aria-labelledby="connected-games" className={`${CARD} lg:col-span-2`}>
        <h2 id="connected-games" className="text-lg font-bold">Game folders</h2>
        <p className="mt-1 text-sm text-ink-dim">The folder and GitHub project each of your projects is linked to.</p>
        {!projects.length && <p className="mt-3 text-sm text-ink-dim">No projects yet.</p>}
        {projects.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-ink-faint"><tr><th className="py-1 pr-4 font-normal">Project</th><th className="py-1 pr-4 font-normal">Folder</th><th className="py-1 pr-4 font-normal">GitHub</th><th className="py-1"><span className="sr-only">Change</span></th></tr></thead>
              <tbody className="divide-y divide-panel-border border-t border-panel-border">
                {projects.map((p) => {
                  const folder = folders[p.id];
                  const repo = p.game?.github ? p.game.repo : undefined;
                  return (
                    <tr key={p.id}>
                      <th scope="row" className="py-2 pr-4 font-medium">{p.name}</th>
                      <td className="py-2 pr-4">{folder === undefined ? <span className="text-ink-faint">Checking…</span> : folder ? <span className="font-mono text-xs">{folder}</span> : <span className="text-ink-faint">Not linked</span>}</td>
                      <td className="py-2 pr-4">{repo ? <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer" className="text-accent underline">{repo}</a> : <span className="text-ink-faint">Not connected</span>}</td>
                      <td className="py-2 text-right"><Link href={studioPath(p.id)} aria-label={`${folder || repo ? "Change" : "Connect"} ${p.name}`} className="text-accent underline">{folder || repo ? "Change" : "Connect"}</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
