"use client";

import { useState } from "react";
import { loadAi, saveAi, type AiSettings } from "./ai-settings";

export function SetupAi({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const [provider, setProvider] = useState<"anthropic" | "openai">("anthropic");
  const [key, setKey] = useState("");
  const [capOn, setCapOn] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const testAndSave = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/ai-test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey: key, provider }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "The key was rejected.");
        return;
      }
      const current = loadAi();
      const next: AiSettings = {
        ...current,
        anthropicKey: provider === "anthropic" ? key.trim() : current.anthropicKey,
        openaiKey: provider === "openai" ? key.trim() : current.openaiKey,
        useAnthropic: provider === "anthropic" ? true : current.useAnthropic,
        useOpenai: provider === "openai" ? true : current.useOpenai,
        monthlyCap: capOn ? 10 : current.monthlyCap,
      };
      saveAi(next);
      onSaved();
    } catch {
      setError("Could not reach the provider.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-label="Set up AI first" className="w-full max-w-lg rounded-2xl border border-panel-border bg-panel p-5">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold">Set up AI first</h2>
          <button type="button" className="ml-auto text-sm text-ink-dim" onClick={onClose}>Close</button>
        </div>
        <p className="mt-2 text-sm text-ink-dim">One provider is enough. The key stays in this browser and is sent only when you draw.</p>
        <div className="mt-4 flex gap-2">
          <button type="button" className={`rounded-full px-3 py-1 text-xs ${provider === "anthropic" ? "bg-[#ffb38a] text-black" : "border border-panel-border"}`} onClick={() => setProvider("anthropic")}>Anthropic (Claude)</button>
          <button type="button" className={`rounded-full px-3 py-1 text-xs ${provider === "openai" ? "bg-[#ffb38a] text-black" : "border border-panel-border"}`} onClick={() => setProvider("openai")}>OpenAI</button>
        </div>
        {provider === "anthropic" ? (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-ink-dim">
            <li>Open <a className="text-accent underline" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Claude API keys</a>.</li>
            <li>If it asks where the code runs, choose <strong className="text-ink">Somewhere else</strong>. That creates a key you can paste. The other three choices do not.</li>
            <li>Create a key named Atelier, copy it, and paste it here.</li>
          </ol>
        ) : (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-ink-dim">
            <li>Open <a className="text-accent underline" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">OpenAI API keys</a>.</li>
            <li>Create a secret key named Atelier. It starts with sk-.</li>
            <li>Add billing on <a className="text-accent underline" href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noreferrer">OpenAI billing</a> if it asks, then paste the key here.</li>
          </ol>
        )}
        <div className="mt-3 flex gap-2">
          <input aria-label="API key" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={provider === "anthropic" ? "sk-ant-..." : "sk-..."} className="flex-1 rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm" />
          <button type="button" disabled={busy} className="rounded-lg bg-[#ffb38a] px-3 py-2 text-sm font-semibold text-black disabled:opacity-50" onClick={() => void testAndSave()}>{busy ? "Testing…" : "Test and save"}</button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={capOn} onChange={(e) => setCapOn(e.target.checked)} />
          Monthly cap in Atelier: $10
        </label>
        {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
        <div className="mt-4 flex items-center justify-end gap-3">
          <a href="/settings" className="mr-auto text-sm text-accent">Open full AI settings</a>
          <button type="button" className="text-sm text-ink-dim" onClick={onClose}>Not now</button>
        </div>
      </div>
    </div>
  );
}
