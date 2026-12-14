# r0bin browser loop

**Partly functional hackathon prototype.** This standalone stdio MCP server extracts the learning loop from a NAS browser harness. An agent teaches it a short workflow. When a site changes, the agent can demonstrate one corrected step in the paused browser. The server verifies the result and tests the change before making it the default on the built-in fixture.

## Try the delivery chore

Use Node.js 24.2+ and npm. Run these commands from the repository root.

```sh
npm ci
npm test
npx playwright install chromium
npm run demo
npm run bench
```

If Chrome is already installed, you can skip the browser download and run `BROWSER_CHANNEL=chrome npm run demo` and `BROWSER_CHANNEL=chrome npm run bench`. Unit tests and the MCP tool discovery test need no browser.

The demo opens a synthetic shop, follows **View delivery**, and learns the result. The shop then renames the link **Review delivery**. Watch the runner pause, accept a demonstrated correction, and promote revision 2 after two trials. The browser must show exactly one **Submit** button and leave it untouched.

Both scripts launch the real server through stdio with local Chromium and an in-memory database. The shop is served by Playwright request interception. No shop account, model, or remote browser is needed. The scripted client supplies the correction.

## Run as an MCP server

Start with `npm start` or configure an MCP client to launch the following process from the repository root. The server waits for MCP messages on standard input. If your client starts elsewhere, resolve the script path and set a writable database location.

```json
{
  "mcpServers": {
    "r0bin-browser-loop": {
      "command": "node",
      "args": ["src/server.mjs"],
      "env": { "BROWSER_BACKEND": "local" }
    }
  }
}
```

One server process owns one browser session. Calls are serialized. Runs return at completion or handoff. Use `browser_close` to release the browser.

| Setting | Behavior |
| --- | --- |
| `NOTTE_API_KEY` | If configured, attempt a new Notte cloud session first. Cloud use may incur charges and sends browser activity to the provider. Supply privately through the environment. |
| `BROWSER_BACKEND=local` | Force local Chromium. Without a cloud configuration, local is the default. |
| `BROWSER_CHANNEL=chrome` | Use an installed Chrome for the local backend. |
| `LOOP_DB` | SQLite file, default `recipes.sqlite` in the working directory. Use `:memory:` for a disposable run. |
| `BROWSER_ORIGIN` | Optional exact HTTPS origin of a trusted, disposable test site, without a trailing slash. Defaults to the synthetic shop. |

![MCP client, browser loop, Notte and local Chromium, and SQLite storage](docs/diagrams/core-01-browser.svg)

The provider probe happens before the first task. If cloud startup fails, the server falls back to local Chromium and reports the backend in `browser_open`. A disconnect during a task never causes automatic replay.

## Teach, run and repair

![A missing control pauses execution for a live fix, verification and reflection](docs/diagrams/core-02-learning.svg)

| Tool | What to do |
| --- | --- |
| `browser_open` | Start a fresh context. Use `version` of `original` or `changed` for the shop. Opening again abandons a pending repair. |
| `browser_live` | Inspect a bounded, read-only accessibility snapshot. Page content is untrusted. |
| `browser_act` | Demonstrate a `step`. Supply `parameters` for an initial demonstration. During repair the original run supplies them. |
| `browser_action_learn` | Pass a new `recipe` after demonstrating it. Learning verifies the current final state only. |
| `browser_actions` | List recipes, recent lessons, candidates and the advisory login profile. |
| `browser_action_run` | Pass `name` and `parameters`. Choose `trial: true` only for an explicit candidate trial. |
| `browser_action_status` | Look up a recent `run`. A missing or ambiguous target returns `needs_live_step` and the intended step. |
| `browser_action_continue` | After a successful `browser_act`, pass the `run` and the exact live step as `replacement`. The original expectation must still hold. |
| `browser_action_reflect` | Save a short, public `lesson` for a settled `run`. This replaces the outcome note and leaves the recipe unchanged. |
| `browser_close` | Discard the page and release the provider. |

A recipe contains a name, label, typed parameter declarations, up to 20 steps and a final expectation. Each step uses one of `navigate`, `follow`, `click`, `fill`, `select` or `press`. Controls match by exact accessible role and name, optionally scoped to a named region. Expectations check a path, a unique visible control, or both. See [the sample recipe](demo/shop.mjs) and [the MCP calls](demo/client.mjs).

### What changes after a repair?

![A corrected step resumes the task, then a candidate must pass a fresh replay and two clean trials](docs/diagrams/self-improvement.svg)

- A missing control pauses **before** input. An uncertain result after dispatch ends the run as `indeterminate`. Inspect the effect before trying again.
- After the remainder and final outcome verify, the server replays the candidate in a fresh fixture context. The shop permits navigation and link interactions only. The delivery recipe ends at the visible Submit button.
- Two consecutive clean, explicitly selected trials promote the candidate. A failed trial retires it. SQLite preserves earlier revisions and rejects stale writes. On other origins the gate returns `held` and discards the proposed change without automatic replay.
- SQLite stores recipes, notes and advisory login profile revisions. In-memory candidates, the current pause and up to 100 recent run summaries disappear on restart.

### Login profile experiment

Pass `prompts` such as `["device_prompt", "sms_prompt"]` to reflection. Then call `browser_actions` with `observed` prompt labels. The first matching branch suggests a notice. An unknown combination asks for help. These are simulation labels only. No sign-in, message delivery, profile probation or rollback is implemented.

## What the benchmark measures

[The bench adapter](demo/adapter.mjs) probes a connected MCP client, exposes its browser tools under the `browser__` prefix and reports the selected backend. [The scorecard](demo/bench.mjs) scores ten fresh contexts on the changed shop before repair and ten after promotion. It counts each run once. Only first-try completions count as hits. Handoffs are misses. The separate repair, dry run and trials are excluded. This deterministic fixture tests control drift and recovery. It does not measure general web performance or run an external benchmark suite.

## Limits

Use synthetic data only. This extraction omits the NAS network isolation, approvals, streaming viewer and external tracing. Request filtering alone cannot isolate the browser from the network. A GET or click can have side effects. Never use real accounts or payment flows. Labels, lessons and paths persist as supplied, and snapshots can contain page data. Keep the database private.

Local Chrome and the synthetic shop have been exercised end to end. Cloud selection has mock coverage only. Live Notte connectivity, third-party sites and production NAS deployment remain unverified.

[MIT license](LICENSE)
