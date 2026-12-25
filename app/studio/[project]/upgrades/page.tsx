"use client";

import { useParams } from "next/navigation";
import { UpgradesView } from "@/components/studio/upgrades/UpgradesView";

export default function StudioUpgradesPage() {
  return <UpgradesView projectId={decodeURIComponent(useParams<{ project: string }>().project)} />;
}
