"use client";

import { useParams } from "next/navigation";
import { LibraryView } from "@/components/studio/LibraryView";

export default function StudioLibraryPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  return <LibraryView projectId={id} />;
}
