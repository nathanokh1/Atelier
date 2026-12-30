"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, FileText, Grid3x3, KeyRound, Pencil, Sparkles } from "lucide-react";
import { ConnectGame } from "@/components/game/ConnectGame";
import { LivePreviewSetup } from "@/components/game/LivePreviewSetup";
import { loadAi } from "@/components/home/ai-settings";
import { SetupAi } from "@/components/home/SetupAi";
import { SpriteSetup } from "@/components/home/SpriteSetup";
import { cn } from "@/components/ui/cn";
import { guideIsEmpty } from "@/core/game";
import { useGame } from "@/state/game-store";
import { loadGuide, onGuidesChange } from "@/state/guides";
import { useLivePreview } from "@/state/live-preview";
import { loadProjects, setProjectSetup, type SpriteProject } from "@/state/projects";
import { createStudioSprite, studioPath } from "@/state/studio";
import { GameGuide } from "./GameGuide";

const STEPS = ["Your game", "AI drawing", "Game Guide", "Live preview", "First sprites"] as const;
const PRIMARY = "rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40";
const CARD = "flex flex-1 basis-52 flex-col items-start gap-2 rounded-xl border border-panel-border bg-panel-sunken p-4 text-left hover:border-[#ffb38a]";

/** A new project's first screen: a few short steps, any of which can be skipped. */
export function ProjectSetup({ project }: { project: SpriteProject }) {
  const router = useRouter();
  const step = project.setup ?? 0;
  const connected = Boolean(project.game?.connected);
  const linked = connected || Boolean(project.game?.madeWith);
  const busy = useGame((s) => (s.connecting?.projectId === project.id && s.connecting.phase === "running") || Boolean(s.setupRun));
  const [ai, setAi] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const readAi = () => {
    const s = loadAi();
    setAi(Boolean((s.useAnthropic && s.anthropicKey) || (s.useOpenai && s.openaiKey)));
  };
  useEffect(readAi, []);

  const go = (to: number) => setProjectSetup(project.id, to);
  const finish = (page?: "library" | "plan") => {
    setProjectSetup(project.id, null);
    if (page) router.push(studioPath(project.id, page));
  };
  const live = useLivePreview((s) => Boolean(s.result?.ok && s.result.projectId === project.id));
  const [guided, setGuided] = useState(false);
  useEffect(() => {
    const read = () => setGuided(!guideIsEmpty(loadGuide(project.id)));
    read();
    return onGuidesChange(read);
  }, [project.id]);
  const done = [linked, ai, guided, live, project.slots.length > 0];
  const next = done[step] ? "Next" : "Skip this step";

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h1 className="text-2xl font-bold">Set up {project.name}</h1>
          <p className="mt-1 text-sm text-ink-dim">Five short steps. You can do any of them later instead.</p>
        </div>
        <button type="button" disabled={busy} onClick={() => finish()} className="ml-auto rounded-lg border border-panel-border px-3 py-1.5 text-sm text-ink-dim hover:text-ink disabled:opacity-40">Skip setup</button>
      </div>

      <ol aria-label="Setup steps" className="flex flex-wrap gap-2">
        {STEPS.map((label, i) => (
          <li key={label} className="flex-1 basis-40">
            <button type="button" disabled={busy} aria-current={i === step ? "step" : undefined} onClick={() => go(i)} className={cn("flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm", i === step ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border text-ink-dim hover:text-ink")}>
              <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", done[i] ? "bg-emerald-500/20 text-[#6fd39a]" : "bg-panel-raised")}>{done[i] ? <Check size={13} aria-label="Done" /> : i + 1}</span>
              {label}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && <ConnectGame projectId={project.id} onNew={() => go(1)} />}

      {step === 1 && (
        <Panel title="Turn on AI drawing" body="Atelier can draw first drafts for you to edit. This uses your own AI account, and drawing by hand always works without it.">
          {ai ? (
            <p className="flex items-center gap-2 text-sm text-ink"><Check size={16} className="text-[#6fd39a]" /> AI drawing is on, with your key.</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => setKeyOpen(true)} className={CARD}>
                <KeyRound size={18} className="text-[#ffb38a]" /><span className="font-semibold">Add an AI key</span>
                <span className="text-xs text-ink-dim">Paste a Claude or OpenAI key. You pay them for what you draw.</span>
              </button>
              <button type="button" onClick={() => router.push("/settings?section=connections")} className={CARD}>
                <Sparkles size={18} className="text-[#ffb38a]" /><span className="font-semibold">Use Claude Code</span>
                <span className="text-xs text-ink-dim">Let Claude Code on this computer draw sprites. Opens Settings.</span>
              </button>
            </div>
          )}
        </Panel>
      )}

      {step === 2 && <GameGuide project={project} />}

      {step === 3 && (
        <Panel title="Live preview" body="See your art in the running game as you draw. Atelier builds the game and opens it in the iPhone Simulator on this Mac.">
          {connected ? <LivePreviewSetup projectId={project.id} /> : <p className="text-sm text-ink-dim">This needs a connected game. You can set it up later on Overview.</p>}
          <p className="mt-3 text-xs text-ink-faint">Atelier says what it will run and asks first. <Link href="/help/live-preview" target="_blank" className="text-accent underline">Do it yourself instead</Link></p>
        </Panel>
      )}

      {step === 4 && (project.slots.length > 0 ? (
        <Panel title={`${project.slots.length} ${project.slots.length === 1 ? "sprite is" : "sprites are"} in your Library`} body="Open one to redraw it. When you like it, mark it Ready and export it.">
          <button type="button" onClick={() => finish("library")} className={cn(PRIMARY, "flex items-center gap-2")}><Grid3x3 size={15} /> See my sprites</button>
        </Panel>
      ) : (
        <Panel title="Add your first sprites" body="Start with a list of what your game needs, or go straight to drawing.">
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => finish("plan")} className={CARD}>
              <FileText size={18} className="text-[#ffb38a]" /><span className="font-semibold">Make a list</span>
              <span className="text-xs text-ink-dim">Describe it, use your notes, or pick a ready-made set.</span>
            </button>
            <button type="button" onClick={() => setNewOpen(true)} className={CARD}>
              <Pencil size={18} className="text-[#ffb38a]" /><span className="font-semibold">Make one sprite</span>
              <span className="text-xs text-ink-dim">Name it, choose a size and start drawing.</span>
            </button>
          </div>
        </Panel>
      ))}

      <div className="flex items-center gap-2">
        {step > 0 && <button type="button" onClick={() => go(step - 1)} className="flex items-center gap-1.5 px-2 py-2 text-sm text-ink-dim hover:text-ink"><ArrowLeft size={14} /> Back</button>}
        {step < STEPS.length - 1
          ? <button type="button" disabled={busy} onClick={() => go(step + 1)} className={cn("ml-auto", done[step] ? PRIMARY : "rounded-lg border border-panel-border px-4 py-2 text-sm hover:bg-panel-raised disabled:opacity-40")}>{next}</button>
          : <button type="button" onClick={() => finish()} className="ml-auto rounded-lg border border-panel-border px-4 py-2 text-sm hover:bg-panel-raised">Finish</button>}
      </div>

      {keyOpen && <SetupAi onClose={() => setKeyOpen(false)} onSaved={() => { setKeyOpen(false); readAi(); }} />}
      {newOpen && (
        <SpriteSetup
          projects={loadProjects()}
          initialProjectId={project.id}
          onClose={() => setNewOpen(false)}
          onCreate={(draft) => {
            const made = createStudioSprite({ ...draft, projectId: draft.projectId || project.id });
            setProjectSetup(project.id, null);
            router.push(studioPath(made.projectId, "sprite", made.slot.name));
          }}
          onSaved={() => setNewOpen(false)}
        />
      )}
    </div>
  );
}

function Panel({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border border-panel-border bg-panel p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mb-5 mt-1 text-sm text-ink-dim">{body}</p>
      {children}
    </section>
  );
}
