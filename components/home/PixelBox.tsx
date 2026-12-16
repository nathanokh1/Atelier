export function PixelBox({
  width,
  height,
  grid,
  palette = [],
  label,
  max = 64,
}: {
  width: number;
  height: number;
  grid?: number[][];
  palette?: string[];
  label: string;
  max?: number;
}) {
  const boxW = width > 0 ? width : 16;
  const boxH = height > 0 ? height : 16;
  const scale = max / Math.max(boxW, boxH);
  const frameW = Math.max(12, Math.round(boxW * scale));
  const frameH = Math.max(12, Math.round(boxH * scale));
  return (
    <div
      style={{ width: frameW, height: frameH }}
      className="overflow-hidden rounded border border-panel-border bg-[repeating-conic-gradient(#1c1c1c_0%_25%,#262626_0%_50%)] bg-[length:8px_8px]"
    >
      <svg aria-label={label} viewBox={`0 0 ${boxW} ${boxH}`} preserveAspectRatio="none" className="h-full w-full">
        {grid?.flatMap((row, y) => row.map((index, x) => index >= 0 ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={palette[index] ?? "#d0d0d0"} /> : null))}
      </svg>
    </div>
  );
}
