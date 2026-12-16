const KEY = "atelier-ai";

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
  sideBySide: boolean;
}

const EMPTY: AiSettings = {
  anthropicKey: "",
  openaiKey: "",
  useAnthropic: true,
  useOpenai: false,
  model: "sonnet",
  monthlyCap: 10,
  warnAt: 80,
  spentCents: 0,
  spentMonth: monthKey(),
  sideBySide: true,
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
      spentCents: parsed.spentMonth === current ? parsed.spentCents || 0 : 0,
      spentMonth: current,
    };
  } catch {
    return { ...EMPTY, spentMonth: monthKey() };
  }
}

export function saveAi(next: AiSettings): void {
  const current = monthKey();
  localStorage.setItem(KEY, JSON.stringify({ ...next, spentMonth: next.spentMonth || current }));
}

export function isOpenAiKey(key: string): boolean {
  return key.startsWith("sk-") && !key.startsWith("sk-ant-");
}

export function aiConnected(settings: AiSettings = loadAi()): boolean {
  const claude = settings.useAnthropic && settings.anthropicKey.startsWith("sk-ant-");
  const openai = settings.useOpenai && isOpenAiKey(settings.openaiKey);
  return claude || openai;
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

/** Dollars per million tokens. Used only to estimate the cap. */
export function addSpend(model: AiSettings["model"] | "openai", inputTokens: number, outputTokens: number): AiSettings {
  const settings = loadAi();
  const rates = model === "sonnet" ? [2, 10] : model === "openai" ? [0.15, 0.6] : [0.1, 0.5];
  const cents = ((inputTokens * rates[0] + outputTokens * rates[1]) / 1_000_000) * 100;
  const next = { ...settings, spentCents: settings.spentCents + cents, spentMonth: monthKey() };
  saveAi(next);
  return next;
}

function monthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
