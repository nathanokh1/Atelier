"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { desktop, type MenuCommand } from "@/core/desktop";
import { setHomeIntent } from "@/state/home-intent";

/**
 * The desktop app's menu bar, doing its work on the page. In a text box (or
 * with text to copy) Edit works on the text; in an editor it works on the art.
 */
export function DesktopMenu() {
  const router = useRouter();
  const editing = /^\/editor$|\/sprite(\/|$)/.test(usePathname());
  useEffect(() => {
    const menu = desktop()?.menu;
    if (!menu) return;
    const run = async (command: MenuCommand) => {
      if (command === "new") {
        if (window.location.pathname === "/editor") window.dispatchEvent(new Event("atelier:new-document"));
        else {
          setHomeIntent({ kind: "new" });
          router.push("/editor");
        }
        return;
      }
      const at = document.activeElement as HTMLElement | null;
      const text = !!at && (at.tagName === "TEXTAREA" || at.isContentEditable || (at instanceof HTMLInputElement && !/^(button|checkbox|color|file|radio|range|submit)$/.test(at.type)));
      const words = (command === "copy" || command === "cut") && !!window.getSelection()?.toString();
      if (command === "undo" || command === "redo" || command === "cut" || command === "copy" || command === "paste" || command === "selectAll") {
        if (!editing || text || words) return menu.native(command);
      } else if (!editing) return;
      const { useEditor } = await import("@/state/editor-store");
      const editor = useEditor.getState();
      switch (command) {
        case "undo": return editor.undo();
        case "redo": return editor.redo();
        case "cut": return editor.cut();
        case "copy": return editor.copy();
        case "paste": return editor.paste();
        case "selectAll": return editor.selectAll();
        case "deselect": return editor.deselect();
        case "save": return editor.saveProject();
        case "open": return void window.dispatchEvent(new Event("atelier:open-project"));
        case "import": return void window.dispatchEvent(new Event("atelier:import-image"));
        case "export": return void window.dispatchEvent(new Event("atelier:open-export"));
      }
    };
    menu.state({ editing, photo: window.location.pathname === "/editor" });
    return menu.on((command) => void run(command));
  }, [editing, router]);
  return null;
}
