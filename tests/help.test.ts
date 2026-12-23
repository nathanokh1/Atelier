// Learning Center (NOK-224): every article is complete, every link and picture exists, search finds things.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { SCREEN_ARTICLES, SECTIONS, plainText, searchArticles } from "../core/help/articles";
import { loadArticles } from "../core/help/load";
import { LIVE_HOST, placeOf } from "../core/help/place";

const articles = loadArticles();
const slugs = new Set(articles.map((a) => a.slug));
const entries = articles.map(({ body, ...meta }) => ({ ...meta, text: plainText(body) }));

test("every article has a known section, an order and a time", () => {
  assert.ok(articles.length >= 18);
  for (const a of articles) {
    assert.ok(SECTIONS.includes(a.section), `${a.slug}: ${a.section}`);
    assert.ok(a.order > 0 && a.minutes > 0, a.slug);
  }
  assert.equal(new Set(articles.map((a) => `${a.section}|${a.order}`)).size, articles.length, "two articles share a place");
});

test("links and pictures in articles exist, and no screenshot is left unused", () => {
  const used = new Set<string>();
  for (const a of articles) {
    for (const [, target] of a.body.matchAll(/\]\(([^)]+)\)/g)) {
      if (target.startsWith("/help/")) assert.ok(slugs.has(target.slice(6)), `${a.slug} links to ${target}`);
      else assert.ok(existsSync(`public${target}`), `${a.slug} needs public${target}`);
      used.add(target);
    }
  }
  for (const shot of readdirSync("public/learn/shots")) assert.ok(used.has(`/learn/shots/${shot}`), `${shot} is in no article`);
});

test("every tutorial is done for real by tests/e2e/tutorials.spec.ts", () => {
  const spec = readFileSync("tests/e2e/tutorials.spec.ts", "utf8");
  for (const a of articles) if (a.section !== "Reference") assert.ok(spec.includes(`test("${a.slug}"`), `${a.slug} has no test`);
});

test("each Studio page's ? opens an article", () => {
  for (const slug of Object.values(SCREEN_ARTICLES)) assert.ok(slugs.has(slug), slug);
});

test("search puts the right article first", () => {
  const first = (q: string) => searchArticles(entries, q)[0]?.slug;
  assert.equal(first("api key"), "add-your-ai-key");
  assert.equal(first("how do I add my anthropic key"), "add-your-ai-key");
  assert.equal(first("onion skin"), "animate");
  assert.equal(first("exporting"), "export-to-a-game");
  assert.equal(first("simulator"), "live-preview");
  assert.equal(first("keyboard shortcuts"), "shortcuts");
  assert.equal(first("9-slice"), "sprite-types");
  assert.equal(first("bap"), "connect-a-real-game");
  assert.equal(first("mac app"), "mac-app");
  assert.equal(first("localhost"), "local-or-live");
  assert.equal(first("key gone"), "local-or-live");
  assert.deepEqual(searchArticles(entries, "zebra unicycle"), []);
  assert.equal(searchArticles(entries, " ").length, entries.length);
});

test("the app knows which address it is on", () => {
  assert.equal(placeOf("localhost"), "local");
  assert.equal(placeOf("127.0.0.1"), "local");
  assert.equal(placeOf(LIVE_HOST), "live");
  assert.equal(placeOf("atelier-abc123-someone.vercel.app"), "preview");
});
