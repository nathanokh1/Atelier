"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

/** Chrome/Edge fire this before they would show their own install prompt. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Mode = "hidden" | "prompt" | "safari";

/**
 * "Install app" for the landing page. Chrome and Edge get the browser's own
 * install dialog (adds a desktop / Start menu icon). Safari has no install
 * API, so it gets a one-line hint instead. Hidden once Atelier runs as an app.
 */
export function InstallAppButton() {
  const [mode, setMode] = useState<Mode>("hidden");
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;

    const ua = navigator.userAgent;
    const isSafari = /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS|Firefox/.test(ua);
    if (isSafari) setMode("safari");

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setMode("prompt");
    };
    const onInstalled = () => {
      setDeferred(null);
      setMode("hidden");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (mode === "hidden") return null;

  const onClick = async () => {
    if (mode === "safari") {
      setShowHint((v) => !v);
      return;
    }
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
    setMode("hidden");
  };

  const isIOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-1.5 rounded-lg border border-panel-border px-3 py-2 text-ink-dim transition-colors hover:text-ink"
      >
        <Download size={16} /> Install app
      </button>
      {showHint && (
        <div className="absolute right-0 top-full z-20 mt-2 w-64 rounded-lg border border-panel-border bg-panel-raised p-3 text-left text-xs text-ink-dim shadow-lg">
          {isIOS
            ? "Tap the Share button, then Add to Home Screen."
            : "In Safari, choose File, then Add to Dock."}
        </div>
      )}
    </div>
  );
}
