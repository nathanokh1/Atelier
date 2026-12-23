"use client";

import { useEffect } from "react";
import { agentUrl } from "@/core/desktop";
import { capStatus, loadAi } from "./ai-settings";
import { loadProjects, saveProjects, type SpriteProject } from "@/state/projects";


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
        const res = await fetch(`${agentUrl()}/sync`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            origin: window.location.origin,
            projects: loadProjects(),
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
        const current = JSON.stringify(loadProjects());
        const next = JSON.stringify(data.projects);
        if (current !== next) saveProjects(data.projects);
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
