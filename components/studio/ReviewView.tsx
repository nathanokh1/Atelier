"use client";

import { useEffect, useState } from "react";
import { agentUrl } from "@/core/desktop";
import Link from "next/link";
import type { PendingTag, SlotSequence } from "@/core/game";
import { PixelBox } from "@/components/home/PixelBox";
import { PlayingSprite } from "./Frames";
import { resultArt } from "./RedrawForm";
import { getProject } from "@/state/projects";
import { agentFrames, keepInLibrary, loadInbox, onInboxChange, removeFromInbox, type InboxItem } from "@/state/review-inbox";
import { studioPath } from "@/state/studio";
import { BesideParent } from "./upgrades/BesideParent";


/** What the agent server holds for review (server/agent/store.ts ReviewItem). */
interface AgentItem {
  id: string;
  source: string;
  projectId: string;
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: string;
  prompt: string;
  grid?: number[][];
  frames?: number[][][];
  durations?: number[];
  tags?: PendingTag[];
  palette?: string[];
  note: string;
  createdAt: string;
}

type Card = { key: string; from: "local" | "agent"; item: InboxItem; note?: string };

const SEQUENCES: SlotSequence[] = ["still", "animation", "upgrade", "state", "slices"];

function asCard(a: AgentItem, palette: string[]): Card {
  const sequence = (SEQUENCES as string[]).includes(a.sequence) ? (a.sequence as SlotSequence) : "still";
  return {
    key: `agent-${a.id}`,
    from: "agent",
    note: a.note,
    item: { id: a.id, source: a.source, projectId: a.projectId, name: a.name, category: a.category, width: a.width, height: a.height, sequence, prompt: a.prompt, palette: a.palette ?? palette, grid: a.grid ?? [], ...agentFrames(a), createdAt: a.createdAt },
  };
}

/**
 * The project's Review page (NOK-395): one inbox for every AI-made sprite,
 * from Generate, a sprite's details, Animator, the editor's Draft and agents over MCP. Keep puts it in the
 * Library as In progress; Discard drops it. Nothing AI-made reaches the
 * Library, or an export, without passing here.
 */
export function ReviewView({ projectId }: { projectId: string }) {
  const [local, setLocal] = useState<InboxItem[]>([]);
  const [agent, setAgent] = useState<AgentItem[]>([]);
  const [agentOn, setAgentOn] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  const [error, setError] = useState("");
  const project = getProject(projectId);

  useEffect(() => {
    const read = () => setLocal(loadInbox().filter((item) => item.projectId === projectId));
    read();
    return onInboxChange(read);
  }, [projectId]);

  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetch(`${agentUrl()}/review`);
        if (!res.ok || stop) return;
        const data = (await res.json()) as { inbox?: AgentItem[] };
        setAgentOn(true);
        setAgent((data.inbox ?? []).filter((item) => item.projectId === projectId));
      } catch {
        if (!stop) setAgentOn(false);
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 4000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [projectId]);

  const cards: Card[] = [
    ...local.map((item) => ({ key: `local-${item.id}`, from: "local" as const, item })),
    ...agent.map((a) => asCard(a, project?.palette ?? [])),
  ].sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt));

  const decide = async (card: Card, keep: boolean) => {
    setError("");
    if (keep && card.item.grid.length) {
      const result = keepInLibrary(card.item);
      if (result.error) {
        setError(result.error);
        return;
      }
      setKept((list) => [result.name!, ...list.filter((n) => n !== result.name)].slice(0, 6));
    }
    if (card.from === "local") removeFromInbox(card.item.id);
    else {
      try {
        await fetch(`${agentUrl()}/review/take`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: card.item.id }) });
      } catch {
        setError("The agent server stopped. Start it again in Settings › Connections.");
      }
      setAgent((list) => list.filter((a) => a.id !== card.item.id));
    }
  };

  // The newest drawing of each sprite. Older ones stay, so nothing is lost by keeping all.
  const newest = cards.filter((c, i) => c.item.grid.length && cards.findIndex((o) => o.item.grid.length && o.item.name === c.item.name) === i);
  const keepAll = async () => {
    for (const card of newest) await decide(card, true);
  };

  return (
    <div className="mx-auto max-w-5xl p-5">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold">Review</h1>
        <span className="text-sm text-ink-faint">{cards.length} waiting</span>
        {newest.length > 1 && <button type="button" title="Keeps the newest drawing of each sprite" onClick={() => void keepAll()} className="ml-auto rounded-lg bg-[#ffb38a] px-3 py-1.5 text-sm font-semibold text-black">Keep all {newest.length}</button>}
      </div>
      <p className="mt-1 text-sm text-ink-dim">
        Everything AI makes for {project?.name ?? "this project"} waits here first: Generate, Regenerate, Animator, Draft from a prompt, and agents over MCP.
        Keep puts it in the Library as In progress. Discard drops it.
      </p>
      <p className="mt-1 text-xs text-ink-faint">
        Agents: {agentOn ? "the agent server is running." : "the agent server is off."}{" "}
        <Link href="/settings?section=connections" className="text-accent underline">Settings › Connections</Link>
      </p>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {kept.length > 0 && (
        <p className="mt-3 text-sm text-emerald-300">
          Kept in the Library:{" "}
          {kept.map((name, i) => (
            <span key={name}>
              {i > 0 && ", "}
              <Link href={studioPath(projectId, "sprite", name)} className="underline">{name}</Link>
            </span>
          ))}
          . Its pixels go onto the sprite when you open it.
        </p>
      )}
      {cards.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-panel-border p-8 text-center text-sm text-ink-dim">
          Nothing is waiting. Generate from the <Link href={studioPath(projectId, "plan")} className="text-accent underline">Plan</Link> page, or use Draft from a prompt in the Sprite editor.
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <article key={card.key} className="flex flex-wrap gap-3 rounded-xl border border-panel-border bg-panel p-3" aria-label={`Review ${card.item.name}`}>
              {card.item.frames && card.item.frames.length > 1 ? (
                <div className="shrink-0"><PlayingSprite art={resultArt(null, card.item)} label={`${card.item.name} draft`} maxW={72} maxH={72} /></div>
              ) : (
                <PixelBox width={card.item.width} height={card.item.height} grid={card.item.grid.length ? card.item.grid : undefined} palette={card.item.palette} label={`${card.item.name} draft`} max={72} />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{card.item.name}</div>
                <p className="text-xs text-ink-faint">{card.item.source} · {card.item.width}×{card.item.height}{card.item.frames && card.item.frames.length > 1 ? ` · ${card.item.frames.length}${card.item.mode === "append" ? " more" : ""} frames` : ""}{card.item.tags?.length ? ` (${card.item.tags.map((t) => t.name).join(", ")})` : ""} · {new Date(card.item.createdAt).toLocaleString()}</p>
                <p className="mt-1 line-clamp-2 text-xs text-ink-dim">{card.note || card.item.about || card.item.prompt}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="rounded bg-[#ffb38a] px-2 py-1 text-xs font-semibold text-black" aria-label={`${card.item.grid.length ? "Keep" : "Dismiss"} ${card.item.name}`} onClick={() => void decide(card, true)}>
                    {card.item.grid.length ? "Keep" : "Dismiss"}
                  </button>
                  <button type="button" className="rounded border border-panel-border px-2 py-1 text-xs" aria-label={`Discard ${card.item.name}`} onClick={() => void decide(card, false)}>Discard</button>
                </div>
              </div>
              {card.item.madeFrom && <BesideParent projectId={projectId} item={card.item} />}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
