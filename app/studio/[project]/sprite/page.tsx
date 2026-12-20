"use client";

import { useParams } from "next/navigation";
import { SpriteEditor } from "@/components/studio/SpriteEditor";

export default function StudioSpritePage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  return <SpriteEditor projectId={id} />;
}
