import { PROVIDER_NAMES, type AiProvider } from "./ai-settings";

export interface DraftChoice {
  provider: AiProvider;
  rows?: string[];
  palette?: string[];
  error?: string;
}

/** One draft, or one per AI provider side by side to pick from (NOK-397). */
export function DraftChoices({ choices, picked, onPick }: { choices: DraftChoice[]; picked: AiProvider | null; onPick: (provider: AiProvider) => void }) {
  if (choices.length < 2) {
    const only = choices[0];
    if (!only) return null;
    return only.error ? <p className="text-xs text-red-300">{only.error}</p> : <PixelPreview palette={only.palette} rows={only.rows} />;
  }
  return (
    <div role="group" aria-label="Pick a draft" className="grid grid-cols-2 gap-2">
      {choices.map((c) => {
        const on = picked === c.provider;
        const name = PROVIDER_NAMES[c.provider];
        return (
          <button
            key={c.provider}
            type="button"
            aria-pressed={on}
            aria-label={`Pick ${name}`}
            disabled={!c.rows}
            onClick={() => onPick(c.provider)}
            className={`flex min-w-0 flex-col gap-1 rounded-lg border p-2 text-xs ${on ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border bg-panel-sunken"} ${picked && !on ? "opacity-50" : ""}`}
          >
            <span className="font-semibold">{name}{on ? " · picked" : ""}</span>
            {c.error ? <span className="text-red-300">{c.error}</span> : <PixelPreview palette={c.palette} rows={c.rows} />}
          </button>
        );
      })}
    </div>
  );
}

/** A drawn grid, or a spinner until it arrives. */
export function PixelPreview({ palette, rows }: { palette?: string[]; rows?: string[] }) {
  if (!palette || !rows?.length) {
    return (
      <div className="flex h-24 items-center justify-center" aria-label="Drawing">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-panel-border border-t-[#ffb38a]" />
      </div>
    );
  }
  const height = rows.length;
  const width = rows[0]?.length ?? 1;
  const scale = 96 / Math.max(width, height);
  const boxW = Math.max(24, Math.round(width * scale));
  const boxH = Math.max(24, Math.round(height * scale));
  return (
    <div className="flex justify-center">
      <svg aria-label="Draft preview" viewBox={`0 0 ${width} ${height}`} width={boxW} height={boxH} className="rounded border border-panel-border bg-[repeating-conic-gradient(#222_0%_25%,#2a2a2a_0%_50%)] bg-[length:8px_8px]">
        {rows.flatMap((row, y) => [...row].map((ch, x) => {
          const n = Number.parseInt(ch, 16);
          const fill = palette[n] ?? "transparent";
          return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />;
        }))}
      </svg>
    </div>
  );
}
