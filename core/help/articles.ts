/** Learning Center articles (NOK-224): markdown in docs/help, parsed here. No DOM, no fs. */

export interface ArticleMeta {
  slug: string;
  title: string;
  summary: string;
  section: string;
  order: number;
  minutes: number;
  tags: string[];
}

export interface Article extends ArticleMeta {
  body: string;
}

/** What the browser searches: the article with its markdown removed. */
export interface ArticleEntry extends ArticleMeta {
  text: string;
}

export const SECTIONS = ["Start here", "Connect a game", "Make art", "Send it to the game", "Reference"];

/** The article behind the "?" on each Studio page. */
export const SCREEN_ARTICLES = {
  overview: "connect-a-real-game",
  library: "use-the-library",
  plan: "plan-a-project",
  upgrades: "upgrade-tiers",
  sprite: "draw-a-sprite",
  export: "export-to-a-game",
  review: "draw-with-ai",
} as const;

export function articleForScreen(page: string | undefined): string {
  return SCREEN_ARTICLES[(page ?? "overview") as keyof typeof SCREEN_ARTICLES] ?? "getting-started";
}

export function parseArticle(slug: string, source: string): Article {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source.replace(/\r\n/g, "\n"));
  if (!match) throw new Error(`docs/help/${slug}.md has no frontmatter`);
  const meta = new Map(match[1].split("\n").map((line) => {
    const at = line.indexOf(":");
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()] as const;
  }));
  const need = (key: string) => {
    const value = meta.get(key);
    if (!value) throw new Error(`docs/help/${slug}.md is missing "${key}"`);
    return value;
  };
  return {
    slug,
    title: need("title"),
    summary: need("summary"),
    section: need("section"),
    order: Number(need("order")),
    minutes: Number(need("minutes")),
    tags: need("tags").split(",").map((t) => t.trim()),
    body: match[2].trim(),
  };
}

export function sortArticles<T extends ArticleMeta>(articles: T[]): T[] {
  return [...articles].sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.order - b.order);
}

export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\|[\s:|-]+\|$/gm, "")
    .replace(/[*`#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP = new Set("a an and are can do does for from how i in is it my of on or the to what when where with".split(" "));
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9.⌘-]+/).filter(Boolean);
/** "exporting" finds "export", "sprites" finds "sprite". */
const stem = (w: string) => (w.length > 5 ? w.replace(/(ing|ed|es|s)$/, "") : w.length > 3 ? w.replace(/s$/, "") : w);

/** Every word must appear somewhere; title and tag hits rank above body hits. */
export function searchArticles(entries: ArticleEntry[], query: string): ArticleEntry[] {
  const all = words(query);
  const useful = all.filter((w) => !STOP.has(w));
  const terms = (useful.length ? useful : all).map(stem);
  if (!terms.length) return entries;
  return entries
    .map((entry) => {
      const title = entry.title.toLowerCase(), tags = entry.tags.join(" ").toLowerCase();
      const summary = entry.summary.toLowerCase(), text = entry.text.toLowerCase();
      // Someone typing a whole tag, such as "key gone", means that article.
      let score = entry.tags.some((tag) => tag.toLowerCase() === query.trim().toLowerCase()) ? 10 : 0;
      for (const t of terms) {
        const hit = (title.includes(t) ? 10 : 0) + (tags.includes(t) ? 6 : 0) + (summary.includes(t) ? 3 : 0) + (text.includes(t) ? 1 : 0);
        if (!hit) return { entry, score: 0 };
        score += hit;
      }
      return { entry, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.entry);
}
