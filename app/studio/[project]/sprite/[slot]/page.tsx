"use client";

import { useParams } from "next/navigation";
import { SpriteEditor } from "@/components/studio/SpriteEditor";

export default function StudioSlotPage() {
  const params = useParams<{ project: string; slot: string }>();
  return <SpriteEditor projectId={decodeURIComponent(params.project)} slot={decodeURIComponent(params.slot)} />;
}
