import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { chore, original, replacement } from "./shop.mjs";

// Exercise the published stdio interface. The demo always runs locally.
export async function withClient(work) {
  const client = new Client({ name: "chore-demo", version: "0.1.0" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL("../src/server.mjs", import.meta.url))],
    env: {
      LOOP_DB: ":memory:", BROWSER_BACKEND: "local",
      BROWSER_CHANNEL: process.env.BROWSER_CHANNEL || "",
      ...(process.env.PLAYWRIGHT_BROWSERS_PATH
        ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH } : {}),
    },
  });
  await client.connect(transport);
  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new Error(`${name} failed: ${result.content[0].text}`);
    return JSON.parse(result.content[0].text);
  }
  try {
    return await work(call, client);
  } finally {
    try { await call("browser_close"); } finally { await client.close(); }
  }
}

export async function learn(call) {
  await call("browser_open");
  await call("browser_act", { step: original });
  return call("browser_action_learn", { recipe: chore });
}

export async function attempt(call, trial = false, version = "changed") {
  await call("browser_open", { version });
  return call("browser_action_run", { name: chore.name, trial });
}

export async function repair(call, run) {
  await call("browser_act", { step: replacement });
  return call("browser_action_continue", { run, replacement });
}
