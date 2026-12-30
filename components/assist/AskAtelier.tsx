"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUp, Loader2, Sparkles, X } from "lucide-react";
import { SetupAi } from "@/components/home/SetupAi";
import { useShortcut } from "@/components/ui/Keys";
import { cn } from "@/components/ui/cn";
import { ideas, setPlace, useAssist } from "@/state/assist";

const CHIP = "rounded-full border border-panel-border px-2.5 py-1 text-xs text-ink-dim hover:border-[#ffb38a] hover:text-ink disabled:opacity-40";

/** The button in the top bar, and the panel it opens. It knows the page, project and sprite on screen. */
export function AskAtelier() {
  const router = useRouter();
  const keys = useShortcut("mod+K");
  const pathname = usePathname();
  const open = useAssist((s) => s.open);
  const { setOpen } = useAssist.getState();
  const [, studio, project, page, sprite] = pathname.split("/");
  useEffect(() => {
    const inProject = studio === "studio" && project;
    setPlace({
      page: inProject ? page ?? "overview" : studio === "studio" ? "projects" : studio,
      projectId: inProject ? decodeURIComponent(project) : undefined,
      sprite: inProject && page === "sprite" && sprite ? decodeURIComponent(sprite) : undefined,
      go: (path) => router.push(path),
    });
  }, [router, studio, project, page, sprite]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useAssist.getState().open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
  return (
    <>
      <button type="button" aria-expanded={open} title={`Ask Atelier (${keys})`} onClick={() => setOpen(!open)} className={cn("flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-semibold", open ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border text-ink-dim hover:text-ink")}>
        <Sparkles size={14} className="text-[#ffb38a]" /> Ask Atelier
      </button>
      {open && <Panel pathname={pathname} />}
    </>
  );
}

function Panel({ pathname }: { pathname: string }) {
  const { lines, next, busy, waiting, needKey } = useAssist();
  const { send, answer, stop, clear, setOpen } = useAssist.getState();
  const [start, setStart] = useState<string[]>([]);
  const [keyOpen, setKeyOpen] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { setStart(ideas()); }, [pathname, lines.length]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [lines.length, waiting, busy]);
  const chips = next.length ? next : start;
  return (
    <aside
      role="dialog"
      aria-label="Ask Atelier"
      // The editor's own shortcuts must not fire while someone types here.
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) e.stopPropagation(); }}
      className="fixed bottom-3 right-3 top-14 z-[70] flex w-[340px] max-w-[calc(100vw-1.5rem)] flex-col rounded-2xl border border-panel-border bg-panel text-ink shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-panel-border px-4 py-3">
        <Sparkles size={16} className="text-[#ffb38a]" /><h2 className="text-sm font-semibold">Ask Atelier</h2>
        {lines.length > 0 && !busy && <button type="button" onClick={clear} className="ml-auto text-xs text-ink-faint hover:text-ink">Clear</button>}
        <button type="button" aria-label="Close Ask Atelier" onClick={() => setOpen(false)} className={cn("rounded p-1 text-ink-dim hover:text-ink", !(lines.length > 0 && !busy) && "ml-auto")}><X size={15} /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-4 text-sm" aria-live="polite">
        {!lines.length && <p className="text-ink-dim">Tell me what you want to do. I can use everything on this page and the rest of Atelier. I ask before I spend money, replace or delete art, or send anything to your game.</p>}
        {lines.map((l) => (
          <p key={l.id} className={cn("w-fit max-w-[90%] whitespace-pre-wrap break-words rounded-xl px-3 py-2", l.who === "you" ? "ml-auto bg-[#3a2a20]" : l.bad ? "bg-amber-500/10 text-amber-200" : "bg-panel-raised")}>{l.text}</p>
        ))}
        {waiting && (
          <div role="alertdialog" aria-label={waiting.question} className="rounded-xl border border-[#ffb38a] p-3">
            <p className="font-semibold">{waiting.question}</p>
            {waiting.detail && <p className="mt-1 text-xs text-ink-dim">{waiting.detail}</p>}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => void answer(true)} className={cn("rounded-lg px-3 py-1.5 text-xs font-semibold", waiting.asks === "remove" ? "bg-red-500/80 text-white" : "bg-[#ffb38a] text-black")}>{waiting.yes}</button>
              <button type="button" onClick={() => void answer(false)} className="rounded-lg border border-panel-border px-3 py-1.5 text-xs">Cancel</button>
            </div>
          </div>
        )}
        {needKey && <button type="button" onClick={() => setKeyOpen(true)} className="rounded-lg bg-[#ffb38a] px-3 py-1.5 text-xs font-semibold text-black">Add an AI key</button>}
        {busy && <p role="status" className="flex items-center gap-2 text-ink-dim"><Loader2 size={14} className="animate-spin text-[#ffb38a]" /> {busy}… <button type="button" onClick={stop} className="text-xs underline">Stop</button></p>}
        <div ref={end} />
      </div>
      {!busy && !waiting && chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-2" role="group" aria-label="Ideas">
          {chips.map((c) => <button key={c} type="button" className={CHIP} onClick={() => void send(c)}>{c}</button>)}
        </div>
      )}
      <AskField autoFocus className="border-t border-panel-border p-3" />
      {keyOpen && <SetupAi onClose={() => setKeyOpen(false)} onSaved={() => { setKeyOpen(false); useAssist.setState({ needKey: false }); }} />}
    </aside>
  );
}

function AskField({ autoFocus, className, placeholder = "Make the coin brighter" }: { autoFocus?: boolean; className?: string; placeholder?: string }) {
  const [text, setText] = useState("");
  const busy = useAssist((s) => Boolean(s.busy));
  const submit = () => {
    if (!text.trim() || busy) return;
    void useAssist.getState().send(text);
    setText("");
  };
  return (
    <form className={cn("flex items-end gap-2", className)} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <textarea
        autoFocus={autoFocus}
        rows={1}
        aria-label="Ask Atelier to do something"
        value={text}
        maxLength={4000}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
        className="max-h-32 min-h-[2.25rem] min-w-0 flex-1 resize-none rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink outline-none [field-sizing:content] focus:border-[#ffb38a]"
      />
      <button type="submit" aria-label="Send to Ask Atelier" disabled={!text.trim() || busy} className="rounded-lg bg-[#ffb38a] p-2 text-black disabled:opacity-40"><ArrowUp size={16} /></button>
    </form>
  );
}

/** The same thing at the foot of a page. Sending opens the panel. */
export function AskBox({ placeholder }: { placeholder: string }) {
  return (
    <section aria-label="Ask Atelier here" className="flex flex-wrap items-center gap-3 rounded-xl border border-panel-border bg-panel p-3">
      <span className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles size={15} className="text-[#ffb38a]" /> Ask Atelier</span>
      <AskField className="min-w-[14rem] flex-1" placeholder={placeholder} />
    </section>
  );
}
