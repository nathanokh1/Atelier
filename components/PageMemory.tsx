"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { rememberPage } from "@/state/last-page";

/** Remembers the last page, so Settings can go back to it. */
export function PageMemory() {
  const pathname = usePathname();
  useEffect(rememberPage, [pathname]);
  return null;
}
