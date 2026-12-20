"use client";

import { useParams } from "next/navigation";
import { ReviewView } from "@/components/studio/ReviewView";

export default function StudioReviewPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  return <ReviewView projectId={id} />;
}
