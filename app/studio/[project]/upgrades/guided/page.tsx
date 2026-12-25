"use client";

import { useParams } from "next/navigation";
import { GuidedView } from "@/components/studio/guided/GuidedView";

export default function StudioGuidedUpgradesPage() {
  return <GuidedView projectId={decodeURIComponent(useParams<{ project: string }>().project)} />;
}
