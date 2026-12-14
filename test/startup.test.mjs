import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ActionStore } from "../src/action-store.mjs";
import { readConfig } from "../src/config.mjs";
import { openBrowser } from "../src/browser.mjs";
import { fixture, chore } from "../demo/shop.mjs";

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "browser-loop-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("an empty environment selects the fixture and local Chromium", async () => {
  const config = readConfig({});
  assert.equal(config.site, fixture);
  assert.equal(config.key, undefined);
  const result = await openBrowser({ ...config, local: async () => ({}), cloud: assert.fail });
  assert.equal(result.backend, "local");
  assert.match(result.reason, /NOTTE_API_KEY/);
  assert.equal(readConfig({ BROWSER_BACKEND: "local", NOTTE_API_KEY: "unused" }).key, undefined);
});

test("invalid settings identify the variable without echoing its value", () => {
  for (const setting of ["BROWSER_BACKEND", "BROWSER_CHANNEL", "BROWSER_ORIGIN"]) {
    assert.throws(() => readConfig({ [setting]: "unsupported" }),
      error => error.message.includes(setting) && !error.message.includes("unsupported"));
  }
  assert.throws(() => readConfig({ BROWSER_BACKEND: "notte" }), /NOTTE_API_KEY/);
});

test("browser startup errors explain how to install Chromium or select fallback", async () => {
  const fail = async () => { throw new Error("provider details"); };
  await assert.rejects(openBrowser({ local: fail }), /npx playwright install chromium/);
  await assert.rejects(openBrowser({ backend: "notte", key: "unused", cloud: fail, local: assert.fail }),
    /BROWSER_BACKEND=auto/);
});

test("the store creates missing parents and reopens its saved recipes", t => {
  const file = join(tempDir(t), "nested", "store.sqlite");
  const first = new ActionStore(file);
  first.save("stdio", fixture, chore);
  first.db.close();
  const second = new ActionStore(file);
  t.after(() => second.db.close());
  assert.equal(second.find("stdio", fixture, chore.name).revision, 1);
});

test("startup preserves a damaged database and keeps diagnostics off stdout", t => {
  const file = join(tempDir(t), "broken.sqlite");
  writeFileSync(file, "damaged");
  const script = fileURLToPath(new URL("../src/server.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script], {
    env: { LOOP_DB: file }, encoding: "utf8", timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /LOOP_DB.*backup/);
  assert.equal(readFileSync(file, "utf8"), "damaged");
});

test("startup rejects malformed recipe data in an otherwise valid database", t => {
  const file = join(tempDir(t), "store.sqlite");
  const store = new ActionStore(file);
  store.save("stdio", fixture, chore);
  store.db.exec("UPDATE recipes SET recipe='{}'");
  store.db.close();
  assert.throws(() => new ActionStore(file), /LOOP_DB/);
});

test("generated MCP config launches from a different working directory", async t => {
  const home = tempDir(t);
  const script = fileURLToPath(new URL("../src/client-config.mjs", import.meta.url));
  const { mcpServers } = JSON.parse(execFileSync(process.execPath, [script], { encoding: "utf8" }));
  const config = mcpServers["r0bin-browser-loop"];
  const client = new Client({ name: "standalone-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    ...config, cwd: home, env: { ...config.env, HOME: home, USERPROFILE: home },
  });
  t.after(() => client.close());
  await client.connect(transport);
  assert((await client.listTools()).tools.some(tool => tool.name === "browser_open"));
  assert(existsSync(join(home, ".r0bin-browser-loop", "recipes.sqlite")));
});
