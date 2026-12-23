import type { Metadata } from "next";
import { HelpHeader } from "@/components/help/HelpHeader";
import { LearningCenter } from "@/components/help/LearningCenter";
import { plainText } from "@/core/help/articles";
import { loadArticles } from "@/core/help/load";

export const metadata: Metadata = { title: "Learning Center · Atelier" };

export default function HelpPage() {
  const articles = loadArticles().map(({ body, ...meta }) => ({ ...meta, text: plainText(body) }));
  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <HelpHeader />
      <LearningCenter articles={articles} />
    </div>
  );
}
