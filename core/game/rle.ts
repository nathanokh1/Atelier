import { TRANSPARENT_INDEX } from "./types";

/**
 * Pack palette indexes as [count, index] pairs. Counts run 1...255 so every
 * value fits in a UInt8 on the game side.
 */
export function rlePack(indexes: ArrayLike<number>): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < indexes.length) {
    const value = indexes[i];
    let run = 1;
    while (i + run < indexes.length && indexes[i + run] === value && run < 255) run++;
    out.push(run, value);
    i += run;
  }
  return out;
}

export function rleUnpack(packed: ArrayLike<number>, length: number): Uint8Array {
  const out = new Uint8Array(length).fill(TRANSPARENT_INDEX);
  let at = 0;
  for (let i = 0; i + 1 < packed.length && at < length; i += 2) {
    const run = packed[i];
    const value = packed[i + 1];
    out.fill(value, at, Math.min(length, at + run));
    at += run;
  }
  return out;
}
