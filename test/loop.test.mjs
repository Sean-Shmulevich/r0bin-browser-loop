import test from "node:test";
import assert from "node:assert/strict";
import { ActionStore, checkParameters, recipe } from "../src/action-store.mjs";
import { Loop } from "../src/loop.mjs";
import { profile } from "../src/login-profile.mjs";
import { chore, fixture, original, replacement } from "../demo/shop.mjs";

function setup(t, spec = chore, site = fixture) {
  const store = new ActionStore(":memory:");
  t.after(() => store.db.close());
  store.save("stdio", site, spec);
  const loop = new Loop(store, site, async (version, start) => {
    let path = start;
    return {
      version, path: () => path, snapshot: () => ({ path }), close: async () => {},
      matches: async expected => expected.path === path,
      async perform(step) {
        const link = version === "original" ? original : replacement;
        if (step.target.label !== link.target.label) return false;
        path = "/delivery";
        return true;
      },
    };
  });
  return loop;
}

async function start(loop, trial = false, version = "changed") {
  await loop.reset(version);
  return loop.start(chore.name, {}, trial);
}

async function stage(loop) {
  const pause = await start(loop);
  assert.equal(pause.status, "needs_live_step");
  assert.equal((await loop.act(replacement, {})).status, "verified");
  return loop.resume(pause.run, replacement);
}

test("recipes reject inline values, undeclared inputs and cross-site paths", () => {
  for (const step of [
    { ...original, value: "inline" },
    { ...original, op: "fill", parameter: "query" },
    { op: "navigate", path: "//other.example", expect: original.expect },
  ]) assert.throws(() => recipe.parse({ ...chore, steps: [step] }));
  assert.throws(() => checkParameters({ count: "integer" }, { count: "1" }));
  assert.throws(() => checkParameters({}, { extra: true }));
  assert.deepEqual(checkParameters({ count: "integer" }, { count: 2 }), { count: 2 });
});

test("SQLite rejects stale writers and scopes actions to owner and origin", t => {
  const { store } = setup(t);
  assert.equal(store.find("other", fixture, chore.name), undefined);
  assert.equal(store.find("stdio", "https://other.example", chore.name), undefined);
  assert.equal(store.save("stdio", fixture, chore, 1), 2);
  assert.throws(() => store.save("stdio", fixture, chore, 1));
  assert.equal(store.find("stdio", fixture, chore.name).revision, 2);
});

test("continue requires the same pause, exact live evidence and unchanged outcome", async t => {
  const loop = setup(t);
  const { run } = await start(loop);
  await assert.rejects(loop.resume(run, replacement));
  await assert.rejects(loop.act({ ...replacement, expect: { path: "/" } }, {}));
  assert.throws(() => loop.reflect(run, "Too early"));
  await loop.act(replacement, {});
  await assert.rejects(loop.resume(run, original));
  await assert.rejects(loop.resume("other", replacement));
  loop.view.matches = async () => false;
  assert.equal((await loop.resume(run, replacement)).status, "indeterminate");
  assert.deepEqual(loop.catalog().candidates, []);
});

test("a fresh context invalidates evidence and abandons the pause", async t => {
  const loop = setup(t);
  const { run } = await start(loop);
  await loop.act(replacement, {});
  await loop.reset("changed");
  await assert.rejects(loop.resume(run, replacement));
  assert.equal(loop.status(run).status, "abandoned");
});

test("a later failed check prevents staging even after a successful live step", async t => {
  const loop = setup(t, { ...chore, expect: { path: "/elsewhere" } });
  assert.equal((await stage(loop)).status, "indeterminate");
  assert.deepEqual(loop.catalog().candidates, []);
});

test("no automatic dry replay outside the synthetic shop", async t => {
  const loop = setup(t, chore, "https://other.example");
  assert.equal((await stage(loop)).gate, "held");
  assert.deepEqual(loop.catalog().candidates, []);
});

test("dry replay and two independent clean trials are required for promotion", async t => {
  const loop = setup(t);
  assert.equal((await stage(loop)).gate, "probation");
  assert.equal((await start(loop, true)).gate, "one_pass");
  assert.equal(loop.catalog().actions[0].revision, 1);
  assert.equal((await start(loop, true)).promoted, 2);
  const result = await start(loop);
  assert.equal(result.revision, 2);
  assert.equal(result.status, "done");
  assert.equal(result.method, "browser");
});

test("a failed trial retires the candidate without retrying", async t => {
  const loop = setup(t);
  await stage(loop);
  await start(loop, true);
  assert.equal((await start(loop, true, "original")).gate, "retired");
  await assert.rejects(start(loop, true));
  assert.equal((await start(loop, false, "original")).revision, 1);
});

test("reflection updates one note and versions only advisory prompt labels", async t => {
  const loop = setup(t);
  const { run } = await start(loop, false, "original");
  assert.throws(() => profile.parse(["free text"]));
  loop.reflect(run, "First observation", ["sms_prompt"]);
  loop.reflect(run, "Second observation", ["device_prompt", "sms_prompt"]);
  const catalog = loop.catalog(["sms_prompt", "device_prompt"]);
  assert.equal(catalog.notice, "confirm_on_device");
  assert.equal(catalog.recent_lessons.length, 1);
  assert.equal(catalog.recent_lessons[0].lesson, "Second observation");
  assert.equal(catalog.login_profile.revision, 2);
  assert.equal(catalog.actions[0].revision, 1);
  assert.equal(loop.catalog(["email_prompt"]).notice, "ask_for_help");
});

test("a dry replay failure holds the change even after successful continuation", async t => {
  const loop = setup(t);
  const pause = await start(loop);
  await loop.act(replacement, {});
  loop.open = async () => { throw new Error("Fresh page unavailable"); };
  assert.equal((await loop.resume(pause.run, replacement)).gate, "held");
  assert.deepEqual(loop.catalog().candidates, []);
});

test("a dispatch timeout ends the run without a second attempt", async t => {
  const loop = setup(t);
  await loop.reset("original");
  let attempts = 0;
  loop.view.perform = async () => { attempts++; throw new Error("Timeout"); };
  const result = await loop.start(chore.name, {});
  assert.equal(result.status, "indeterminate");
  assert.equal(attempts, 1);
  assert.equal(loop.pending, undefined);
});
