import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { siteOrigin } from "./page.mjs";

export function readConfig(env) {
  const backend = env.BROWSER_BACKEND?.trim() || "auto";
  if (!["auto", "local", "notte"].includes(backend)) {
    throw new Error("BROWSER_BACKEND must be auto, local or notte.");
  }
  const key = backend === "local" ? undefined : env.NOTTE_API_KEY?.trim() || undefined;
  if (backend === "notte" && !key) {
    throw new Error("NOTTE_API_KEY is required for BROWSER_BACKEND=notte. Use auto or local without a key.");
  }
  const channel = env.BROWSER_CHANNEL?.trim() || undefined;
  if (channel && !["chrome", "chromium", "msedge"].includes(channel)) {
    throw new Error("BROWSER_CHANNEL must be chrome, chromium, msedge or empty for bundled Chromium.");
  }
  let site;
  try {
    site = siteOrigin(env.BROWSER_ORIGIN?.trim() || undefined);
  } catch {
    throw new Error("BROWSER_ORIGIN must be an exact HTTPS origin without a path or trailing slash.");
  }
  const db = env.LOOP_DB?.trim() || join(homedir(), ".r0bin-browser-loop", "recipes.sqlite");
  return { backend, key, channel, site, db: db === ":memory:" ? db : resolve(db) };
}
