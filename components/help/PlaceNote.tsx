"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { desktop } from "@/core/desktop";
import { LIVE_HOST, placeOf, type Place } from "@/core/help/place";

const NAMES: Record<Place, string> = { local: "the local app", live: "the live site", preview: "a preview link" };

export function PlaceNote() {
  const [at, setAt] = useState<{ host: string; place: Place } | null>(null);
  useEffect(() => setAt({ host: location.host, place: placeOf(location.hostname) }), []);
  if (!at || desktop()) return null;
  return (
    <p className="mt-2">
      You’re on {NAMES[at.place]}, <span className="break-all font-mono text-ink">{at.host}</span>. Other addresses and browsers need the key again.{" "}
      {at.place === "preview" && <>Each preview link starts empty, so save your key on <a href={`https://${LIVE_HOST}/settings`} className="text-[#ffb38a] underline">the live site</a> instead. </>}
      <Link href="/help/local-or-live" target="_blank" className="text-[#ffb38a] underline">Mac app, local app or live site?</Link>
    </p>
  );
}
