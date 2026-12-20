"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getActiveProjectId, loadProjects } from "@/state/projects";
import { studioPath } from "@/state/studio";

/** The Library moved into the Sprite Studio (NOK-391). Old links land on the right project. */
export default function LibraryRedirect() {
  const router = useRouter();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const projects = loadProjects();
    const wanted = params.get("project") || getActiveProjectId() || projects[0]?.id;
    if (!wanted || !projects.some((p) => p.id === wanted)) {
      router.replace("/studio");
      return;
    }
    const slot = params.get("slot");
    router.replace(studioPath(wanted, "library") + (slot ? `?slot=${encodeURIComponent(slot)}` : ""));
  }, [router]);
  return <div className="flex h-[100dvh] items-center justify-center bg-panel-sunken text-sm text-ink-dim">Opening the Sprite Studio…</div>;
}
