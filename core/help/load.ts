import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseArticle, sortArticles, type Article } from "./articles";

/** Reads docs/help at build time. Server only. */
export function loadArticles(): Article[] {
  const dir = path.join(process.cwd(), "docs/help");
  return sortArticles(readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => parseArticle(f.slice(0, -3), readFileSync(path.join(dir, f), "utf8"))));
}
