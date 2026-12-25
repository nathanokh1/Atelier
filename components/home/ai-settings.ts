import { desktop } from "@/core/desktop";

const KEY = "atelier-ai";

export type AiProvider = "anthropic" | "openai";
export const PROVIDER_NAMES: Record<AiProvider, string> = { anthropic: "Claude", openai: "OpenAI" };

export interface AiSettings {
  anthropicKey: string;
  openaiKey: string;
  useAnthropic: boolean;
  useOpenai: boolean;
  model: "haiku" | "sonnet";
  monthlyCap: number;
  warnAt: number;
  /** Cents spent in the current month, estimated from token counts. */
  spentCents: number;
  spentMonth: string;
  /** Set once the "both on by default" change has been applied to saved settings (NOK-397). */
  bothDefault?: boolean;
  /** Guided upgrades: AI may pick Redraw for a tier by itself. Off until its drawings have been tested (NOK-435). */
  guidedRedraw?: boolean;
}

const EMPTY: AiSettings = {
  anthropicKey: "",
  openaiKey: "",
  useAnthropic: true,
  useOpenai: true,
  model: "sonnet",
  monthlyCap: 10,
  warnAt: 80,
  spentCents: 0,
  spentMonth: monthKey(),
  bothDefault: true,
};

export function loadAi(): AiSettings {
  if (typeof localStorage === "undefined") return { ...EMPTY };
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as AiSettings) : EMPTY;
    const current = monthKey();
    return {
      ...EMPTY,
      ...parsed,
      // The desktop app keeps keys in the system keychain, not in the page's storage.
      ...desktop()?.keys.load(),
      // OpenAI used to start unticked. With no key saved that was the default, not a choice.
      useOpenai: parsed.bothDefault || parsed.openaiKey ? parsed.useOpenai ?? true : true,
      bothDefault: true,
      spentCents: parsed.spentMonth === current ? parsed.spentCents || 0 : 0,
      spentMonth: current,
    };
  } catch {
    return { ...EMPTY, spentMonth: monthKey() };
  }
}

export function saveAi(next: AiSettings): void {
  const current = monthKey();
  const app = desktop();
  app?.keys.save({ anthropicKey: next.anthropicKey, openaiKey: next.openaiKey });
  const stored = app ? { ...next, anthropicKey: "", openaiKey: "" } : next;
  localStorage.setItem(KEY, JSON.stringify({ ...stored, spentMonth: next.spentMonth || current }));
}

export function isOpenAiKey(key: string): boolean {
  return key.startsWith("sk-") && !key.startsWith("sk-ant-");
}

/** The providers that draw: ticked, with a key saved. Two of them means two drafts to pick from. */
export function activeProviders(settings: AiSettings = loadAi()): AiProvider[] {
  const out: AiProvider[] = [];
  if (settings.useAnthropic && settings.anthropicKey.startsWith("sk-ant-")) out.push("anthropic");
  if (settings.useOpenai && isOpenAiKey(settings.openaiKey)) out.push("openai");
  return out;
}

export function aiConnected(settings: AiSettings = loadAi()): boolean {
  return activeProviders(settings).length > 0;
}

export function maskKey(key: string): string {
  if (!key) return "";
  const tail = key.slice(-3);
  return `${key.startsWith("sk-ant-") ? "sk-ant-" : "sk-"}········${tail}`;
}

export function capStatus(settings: AiSettings): { pct: number; blocked: boolean; warn: boolean } {
  const capCents = Math.max(1, settings.monthlyCap) * 100;
  const pct = Math.min(100, (settings.spentCents / capCents) * 100);
  return { pct, blocked: settings.spentCents >= capCents, warn: pct >= settings.warnAt };
}

/** Dollars per million tokens for the model each choice sends (Haiku 4.5, Sonnet 5.5, GPT-4o mini). Used only to estimate the cap. */
export function ratesFor(model: AiSettings["model"] | "openai"): [number, number] {
  if (model === "sonnet") return [2, 10];
  if (model === "openai") return [0.15, 0.6];
  return [1, 5];
}

export function drawCents(model: AiSettings["model"] | "openai", input: number, output: number): number {
  const [inRate, outRate] = ratesFor(model);
  return ((input * inRate + output * outRate) / 1_000_000) * 100;
}

export function addSpend(model: AiSettings["model"] | "openai", inputTokens: number, outputTokens: number): AiSettings {
  const settings = loadAi();
  const cents = drawCents(model, inputTokens, outputTokens);
  const next = { ...settings, spentCents: settings.spentCents + cents, spentMonth: monthKey() };
  saveAi(next);
  return next;
}

function monthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
