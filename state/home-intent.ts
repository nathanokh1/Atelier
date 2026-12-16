/**
 * What Home asked the editor to do on arrival. Home and the editor share one
 * page session (client-side navigation), so a module variable is enough: Home
 * sets it, the editor takes it once its session has loaded.
 */
export type HomeIntent =
  | { kind: "new"; mode: "photo" | "sprite" }
  | { kind: "open"; file: File }
  | { kind: "tab"; id: string }
  | { kind: "game" };

let pending: HomeIntent | null = null;

export function setHomeIntent(intent: HomeIntent): void {
  pending = intent;
}

export function takeHomeIntent(): HomeIntent | null {
  const intent = pending;
  pending = null;
  return intent;
}
