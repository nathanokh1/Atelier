"use client";

// The page that was open before Settings, so Settings can go back to it.

import { getProject } from "./projects";

const KEY = "atelier-page-before-settings";

export function rememberPage(): void {
  const { pathname, search } = window.location;
  if (pathname.startsWith("/settings")) return;
  try { sessionStorage.setItem(KEY, pathname + search); } catch { /* storage is off: Settings goes back to Home */ }
}

/** Where Back goes from Settings, and what to call it. */
export function pageBefore(): { href: string; label: string } {
  const home = { href: "/home", label: "Home" };
  let href = "";
  try { href = sessionStorage.getItem(KEY) ?? ""; } catch { /* as above */ }
  // Only a page of ours: one slash, never another site.
  if (!/^\/(?![/\\])/.test(href)) return home;
  const parts = href.split(/[?#]/)[0]!.split("/").filter(Boolean);
  if (!parts.length) return { href, label: "Start" };
  if (parts[0] === "home") return home;
  if (parts[0] === "help") return { href, label: "Help" };
  if (parts[0] === "editor") return { href, label: "Photo editor" };
  if (parts[0] !== "studio") return { href, label: "the last page" };
  let id = parts[1] ?? "";
  try { id = decodeURIComponent(id); } catch { /* an odd address is just not a project */ }
  return { href, label: (id && getProject(id)?.name) || "Sprite Studio" };
}
