import assert from "node:assert/strict";
import { withClient, learn, attempt, repair } from "./client.mjs";

await withClient(async call => {
  console.log("Learned", await learn(call));
  const { run } = await attempt(call);
  const pause = await call("browser_action_status", { run });
  assert.equal(pause.status, "needs_live_step");
  console.log("Paused before input", pause.intended.target.label);
  console.log((await call("browser_live")).untrusted);
  const fixed = await repair(call, run);
  assert.equal(fixed.gate, "probation");
  console.log("Fresh replay passed. Candidate on probation.");
  await call("browser_action_reflect", { run, lesson: "The delivery link now says Review delivery." });
  for (let n = 1; n <= 2; n++) console.log("Trial", n, (await attempt(call, true)).gate);
  const result = await attempt(call);
  assert.equal(result.revision, 2);
  assert.equal(result.status, "done");
  console.log("Verified revision", result.revision, "without help. Stopped before Submit.");
  console.log((await call("browser_live")).untrusted);
});
