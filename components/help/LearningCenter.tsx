"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Search } from "lucide-react";
import { SECTIONS, searchArticles, type ArticleEntry } from "@/core/help/articles";
import { useLearned } from "./progress";

export function LearningCenter({ articles }: { articles: ArticleEntry[] }) {
  const [query, setQuery] = useState("");
  // A search from Ask Atelier.
  useEffect(() => setQuery(new URLSearchParams(window.location.search).get("q") ?? ""), []);
  const [done] = useLearned();
  const found = useMemo(() => searchArticles(articles, query), [articles, query]);
  const tutorials = articles.filter((a) => a.section !== "Reference");
  const finished = tutorials.filter((a) => done.has(a.slug)).length;
  const next = tutorials.find((a) => !done.has(a.slug));

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold">Learning Center</h1>
      <p className="mt-2 text-ink-dim">Step-by-step tutorials with pictures, from your first sprite to art running in your game.</p>
      <label className="mt-6 flex items-center gap-3 rounded-xl border border-panel-border bg-panel px-4 focus-within:border-[#ffb38a]">
        <Search size={18} className="shrink-0 text-ink-faint" />
        <input
          type="search"
          aria-label="Search help"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search, such as “export” or “api key”"
          className="w-full bg-transparent py-3 outline-none"
        />
      </label>

      {query.trim() ? (
        <section className="mt-8" aria-label="Search results" aria-live="polite">
          <p className="text-sm text-ink-dim">{found.length === 1 ? "1 article" : `${found.length} articles`}</p>
          {found.length ? <List articles={found} done={done} /> : <p className="mt-3 text-ink-dim">Nothing matches “{query.trim()}”. Try one word, or read <Link href="/help/fix-a-problem" className="text-[#ffb38a] underline">Fix a problem</Link>.</p>}
        </section>
      ) : (
        <>
          {next && (
            <p className="mt-6 text-sm text-ink-dim">
              {finished} of {tutorials.length} tutorials done. {finished ? "Next" : "Start with"}: <Link href={`/help/${next.slug}`} className="text-[#ffb38a] underline">{next.title}</Link>
            </p>
          )}
          {!next && <p className="mt-6 text-sm text-emerald-300">You’ve finished all {tutorials.length} tutorials.</p>}
          {SECTIONS.map((section) => (
            <section key={section} className="mt-9">
              <h2 className="text-lg font-semibold">{section}</h2>
              <List articles={articles.filter((a) => a.section === section)} done={done} />
            </section>
          ))}
        </>
      )}
    </main>
  );
}

function List({ articles, done }: { articles: ArticleEntry[]; done: Set<string> }) {
  return (
    <ul className="mt-3 divide-y divide-panel-border border-y border-panel-border">
      {articles.map((a) => (
        <li key={a.slug}>
          <Link href={`/help/${a.slug}`} className="group flex items-start gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="font-medium group-hover:text-[#ffb38a]">{a.title}</span>
              <span className="mt-0.5 block text-sm text-ink-dim">{a.summary}</span>
            </span>
            {done.has(a.slug) ? <span className="flex shrink-0 items-center gap-1 text-sm text-emerald-300"><Check size={15} /> Done</span> : <span className="shrink-0 text-sm text-ink-dim">{a.minutes} min</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
