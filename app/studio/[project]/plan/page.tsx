"use client";

import { useParams } from "next/navigation";
import { PlanView } from "@/components/studio/PlanView";

export default function StudioPlanPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  return <PlanView projectId={id} />;
}
