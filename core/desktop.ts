/** What the desktop app gives the page (NOK-170). Undefined in a browser. */
export interface DesktopKeys {
  anthropicKey: string;
  openaiKey: string;
}

export interface DesktopBridge {
  platform: string;
  /** The app's own agent server, apart from the one a browser copy uses. */
  agentUrl: string;
  /** Kept encrypted, with the encryption key in the system keychain. */
  keys: { load(): DesktopKeys; save(keys: DesktopKeys): void };
}

export function desktop(): DesktopBridge | undefined {
  return typeof window === "undefined" ? undefined : (window as { atelierDesktop?: DesktopBridge }).atelierDesktop;
}

/**
 * Where this copy's agent server is. Copies that share one also share their
 * project lists, so the desktop app has its own.
 */
export function agentUrl(): string {
  return desktop()?.agentUrl ?? "http://127.0.0.1:4319";
}
