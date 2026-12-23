/** Which copy of Atelier this is. Browsers keep keys and projects separately for each address. */
export const LIVE_HOST = "creativephotoeditor.vercel.app";

export type Place = "local" | "live" | "preview";

export function placeOf(hostname: string): Place {
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") return "local";
  return hostname.endsWith(".vercel.app") && hostname !== LIVE_HOST ? "preview" : "live";
}
