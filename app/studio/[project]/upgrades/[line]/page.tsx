"use client";

import { useParams } from "next/navigation";
import { UpgradeLineView } from "@/components/studio/upgrades/UpgradeLineView";

export default function StudioUpgradeLinePage() {
  const { project, line } = useParams<{ project: string; line: string }>();
  return <UpgradeLineView projectId={decodeURIComponent(project)} lineId={decodeURIComponent(line)} />;
}
