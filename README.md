# r0bin browser loop

**Teach a browser chore once. When the site changes, show it the one step that moved.**

This repository contains one standalone [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) plugin from **r0bin**, a plugin manager where personal and agent capabilities ship as MCP plugins.

> Most people put MCP inside the harness. r0bin puts the harness inside MCP.

A voice or agent host hears “Check my delivery.” The r0bin connector routes the tool call to this browser plugin. The plugin owns the browser session, saved recipes, verification and repair decisions. Another host can use the same tools over stdio without implementing that loop itself.

![A voice or agent host calls the r0bin connector, which routes to personal, browser and agent MCP plugins. This repository contains the browser plugin.](docs/diagrams/r0bin-system.png)

[Edit in Excalidraw](docs/diagrams/r0bin-system.excalidraw) · [SVG](docs/diagrams/r0bin-system.svg) · [PNG](docs/diagrams/r0bin-system.png)

**Status · Partly functional.** The local demo runs end to end. The public server works independently of the connector. Use synthetic data only. [See limitations](#honest-status).

## Quick start

Use **Node.js 26.10.0** and npm. If you use nvm, run `nvm install` from the repository root to select the version in [.nvmrc](.nvmrc). The lockfile pins the dependency tree.

```sh
npm ci
npx playwright install chromium
npm test
npm run demo
npm run bench
```

No cloud account, model, r0bin installation or environment variables are needed. With Chrome already installed, skip the download and set `BROWSER_CHANNEL=chrome` for the demo and benchmark.

On minimal Linux installations, Chromium may also need system libraries. Playwright can install them with `npx playwright install --with-deps chromium` on supported distributions. Run the browser as a regular user with Chromium sandbox support.

The demo launches a real MCP client and server, local Chromium and a synthetic shop. A scripted client teaches the browser to follow **View delivery**. The shop renames it **Review delivery**. The first replay pauses. The client demonstrates the new link, and the plugin checks the outcome in the same session. Watch for **Verified revision 2 without help**. The last visible control is **Submit**. The demo leaves it untouched.

## What improves?

The plugin changes a **versioned recipe**. The model can suggest a fix, but only an observed action that still satisfies the original expectation can become a candidate. A lesson alone cannot change what runs next.

![Learn a recipe, replay it, pause on drift, demonstrate a correction and verify the remaining steps.](docs/diagrams/core-02-learning.svg)

1. **Learn.** Demonstrate a workflow, then save its steps, typed parameter names and expected results. Learning checks the final state on the current page.
2. **Run.** Replay the latest revision. Match each control by accessible role and exact name. Missing or ambiguous matches pause before input. An uncertain outcome after input ends the run as `indeterminate`. Inspect before retrying.
3. **Continue.** Demonstrate a replacement in the paused session. The plugin compares it with the successful live call, rechecks the original expectation and verifies the rest of the recipe.
4. **Reflect.** Save a short lesson for the site. The next agent can read it alongside available actions.

### The repair gate

![A verified correction goes through a fresh replay and two explicit trials before promotion.](docs/diagrams/self-improvement.svg)

On the synthetic shop, a **fresh dry run** checks the candidate from the original start. The delivery chore must reach exactly one visible Submit button. The fixture blocks button activation. The previous revision stays active through **two consecutive clean trials** selected with `trial: true`. A failed trial retires the candidate. On other sites the gate returns `held` and discards the change without automatic replay.

## Inside the plugin

![The standalone server selects Notte or local Chromium and saves recipes and lessons in SQLite.](docs/diagrams/core-01-browser.svg)

- **Browser selection.** In the default `auto` mode, [the provider](src/browser.mjs) probes Notte first when configured. Without a key, or if cloud startup fails, it uses local Chromium. A mid-task disconnect never triggers automatic replay.
- **Recipe store.** [SQLite](src/action-store.mjs) keeps immutable recipe revisions by site, lessons and login profiles. Stale writes fail. Pending repairs, probation candidates and the last 100 run summaries live in memory.
- **Login profiles.** [The simulator](src/login-profile.mjs) remembers ordered prompt labels. Reflect with `prompts` set to `["device_prompt", "sms_prompt"]`, then pass `observed` labels to `browser_actions`. The first matching branch suggests a notice. No match requests human help.
- **Phone approvals.** In the wider NAS harness, a person can review a sensitive action on their phone before execution. This standalone plugin has no phone bridge or approval enforcement. The repair gate checks recipe reliability and grants no permission to act.

## Run as an MCP server

After `npm ci`, run the following command to generate a standard stdio client entry with absolute paths to Node and the server. Paste the entry into your client’s `mcpServers` object. Keep the generated paths local.

```sh
npm run --silent mcp:config
```

The output has this shape. If configuring manually, replace both example paths. The client can start in any working directory.

```json
{
  "mcpServers": {
    "r0bin-browser-loop": {
      "command": "/path/to/node",
      "args": ["/path/to/r0bin-browser-loop/src/server.mjs"],
      "env": { "BROWSER_BACKEND": "local" }
    }
  }
}
```

Call `browser_open`, then `browser_live` to inspect the shop. Call `browser_close` to release the browser. Each process serializes calls for one session. The server waits for MCP messages on standard input. Startup errors go to standard error.

### Optional settings

The generated entry forces local Chromium. To enable cloud selection, use `auto` and supply the key privately through the client environment. For manual startup, `npm start` reads an optional `.env` in the working directory. [The example](.env.example) contains only defaults. Direct stdio launch reads the client environment. The demo and benchmark always use local browsing and disposable storage.

| Variable | Default and behavior |
| --- | --- |
| `BROWSER_BACKEND` | `auto` uses local Chromium when the key is absent or Notte startup fails. `local` skips the cloud. Explicit `notte` requires a key and disables fallback. |
| `NOTTE_API_KEY` | Optional except in forced cloud mode. Cloud sessions may incur charges and send browser activity to the provider. |
| `BROWSER_CHANNEL` | Leave blank for bundled Chromium. Supported channels are `chrome`, `chromium` and `msedge`. |
| `BROWSER_ORIGIN` | Defaults to the synthetic shop. Use only an exact HTTPS origin of a trusted, disposable test site without a trailing slash. |
| `LOOP_DB` | Defaults to `.r0bin-browser-loop/recipes.sqlite` under your home directory. Use an absolute path for a custom file or `:memory:` for a disposable run. |

**Storage recovery.** The server creates missing directories and the database. Startup checks SQLite integrity and recipe and profile data. If validation fails, it stops with a `LOOP_DB` diagnostic and preserves the file. Keep a copy, restore a known-good backup or point `LOOP_DB` at a fresh path. To reuse an earlier working-directory database, explicitly set `LOOP_DB` to that file.

## MCP tool reference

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

## What the benchmark measures

[The bench adapter](demo/adapter.mjs) probes a connected MCP client, exposes its browser tools under the `browser__` prefix and reports the selected backend. [The scorecard](demo/bench.mjs) scores ten fresh contexts on the changed shop before repair and ten after promotion. It counts each run once. Only first-try completions count as hits. Handoffs are misses. The separate repair, dry run and trials are excluded. This deterministic fixture tests control drift and recovery. It does not measure general web performance or run an external benchmark suite.

## Honest status

| Area | Current scope |
| --- | --- |
| Local demo | Verified on macOS with Playwright Chromium and installed Chrome. Other platforms remain untested. The scripted client supplies the fix. The synthetic benchmark measures one renamed link. |
| Cloud | Provider selection has mock coverage. Live Notte connectivity and third-party sites remain unverified. |
| Login and approval | Prompt simulation only. No sign-in, phone delivery, approval bridge or automated rollback. |
| Persistence | Corrupt data requires manual recovery. Pending repairs and trials disappear on restart. |
| Deployment | One session per process. No NAS isolation, streaming viewer or external tracing. |

Use disposable test sites only. Request filtering alone cannot isolate a browser from the network. A GET or click can have side effects. Keep real accounts and payments out of the demo. Labels, paths and lessons persist as supplied. Snapshots can include page data. Keep the database private.

[MIT license](LICENSE)
