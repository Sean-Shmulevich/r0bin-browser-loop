import test from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../src/browser.mjs";
import { View } from "../src/page.mjs";
import { fixture } from "../demo/shop.mjs";
import { withClient } from "../demo/client.mjs";

test("cloud is probed first and local fallback occurs only during startup", async () => {
  const calls = [];
  const local = async () => { calls.push("local"); return {}; };
  const cloud = async () => ({
    browser: { newPage: async () => ({ close: async () => calls.push("probe") }) },
    release: async () => calls.push("release"),
  });
  assert.equal((await openBrowser({ cloud, local })).backend, "local");
  const key = "synthetic";
  assert.equal((await openBrowser({ key, cloud, local })).backend, "notte");
  const broken = async () => ({ ...await cloud(), browser: { newPage: async () => { throw Error(); } } });
  assert.equal((await openBrowser({ key, cloud: broken, local })).fallback, true);
  assert.deepEqual(calls, ["local", "probe", "release", "local"]);
});

test("ambiguous matches pause and the fixture never activates Submit", async () => {
  let count = 2;
  let dispatched = 0;
  const item = { count: async () => count, click: () => dispatched++, press: () => dispatched++ };
  const view = new View({ url: () => fixture, getByRole: () => ({ filter: () => item }) }, fixture);
  const target = { role: "button", label: "Submit" };
  assert.equal(await view.perform({ op: "click", target }), false);
  count = 1;
  await assert.rejects(view.perform({ op: "click", target }));
  await assert.rejects(view.perform({ op: "press", key: "Enter", target }));
  assert.equal(dispatched, 0);
});

test("stdio server publishes all six harness tools and a usable catalog", async () => {
  await withClient(async (call, client) => {
    const { tools } = await client.listTools();
    const names = tools.map(t => t.name);
    for (const name of ["learn", "run", "status", "continue", "reflect"]) {
      assert(names.includes("browser_action_" + name));
    }
    assert(names.includes("browser_live"));
    assert.deepEqual((await call("browser_actions")).actions, []);
  });
});
