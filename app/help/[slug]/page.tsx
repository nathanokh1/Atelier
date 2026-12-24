import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DoneButton } from "@/components/help/DoneButton";
import { LivePreviewInHelp } from "@/components/game/LivePreviewSetup";
import { HelpHeader } from "@/components/help/HelpHeader";
import { Markdown } from "@/components/help/Markdown";
import { loadArticles } from "@/core/help/load";

export const dynamicParams = false;
export const generateStaticParams = () => loadArticles().map(({ slug }) => ({ slug }));

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const article = loadArticles().find((a) => a.slug === params.slug);
  return { title: `${article?.title ?? "Help"} · Atelier`, description: article?.summary };
}

export default function ArticlePage({ params }: { params: { slug: string } }) {
  const articles = loadArticles();
  const at = articles.findIndex((a) => a.slug === params.slug);
  if (at < 0) notFound();
  const article = articles[at];
  const next = articles[at + 1];
  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <HelpHeader />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <Link href="/help" className="text-sm text-ink-dim hover:text-ink">← All articles</Link>
        <h1 className="mt-4 text-3xl font-bold">{article.title}</h1>
        <p className="mt-2 text-ink-dim">{article.summary} About {article.minutes} min.</p>
        {article.slug === "live-preview" && <LivePreviewInHelp />}
        <article className="mt-6"><Markdown source={article.body} /></article>
        <footer className="mt-12 flex flex-wrap items-center gap-4 border-t border-panel-border pt-6">
          {article.section !== "Reference" && <DoneButton slug={article.slug} />}
          {next && <Link href={`/help/${next.slug}`} className="ml-auto text-sm text-[#ffb38a] underline">Next: {next.title}</Link>}
        </footer>
      </main>
    </div>
  );
}
