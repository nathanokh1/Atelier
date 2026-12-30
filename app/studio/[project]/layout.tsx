"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { ChevronRight, CircleHelp, Download, Eye, FileText, Gamepad2, Grid3x3, LayoutDashboard, Pencil, TrendingUp, Settings } from "lucide-react";
import { ensureProjectsMigrated, getProject, loadProjects, onProjectsChange, setActiveProjectId, type SpriteProject } from "@/state/projects";
import { articleForScreen } from "@/core/help/articles";
import { useGame } from "@/state/game-store";
import { stepForSprite } from "@/state/guided-draw";
import { ensureSandbox, SANDBOX_ID, studioPath } from "@/state/studio";
import { Resizer } from "@/components/ui/Resizer";
import { DEFAULT_LAYOUT, LIMITS, usePanels } from "@/state/panel-layout";
import { AskAtelier } from "@/components/assist/AskAtelier";
import { UpdateButton } from "@/components/update/UpdateButton";
import { StudioSwitch } from "@/components/studio/StudioSwitch";
import { Loading } from "@/components/ui/Loading";
import { cn } from "@/components/ui/cn";

const NAV = [
  { page: undefined, label: "Overview", icon: LayoutDashboard },
  { page: "plan", label: "Plan", icon: FileText },
  { page: "library", label: "Library", icon: Grid3x3 },
  { page: "upgrades", label: "Upgrades", icon: TrendingUp },
  { page: "sprite", label: "Sprite editor", icon: Pencil },
  { page: "review", label: "Review", icon: Eye },
  { page: "export", label: "Export", icon: Download },
] as const;

/**
 * The Sprite Studio shell (NOK-391, decision 24): its own top bar with a
 * breadcrumb, a left nav for one project's pages, and the page on the right.
 */
export default function StudioLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ project: string; slot?: string }>();
  const projectId = decodeURIComponent(params.project);
  const slotName = params.slot ? decodeURIComponent(params.slot) : null;
  const pathname = usePathname();
  const router = useRouter();
  const [project, setProject] = useState<SpriteProject | null | undefined>(undefined);
  const [projects, setProjects] = useState<SpriteProject[]>([]);

  const navWidth = usePanels((s) => s.layout.nav);
  const navHidden = usePanels((s) => s.layout.hidden.includes("nav"));
  useEffect(() => usePanels.getState().load(), []);

  useEffect(() => {
    let live = true;
    const refresh = () => {
      if (!live) return;
      setProject(getProject(projectId) ?? null);
      setProjects(loadProjects());
    };
    void ensureProjectsMigrated().then(() => {
      if (projectId === SANDBOX_ID) ensureSandbox();
      refresh();
    });
    const off = onProjectsChange(refresh);
    return () => {
      live = false;
      off();
    };
  }, [projectId]);

  // The game panels and ⌘E follow the project on screen.
  const hasGame = Boolean(project?.game);
  useEffect(() => {
    if (!project) return;
    setActiveProjectId(project.id);
    if (!hasGame) return;
    const game = useGame.getState();
    void (game.loaded ? Promise.resolve() : game.load()).then(() => {
      if (useGame.getState().project?.id !== project.id) void useGame.getState().selectProject(project.id);
    });
  }, [project?.id, hasGame]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Simulator watching": poll the game folder's heartbeat on every Studio page.
  const polling = useGame((s) => Boolean(s.folder) && s.project?.id === projectId);
  useEffect(() => {
    if (!polling) return;
    const poll = () => void useGame.getState().pollHeartbeat();
    poll();
    const t = setInterval(poll, 2000);
    return () => clearInterval(t);
  }, [polling]);

  const here = pathname.replace(/\/$/, "");
  const base = studioPath(projectId);
  const activePage = here === base ? undefined : here.slice(base.length + 1).split("/")[0];
  const slot = slotName ? project?.slots.find((s) => s.name === slotName) : undefined;
  const pageLabel = NAV.find((n) => n.page === activePage)?.label;

  const guided = activePage === "sprite" && slotName ? stepForSprite(projectId, slotName) : null;

  if (project === null) {
    return (
      <div className="flex h-[100dvh] flex-col items-center justify-center gap-3 bg-panel-sunken text-ink">
        <p className="text-sm text-ink-dim">That project doesn&apos;t exist in this browser.</p>
        <Link href="/studio" className="rounded-lg border border-panel-border px-3 py-1.5 text-sm">Pick a project</Link>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-panel-sunken text-ink">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-panel-border bg-panel px-4">
        <Link href="/home" className="font-semibold" title="Atelier home">Atelier</Link>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm">
          <Link href="/studio" className="text-ink-faint hover:text-ink">Studio</Link>
          <ChevronRight size={14} className="text-ink-faint" />
          <Link href={base} aria-current={!activePage ? "page" : undefined} className={cn("truncate hover:underline", !activePage ? "text-ink" : "text-ink-dim")}>{project?.name ?? "…"}</Link>
          {slotName ? (
            <>
              <ChevronRight size={14} className="text-ink-faint" />
              <Link href={`${studioPath(projectId, "library")}?category=${encodeURIComponent(slot?.category ?? "")}`} className="text-ink-dim hover:underline">{slot?.category ?? "Sprite"}</Link>
              <ChevronRight size={14} className="text-ink-faint" />
              <span className="font-mono text-ink" aria-current="page">{slotName}</span>
            </>
          ) : activePage && pageLabel ? (
            <>
              <ChevronRight size={14} className="text-ink-faint" />
              <span className="text-ink" aria-current="page">{pageLabel}</span>
            </>
          ) : null}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <UpdateButton /><AskAtelier />
          <StudioSwitch current="studio" />
          <Link href={`/help/${articleForScreen(activePage)}`} target="_blank" aria-label="Help with this page" title="Help with this page" className="text-ink-dim hover:text-ink"><CircleHelp size={18} /></Link>
          <Link href="/settings" aria-label="Settings" title="Settings" className="text-ink-dim hover:text-ink"><Settings size={18} /></Link>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {/* Only the Sprite editor can hide this: it has the Layout button that brings it back. */}
        {!(navHidden && activePage === "sprite") && (<>
        <aside style={{ width: navWidth, maxWidth: "25vw" }} className="flex shrink-0 flex-col gap-1 overflow-y-auto border-r border-panel-border bg-panel p-3">
          <label className="mb-2 text-[10px] uppercase tracking-wide text-ink-faint">Project
            <select
              aria-label="Switch project"
              value={projectId}
              onChange={(e) => router.push(e.target.value === "__new" ? "/studio" : studioPath(e.target.value, (activePage === "sprite" ? "library" : activePage) as "library" | undefined))}
              className="mt-1 w-full rounded-md border border-panel-border bg-panel-sunken px-2 py-1.5 text-sm normal-case tracking-normal text-ink"
            >
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="__new">New project…</option>
            </select>
          </label>
          {project?.game?.connected && (
            <p className="mb-2 flex items-center gap-1.5 text-[11px] text-ink-faint"><Gamepad2 size={12} className="text-[#ffb38a]" /> Game connected</p>
          )}
          {NAV.map(({ page, label, icon: Icon }) => {
            const on = activePage === page;
            return (
              <Link key={label} href={studioPath(projectId, page)} aria-current={on ? "page" : undefined} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-sm", on ? "bg-[#3a2a20] text-[#ffb38a]" : "text-ink-dim hover:bg-panel-raised hover:text-ink")}>
                <Icon size={15} /> {label}
              </Link>
            );
          })}
        </aside>
        <Resizer label="Resize project menu" axis="x" panel="before" limits={LIMITS.nav} share={0.25} value={navWidth} onChange={(nav) => usePanels.getState().change({ nav })} onReset={() => usePanels.getState().change({ nav: DEFAULT_LAYOUT.nav })} />
        </>)}
        <main className="relative min-w-0 flex-1 overflow-y-auto">{guided && <Link href={studioPath(projectId, "upgrades", "guided")} className="absolute bottom-10 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[#ffb38a] px-4 py-2 text-xs font-semibold text-black shadow-lg">Done with {guided.label}: back to Guided upgrades</Link>}{project ? children : <Loading label="Opening your project…" className="h-full" />}</main>
      </div>
    </div>
  );
}
