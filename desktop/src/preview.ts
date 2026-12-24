/**
 * Live preview: builds the game and runs it in the iPhone Simulator, told where
 * Atelier writes its art. The game then swaps new art in while it runs.
 * Needs Xcode, never an administrator password.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import type { StepResult } from "../../core/desktop";
import { ART_JSON_FILE } from "../../core/game/handshake";
import type { Game } from "./games";
import { runTool, stopTool, type RunOptions } from "./tools";

/** Tests put stand-ins for Apple's tools here. */
const tool = (name: string) => path.join(process.env.ATELIER_XCODE ?? "/usr/bin", name);
const SKIP = /^(\.|node_modules$|Pods$|Carthage$|build$|DerivedData$|TestResults$|vendor$)/;

/** The nearest Xcode project in a game. */
export function findXcode(root: string): { file: string; flag: "-workspace" | "-project" } | null {
  let level = [root];
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const next: string[] = [];
    let project: string | null = null;
    for (const dir of level) {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        const at = path.join(dir, e.name);
        if (e.name.endsWith(".xcworkspace")) return { file: at, flag: "-workspace" };
        if (e.name.endsWith(".xcodeproj")) project ??= at;
        else if (!SKIP.test(e.name)) next.push(at);
      }
    }
    if (project) return { file: project, flag: "-project" };
    level = next;
  }
  return null;
}

/** The app's own scheme, not a package's or its tests'. */
export function pickScheme(schemes: string[], name: string): string | null {
  const apps = schemes.filter((s) => !/tests?$/i.test(s));
  return apps.find((s) => s.toLowerCase() === name.toLowerCase()) ?? apps[0] ?? null;
}

interface Device { udid: string; name: string; state: string }

/** An iPhone that is already open, else one with the newest iOS. */
export function pickDevice(list: Record<string, Device[]>): Device | null {
  const version = (id: string) => (/iOS-(\d+)-(\d+)/.exec(id) ?? []).slice(1).reduce((n, v) => n * 1000 + Number(v), 0);
  const phones = Object.entries(list).filter(([id]) => /iOS/.test(id)).sort((a, b) => version(b[0]) - version(a[0])).flatMap(([, all]) => all).filter((d) => d.name.startsWith("iPhone"));
  return phones.find((d) => d.state === "Booted") ?? phones.find((d) => /^iPhone \d+$/.test(d.name)) ?? phones[0] ?? null;
}

export class LivePreview {
  private child: ChildProcess | null = null;
  private busy = false;
  private stopped = false;

  constructor(private work: string, private confirm: (game: Game, app: string) => Promise<boolean>) {}

  async available(): Promise<{ ok: boolean; reason: string }> {
    if (process.platform !== "darwin") return { ok: false, reason: "Live preview uses the iPhone Simulator, which only runs on a Mac." };
    const { code } = await this.run("xcodebuild", ["-version"], { timeoutMs: 20_000 });
    return code === 0 ? { ok: true, reason: "" } : { ok: false, reason: "Live preview needs Xcode. Install it from the App Store, open it once, then come back." };
  }

  private run(name: string, args: string[], o: RunOptions = {}) {
    return runTool(tool(name), args, { ...o, started: (c) => { this.child = c; if (this.stopped) stopTool(c); } });
  }

  stop(): void {
    this.stopped = true;
    stopTool(this.child);
  }

  async start(id: string, game: Game, say: (line: string) => void): Promise<StepResult & { cancelled?: boolean }> {
    if (this.busy) return { ok: false, message: "Live preview is already starting." };
    this.busy = true;
    this.stopped = false;
    try {
      const done = await this.go(id, game, say);
      return this.stopped ? { ok: false, cancelled: true, message: "Stopped." } : done;
    } catch (err) {
      return { ok: false, message: `Live preview stopped: ${(err as Error).message}` };
    } finally {
      this.busy = false;
      this.child = null;
    }
  }

  private async go(id: string, { root, art }: Game, say: (line: string) => void): Promise<StepResult & { cancelled?: boolean }> {
    if (!art) return { ok: false, message: "Connect your game first." };
    const can = await this.available();
    if (!can.ok) return { ok: false, message: can.reason };
    const xcode = findXcode(root);
    if (!xcode) return { ok: false, message: "Atelier couldn't find an Xcode project in this game." };
    const app = path.basename(xcode.file).replace(/\.xc\w+$/, "");
    if (!(await this.confirm({ root, art }, app))) return { ok: false, cancelled: true, message: "" };

    say("Getting the game ready");
    const listed = await this.run("xcodebuild", ["-list", "-json", xcode.flag, xcode.file], { cwd: root, timeoutMs: 5 * 60_000 });
    const found = JSON.parse(listed.out.slice(listed.out.indexOf("{")) || "{}") as Record<string, { schemes?: string[] }>;
    const scheme = pickScheme((found.project ?? found.workspace)?.schemes ?? [], app);
    if (!scheme) return { ok: false, message: "Xcode didn't list anything to run in this game. Open it in Xcode once, then try again." };

    say("Choosing a Simulator");
    const sims = await this.run("xcrun", ["simctl", "list", "devices", "available", "-j"], { timeoutMs: 60_000 });
    const device = pickDevice((JSON.parse(sims.out || "{}") as { devices?: Record<string, Device[]> }).devices ?? {});
    if (!device) return { ok: false, message: "There's no iPhone Simulator on this Mac. In Xcode, open Settings, then Components, and add iOS." };

    say(`Building ${scheme}. The first time takes a few minutes`);
    // Outside the game's folder, so nothing there changes.
    const dir = path.join(this.work, id.replace(/[^\w-]/g, "_"));
    mkdirSync(dir, { recursive: true });
    const built = await this.run("xcodebuild", [xcode.flag, xcode.file, "-scheme", scheme, "-configuration", "Debug", "-destination", `id=${device.udid}`, "-derivedDataPath", dir, "build"], { cwd: root, timeoutMs: 45 * 60_000 });
    if (built.code !== 0) {
      const log = path.join(dir, "build.log");
      writeFileSync(log, `${built.out}\n${built.err}`);
      const errors = [...new Set((built.out + built.err).split("\n").filter((l) => /error:/.test(l)).map((l) => l.replace(/^.*?error:\s*/, "")))].slice(0, 2);
      return { ok: false, message: `The game didn't build. ${errors.join(" ")}\nThe whole log is at ${log}` };
    }
    const products = path.join(dir, "Build/Products/Debug-iphonesimulator");
    const apps = existsSync(products) ? readdirSync(products).filter((n) => n.endsWith(".app")) : [];
    const made = apps.find((n) => n === `${scheme}.app`) ?? apps[0];
    if (!made) return { ok: false, message: "The game built, but there was no app to run." };
    const bundle = (await this.run("plutil", ["-extract", "CFBundleIdentifier", "raw", path.join(products, made, "Info.plist")])).out.trim();

    say(`Opening it on ${device.name}`);
    if (device.state !== "Booted") await this.run("xcrun", ["simctl", "boot", device.udid], { timeoutMs: 180_000 });
    await this.run("open", ["-a", "Simulator"], { timeoutMs: 30_000 });
    await this.run("xcrun", ["simctl", "bootstatus", device.udid], { timeoutMs: 180_000 });
    const installed = await this.run("xcrun", ["simctl", "install", device.udid, path.join(products, made)], { timeoutMs: 180_000 });
    if (installed.code !== 0) return { ok: false, message: "The Simulator didn't accept the game. Close the Simulator and try again." };
    const ran = await this.run("xcrun", ["simctl", "launch", "--terminate-running-process", device.udid, bundle], { timeoutMs: 60_000, env: { SIMCTL_CHILD_ATELIER_ART_PATH: path.join(art, ART_JSON_FILE) } });
    return ran.code === 0 ? { ok: true, message: `${scheme} is running on ${device.name}.` } : { ok: false, message: "The game is installed, but it didn't start. Tap its icon in the Simulator to see why." };
  }
}
