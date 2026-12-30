"use client";

import { useEffect, useState } from "react";
import { PlaceNote } from "@/components/help/PlaceNote";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { AskAtelier } from "@/components/assist/AskAtelier";
import { UpdateButton } from "@/components/update/UpdateButton";
import { desktop } from "@/core/desktop";
import { ConnectedPlaces } from "@/components/home/ConnectedPlaces";
import { ConnectionsPanel } from "@/components/home/ConnectionsPanel";
import { pageBefore } from "@/state/last-page";
import { addSpend, capStatus, loadAi, maskKey, saveAi, type AiSettings } from "@/components/home/ai-settings";

export default function SettingsPage() {
  const [section, setSection] = useState<"ai" | "connections">("ai");
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [anthropicDraft, setAnthropicDraft] = useState("");
  const [openaiDraft, setOpenaiDraft] = useState("");
  const [message, setMessage] = useState("");
  const [back, setBack] = useState({ href: "/home", label: "Home" });
  const [busy, setBusy] = useState<"anthropic" | "openai" | "">("");

  useEffect(() => {
    setSettings(loadAi());
    setBack(pageBefore());
    if (new URLSearchParams(window.location.search).get("section") === "connections") setSection("connections");
  }, []);

  if (!settings) return null;
  const cap = capStatus(settings);

  const testAndSave = async (provider: "anthropic" | "openai") => {
    const draft = provider === "anthropic" ? anthropicDraft : openaiDraft;
    setBusy(provider);
    setMessage("");
    try {
      const res = await fetch("/api/ai-test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey: draft, provider }),
      });
      const data = (await res.json()) as { error?: string; inputTokens?: number; outputTokens?: number };
      if (!res.ok) {
        setMessage(data.error || "The key was rejected.");
        return;
      }
      const next = provider === "anthropic"
        ? { ...settings, anthropicKey: draft.trim(), useAnthropic: true }
        : { ...settings, openaiKey: draft.trim(), useOpenai: true };
      saveAi(next);
      const withSpend = addSpend(provider === "openai" ? "openai" : "haiku", data.inputTokens ?? 0, data.outputTokens ?? 0);
      setSettings({ ...withSpend, ...next, spentCents: withSpend.spentCents, spentMonth: withSpend.spentMonth });
      if (provider === "anthropic") setAnthropicDraft("");
      else setOpenaiDraft("");
      setMessage(desktop() ? "Key saved on this computer." : "Key saved in this browser.");
    } catch {
      setMessage(provider === "openai" ? "Could not reach OpenAI." : "Could not reach Anthropic.");
    } finally {
      setBusy("");
    }
  };

  const update = (patch: Partial<AiSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveAi(next);
  };

  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex items-center gap-3 border-b border-panel-border bg-panel px-4 py-3">
        <Link href={back.href} className="flex min-w-0 items-center gap-1.5 rounded-lg border border-panel-border px-3 py-1.5 text-sm hover:bg-panel-raised"><ArrowLeft size={15} className="shrink-0" /> <span className="truncate">Back to {back.label}</span></Link>
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 whitespace-nowrap text-sm text-ink-faint">
          <Link href="/home" className="hover:text-ink">Home</Link><ChevronRight size={13} />
          <span>Settings</span><ChevronRight size={13} />
          <span aria-current="page" className="text-ink">{section === "ai" ? "AI providers" : "Connections"}</span>
        </nav>
        <Link href={`/help/${section === "ai" ? "add-your-ai-key" : "connect-claude-code"}`} target="_blank" className="ml-auto text-sm text-ink-dim hover:text-ink">Help with this page</Link>
        <UpdateButton /><AskAtelier />
      </header>
      <div className="grid min-h-[calc(100dvh-52px)] md:grid-cols-[200px_1fr]">
        <aside className="border-r border-panel-border p-3 text-sm">
          <button type="button" aria-pressed={section === "ai"} className={`block w-full rounded px-2 py-1 text-left ${section === "ai" ? "bg-[#3a2a20]" : ""}`} onClick={() => setSection("ai")}>AI providers</button>
          <button type="button" aria-pressed={section === "connections"} className={`mt-1 block w-full rounded px-2 py-1 text-left ${section === "connections" ? "bg-[#3a2a20]" : ""}`} onClick={() => setSection("connections")}>Connections</button>
        </aside>
        <main className="p-6">
          {section === "ai" && (
            <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[1.4fr_1fr]">
              <section className="flex flex-col gap-4">
                <article className="rounded-2xl border border-panel-border bg-panel p-4">
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg font-bold">Anthropic (Claude)</h1>
                    <span className="text-xs text-ink-faint">{settings.anthropicKey ? "Connected" : "Not set up"}</span>
                    <label className="ml-auto flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={settings.useAnthropic} onChange={(e) => update({ useAnthropic: e.target.checked })} />
                      Use for AI
                    </label>
                  </div>
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-dim">
                    <li>Open <a className="text-accent underline" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Claude API keys</a> and sign in.</li>
                    <li>If a window asks where the code runs, choose <strong className="text-ink">Somewhere else</strong>. That is the choice that creates a key you can paste. Your own machine, Cloud, and CI pipeline do not give you a key.</li>
                    <li>Create a key named Atelier and copy it. It starts with <span className="font-mono">sk-ant-</span>. The console shows the full key once.</li>
                    <li>Add a card and a spend limit on <a className="text-accent underline" href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer">Claude billing</a> if it asks. A few dollars is enough to test.</li>
                    <li>Paste the key below and press Test and save. Leave Use for AI checked.</li>
                  </ol>
                  <p className="mt-3 font-mono text-sm">{settings.anthropicKey ? maskKey(settings.anthropicKey) : "No key saved"}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <input aria-label="Anthropic API key" type="password" value={anthropicDraft} onChange={(e) => setAnthropicDraft(e.target.value)} placeholder="sk-ant-..." className="min-w-40 flex-1 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm" />
                    <button type="button" disabled={busy !== ""} className="rounded bg-[#ffb38a] px-3 py-1 text-sm font-semibold text-black disabled:opacity-50" onClick={() => void testAndSave("anthropic")}>{busy === "anthropic" ? "Testing…" : "Test and save"}</button>
                    <button type="button" className="rounded border border-panel-border px-3 py-1 text-sm" onClick={() => { update({ anthropicKey: "", useAnthropic: false }); setMessage("Claude key removed from this browser."); }}>Remove</button>
                  </div>
                  <div className="mt-4 text-sm">
                    <label className="flex items-center gap-2"><input type="radio" name="claude-model" checked={settings.model === "sonnet"} onChange={() => update({ model: "sonnet" })} /> Sonnet</label>
                    <label className="flex items-center gap-2"><input type="radio" name="claude-model" checked={settings.model === "haiku"} onChange={() => update({ model: "haiku" })} /> Haiku</label>
                  </div>
                </article>
                <article className="rounded-2xl border border-panel-border bg-panel p-4">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold">OpenAI</h2>
                    <span className="text-xs text-ink-faint">{settings.openaiKey ? "Connected" : "Not set up"}</span>
                    <label className="ml-auto flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={settings.useOpenai} onChange={(e) => update({ useOpenai: e.target.checked })} />
                      Use for AI
                    </label>
                  </div>
                  <p className="mt-2 text-sm text-ink-dim">One saved provider is enough. When both are on, both draw every draft side by side and you pick one. That costs two draws.</p>
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-dim">
                    <li>Open <a className="text-accent underline" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">OpenAI API keys</a> and sign in.</li>
                    <li>Create a secret key named Atelier and copy it. It starts with <span className="font-mono">sk-</span>.</li>
                    <li>Add billing on <a className="text-accent underline" href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noreferrer">OpenAI billing</a> if the platform asks.</li>
                    <li>Paste the key below and press Test and save. Leave Use for AI checked.</li>
                  </ol>
                  <p className="mt-3 font-mono text-sm">{settings.openaiKey ? maskKey(settings.openaiKey) : "No key saved"}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <input aria-label="OpenAI API key" type="password" value={openaiDraft} onChange={(e) => setOpenaiDraft(e.target.value)} placeholder="sk-..." className="min-w-40 flex-1 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm" />
                    <button type="button" disabled={busy !== ""} className="rounded bg-[#ffb38a] px-3 py-1 text-sm font-semibold text-black disabled:opacity-50" onClick={() => void testAndSave("openai")}>{busy === "openai" ? "Testing…" : "Test and save"}</button>
                    <button type="button" className="rounded border border-panel-border px-3 py-1 text-sm" onClick={() => { update({ openaiKey: "", useOpenai: false }); setMessage("OpenAI key removed from this browser."); }}>Remove</button>
                  </div>
                  <p className="mt-3 text-xs text-ink-faint">Draws use gpt-4o-mini.</p>
                </article>
                {message && <p className="text-sm">{message}</p>}
              </section>
              <section className="flex flex-col gap-4">
                <div className="rounded-2xl border border-panel-border bg-panel p-4">
                  <h2 className="font-semibold">Spending</h2>
                  <label className="mt-3 block text-xs text-ink-faint">Monthly cap
                    <input aria-label="Monthly cap" type="number" min={1} max={100} value={settings.monthlyCap} onChange={(e) => update({ monthlyCap: Number(e.target.value) || 1 })} className="mt-1 w-full rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm text-ink" />
                  </label>
                  <p className="mt-3 text-sm">${(settings.spentCents / 100).toFixed(2)} of ${settings.monthlyCap.toFixed(0)} this month</p>
                  <div className="mt-2 h-2 overflow-hidden rounded bg-panel-sunken">
                    <div className="h-full bg-[#ffb38a]" style={{ width: `${cap.pct}%` }} />
                  </div>
                  {cap.warn && <p className="mt-2 text-xs text-amber-200">Atelier will stop a run before it passes the cap.</p>}
                </div>
                <div className="rounded-2xl border border-panel-border bg-panel p-4 text-sm text-ink-dim">
                  <h2 className="font-semibold text-ink">Where your key is kept</h2>
                  <p className="mt-2">{desktop() ? "Encrypted on this computer, locked by the system keychain. Updates keep it." : "Saved in this browser only."} Each draw sends the key for each provider in use and does not store it on an Atelier server.</p>
                  <PlaceNote />
                </div>
              </section>
            </div>
          )}
          {section === "connections" && <><ConnectedPlaces ai={settings} onAi={() => setSection("ai")} /><ConnectionsPanel /></>}
        </main>
      </div>
    </div>
  );
}
