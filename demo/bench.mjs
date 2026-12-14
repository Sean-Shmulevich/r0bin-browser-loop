import { bindBrowser } from "./adapter.mjs";
import assert from "node:assert/strict";
import { withClient, learn, attempt, repair } from "./client.mjs";

// Adapter for a fresh-context, first-try task. Score each run only once.
export async function score(start, revision, count = 10) {
  const ids = new Set();
  let hits = 0;
  for (let i = 0; i < count; i++) {
    const result = await start();
    assert.equal(result.revision, revision);
    assert.equal(result.method, "browser");
    assert(!ids.has(result.run));
    ids.add(result.run);
    if (result.status === "done") hits++;
  }
  return { revision, hits, attempts: count, percent: 100 * hits / count };
}

if (import.meta.main) await withClient(async (_, client) => {
  const adapter = await bindBrowser(client);
  const call = (name, args) => adapter.call(name.replace(/^browser_/, "browser__"), args);
  await learn(call);
  const before = await score(() => attempt(call), 1);
  const paused = await attempt(call);
  assert.equal((await repair(call, paused.run)).gate, "probation");
  await attempt(call, true);
  assert.equal((await attempt(call, true)).gate, "promoted");
  const after = await score(() => attempt(call), 2);
  console.log(JSON.stringify({ backend: adapter.browser_backend, before, after, percentagePointChange: after.percent - before.percent }, null, 2));
});
