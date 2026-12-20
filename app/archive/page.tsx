"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getActiveProjectId, loadProjects } from "@/state/projects";
import { studioPath } from "@/state/studio";

/**
 * The Archive moved into the Library (NOK-195): archived sprites are the
 * Library's Archived view, and each sprite's AI takes live in its Generator.
 */
export default function ArchiveRedirect() {
  const router = useRouter();
  useEffect(() => {
    const projects = loadProjects();
    const id = getActiveProjectId() || projects[0]?.id;
    router.replace(id && projects.some((p) => p.id === id) ? `${studioPath(id, "library")}?view=archived` : "/studio");
  }, [router]);
  return <div className="flex h-[100dvh] items-center justify-center bg-panel-sunken text-sm text-ink-dim">Opening the Library…</div>;
}
