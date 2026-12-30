/** Builds what the desktop app runs: the website as a small server, the agent server, and the shell. */
import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const dist = path.join(here, "dist");

if (!process.argv.includes("--shell-only")) {
  execFileSync(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "build"], { cwd: root, stdio: "inherit", env: { ...process.env, ATELIER_DESKTOP: "1" } });
  rmSync(dist, { recursive: true, force: true });
  cpSync(path.join(root, ".next-desktop/standalone"), path.join(dist, "web"), { recursive: true });
  cpSync(path.join(root, ".next-desktop/static"), path.join(dist, "web/.next-desktop/static"), { recursive: true });
  cpSync(path.join(root, "public"), path.join(dist, "web/public"), { recursive: true });
}
/** So the app can tell when GitHub has something newer. Empty outside a git folder: then it never offers an update. */
const commit = (() => { try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(); } catch { return ""; } })();
const node = { bundle: true, platform: "node", format: "cjs", target: "node22", logLevel: "warning" };
await build({ ...node, entryPoints: [path.join(here, "src/main.ts")], define: { __ATELIER_COMMIT__: JSON.stringify(commit) }, outfile: path.join(dist, "main.cjs"), external: ["electron"] });
await build({ ...node, entryPoints: [path.join(here, "src/preload.ts")], outfile: path.join(dist, "preload.cjs"), external: ["electron"] });
await build({ ...node, entryPoints: [path.join(root, "server/agent/index.ts")], outfile: path.join(dist, "agent.cjs") });
