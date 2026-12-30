/** Key names as each computer writes them: "mod+shift+Z" is ⇧⌘Z on a Mac and Ctrl+Shift+Z on Windows. */
export function isMac(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

export function shortcut(keys: string, mac = isMac()): string {
  const parts = keys.split("+");
  const key = parts.pop() ?? "";
  const has = (name: string) => parts.includes(name);
  if (mac) return `${has("alt") ? "⌥" : ""}${has("shift") ? "⇧" : ""}${has("mod") ? "⌘" : ""}${key}`;
  return [has("mod") && "Ctrl", has("alt") && "Alt", has("shift") && "Shift", key].filter(Boolean).join("+");
}
