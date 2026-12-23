import { Fragment, type ReactNode } from "react";
import Link from "next/link";

/** The markdown docs/help uses: headings, lists, tables, notes, code, images, links, bold. */
export function Markdown({ source }: { source: string }) {
  const lines = source.split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  const take = (test: (line: string) => boolean) => {
    const found: string[] = [];
    while (i < lines.length && test(lines[i])) found.push(lines[i++]);
    return found;
  };
  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line);
    if (!line.trim()) {
      i++;
    } else if (line.startsWith("## ")) {
      out.push(<h2 key={key} className="mt-9 text-lg font-semibold">{inline(line.slice(3))}</h2>);
      i++;
    } else if (line.startsWith("```")) {
      i++;
      const code = take((l) => !l.startsWith("```"));
      i++;
      out.push(<pre key={key} className="mt-3 overflow-x-auto rounded-lg border border-panel-border bg-panel p-3 text-sm"><code>{code.join("\n")}</code></pre>);
    } else if (image) {
      out.push(
        <a key={key} href={image[2]} target="_blank" rel="noreferrer" title="Open full size" className="mt-4 block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image[2]} alt={image[1]} width={2560} height={1600} loading="lazy" className="h-auto w-full rounded-xl border border-panel-border" />
        </a>,
      );
      i++;
    } else if (line.startsWith("> ")) {
      const note = take((l) => l.startsWith("> ")).map((l) => l.slice(2)).join(" ");
      out.push(<p key={key} className="mt-4 rounded-lg bg-[#3a2a20] px-4 py-3 text-sm leading-relaxed text-ink">{inline(note)}</p>);
    } else if (line.startsWith("|")) {
      const [head, , ...rows] = take((l) => l.startsWith("|")).map((l) => l.slice(1, -1).split("|").map((c) => c.trim()));
      out.push(
        <div key={key} className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr>{head.map((c) => <th key={c} className="border-b border-panel-border py-2 pr-4 font-semibold">{inline(c)}</th>)}</tr></thead>
            <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, m) => <td key={m} className="border-b border-panel-border py-2 pr-4 align-top text-ink-dim">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (/^(- |\d+\. )/.test(line)) {
      const ordered = !line.startsWith("- ");
      const items = take((l) => (ordered ? /^\d+\. /.test(l) : l.startsWith("- "))).map((l) => l.replace(/^(- |\d+\. )/, ""));
      const List = ordered ? "ol" : "ul";
      out.push(<List key={key} className={`mt-3 space-y-2 pl-5 leading-relaxed text-ink-dim ${ordered ? "list-decimal" : "list-disc"}`}>{items.map((t, n) => <li key={n}>{inline(t)}</li>)}</List>);
    } else {
      out.push(<p key={key} className="mt-3 leading-relaxed text-ink-dim">{inline(line)}</p>);
      i++;
    }
  }
  return <>{out}</>;
}

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, n) => {
    if (part.startsWith("**")) return <strong key={n} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    if (part.startsWith("`")) return <code key={n} className="rounded bg-panel px-1 py-0.5 font-mono text-[0.9em] text-ink">{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      const file = /\.(json|xlsx)$/.test(link[2]);
      return file ? <a key={n} href={link[2]} download className="text-[#ffb38a] underline">{link[1]}</a> : <Link key={n} href={link[2]} className="text-[#ffb38a] underline">{link[1]}</Link>;
    }
    return <Fragment key={n}>{part}</Fragment>;
  });
}
