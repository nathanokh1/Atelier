"use client";

import { useEffect } from "react";
import { agentUrl } from "@/core/desktop";
import { capStatus, loadAi } from "./ai-settings";
import { guideMarkdown, guideIsEmpty } from "@/core/game/guide";
import { loadGuide } from "@/state/guides";
import { loadProjects, removedProjectIds, saveProjects, type SpriteProject } from "@/state/projects";


export function AgentBridge() {
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const healthRes = await fetch(`${agentUrl()}/health`);
        if (!healthRes.ok) return;
        const health = (await healthRes.json()) as { permissions?: { atelierDraw?: boolean } };
        const ai = loadAi();
        const sendKey = Boolean(health.permissions?.atelierDraw);
        const sent = JSON.stringify(loadProjects());
        const res = await fetch(`${agentUrl()}/sync`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            origin: window.location.origin,
            projects: JSON.parse(sent) as SpriteProject[],
            removed: removedProjectIds(),
            guides: Object.fromEntries((JSON.parse(sent) as SpriteProject[]).map((p) => [p.id, loadGuide(p.id)] as const).filter(([, g]) => !guideIsEmpty(g)).map(([id, g]) => [id, guideMarkdown(g, "The")])),
            keys: sendKey
              ? {
                  anthropicKey: ai.anthropicKey,
                  openaiKey: ai.openaiKey,
                  useAnthropic: ai.useAnthropic,
                  useOpenai: ai.useOpenai,
                  capBlocked: capStatus(ai).blocked,
                  model: ai.model,
                }
              : { anthropicKey: "", openaiKey: "", useAnthropic: false, useOpenai: false, capBlocked: false, model: ai.model },
          }),
        });
        if (!res.ok || stop) return;
        const data = (await res.json()) as { projects?: SpriteProject[] };
        if (!data.projects) return;
        // Something changed here while the answer was on its way: it is out of date. The next one won't be.
        if (JSON.stringify(loadProjects()) !== sent) return;
        const removed = new Set(removedProjectIds());
        const next = data.projects.filter((p) => !removed.has(p.id));
        if (JSON.stringify(next) !== sent) saveProjects(next);
      } catch {
        /* The agent server is off until Settings starts it. */
      }
    };
    void tick();
    const id = window.setInterval(tick, 4000);
    window.addEventListener("focus", tick);
    return () => {
      stop = true;
      window.clearInterval(id);
      window.removeEventListener("focus", tick);
    };
  }, []);
  return null;
}
