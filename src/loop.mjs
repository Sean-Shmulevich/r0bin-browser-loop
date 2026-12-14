import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { checkParameters, recipe } from "./action-store.mjs";
import { suggest } from "./login-profile.mjs";
import { fixture } from "../demo/shop.mjs";

const owner = "stdio";

export class Loop {
  runs = new Map();
  candidates = new Map();

  constructor(store, site, open) {
    Object.assign(this, { store, site, open });
  }

  async reset(version) {
    await this.close();
    this.view = await this.open(version, "/");
    return this.view.snapshot();
  }

  async close() {
    if (this.pending) this.end(this.pending, "abandoned");
    await this.view?.close().catch(() => {});
    this.view = undefined;
  }

  catalog(observed = []) {
    const login_profile = this.store.profile(owner, this.site);
    return {
      actions: this.store.list(owner, this.site),
      recent_lessons: this.store.notes(owner, this.site),
      candidates: [...this.candidates].map(([name, c]) => ({ name, base: c.base, passes: c.passes })),
      login_profile, notice: observed.length ? suggest(login_profile, observed) : undefined,
    };
  }

  async learn(spec) {
    if (this.pending || !await this.view.matches(spec.expect)) throw new Error("Unverified outcome.");
    return { name: spec.name, revision: this.store.save(owner, this.site, spec) };
  }

  async act(step, inputs) {
    const run = this.pending;
    if (run) {
      // Bind evidence to this pause and the original run's typed inputs.
      run.evidence = undefined;
      if (Object.keys(inputs).length || !isDeepStrictEqual(step.expect, run.spec.steps[run.index].expect)) {
        throw new Error("Keep the original expectation and inputs.");
      }
      recipe.parse({ ...run.spec, steps: [step] });
    } else if (step.parameter && !Object.hasOwn(inputs, step.parameter)) {
      throw new Error("Missing parameter.");
    }
    try {
      if (!await this.view.perform(step, run?.params ?? inputs)) return { status: "target_missing_or_ambiguous" };
      if (!await this.view.matches(step.expect)) throw new Error("Unverified effect.");
      if (run) run.evidence = step;
      return { status: "verified" };
    } catch {
      if (run) return this.end(run, "indeterminate");
      return { status: "indeterminate" };
    }
  }

  async start(name, inputs, trial = false) {
    if (this.pending) throw new Error("Resolve or close the paused run.");
    const saved = this.store.find(owner, this.site, name);
    if (!saved) throw new Error("Unknown recipe.");
    const { revision, ...spec } = saved;
    const candidate = trial && this.candidates.get(name);
    const start = this.view.path();
    if (trial && (!candidate || candidate.base !== revision || candidate.start !== start)) {
      throw new Error("No eligible candidate.");
    }
    const run = {
      owner, site: this.site, id: randomUUID(), name, revision, start, index: 0,
      spec: candidate ? candidate.spec : spec, params: checkParameters(spec.parameters, inputs),
      method: trial ? "trial" : "browser",
    };
    return this.drive(run);
  }

  async drive(run) {
    try {
      for (; run.index < run.spec.steps.length; run.index++) {
        const step = run.spec.steps[run.index];
        if (!await this.view.perform(step, run.params)) {
          if (run.method === "trial") return this.end(run, "trial_failed");
          this.pending = run;
          return this.record(run, "needs_live_step", { intended: step, reason: "target_missing_or_ambiguous" });
        }
        if (!await this.view.matches(step.expect)) return this.end(run, "indeterminate");
      }
      if (!await this.view.matches(run.spec.expect)) return this.end(run, "indeterminate");
    } catch {
      return this.end(run, "indeterminate");
    }
    return this.end(run, "done", await this.gate(run));
  }

  async resume(id, replacement) {
    const run = this.pending;
    if (!run || id !== run.id || !isDeepStrictEqual(run.evidence, replacement)) {
      throw new Error("Live evidence required.");
    }
    if (!await this.view.matches(run.spec.steps[run.index].expect).catch(() => false)) {
      return this.end(run, "indeterminate");
    }
    run.spec.steps[run.index++] = replacement;
    run.method = "live";
    run.evidence = undefined;
    this.pending = undefined;
    return this.drive(run);
  }

  async gate(run) {
    if (run.method === "browser") return;
    if (run.method === "trial") {
      const candidate = this.candidates.get(run.name);
      if (++candidate.passes < 2) return "one_pass";
      this.candidates.delete(run.name);
      try {
        run.promoted = this.store.save(owner, this.site, run.spec, run.revision);
        return "promoted";
      } catch {
        return "save_failed";
      }
    }
    // Only the in-process fixture has a known read-only boundary. Never
    // automatically repeat a step on an operator-supplied site.
    if (this.site !== fixture) return "held";
    this.candidates.delete(run.name);
    let dry;
    try {
      dry = await this.open(this.view.version, run.start);
      for (const step of run.spec.steps) {
        if (!await dry.perform(step, run.params) || !await dry.matches(step.expect)) return "held";
      }
      if (!await dry.matches(run.spec.expect)) return "held";
      this.candidates.set(run.name, { spec: run.spec, base: run.revision, start: run.start, passes: 0 });
      return "probation";
    } catch {
      return "held";
    } finally {
      await dry?.close().catch(() => {});
    }
  }

  record(run, status, extra = {}) {
    const result = { run: run.id, name: run.name, status, method: run.method,
      step: Math.min(run.index + 1, run.spec.steps.length), revision: run.revision, ...extra };
    this.runs.set(run.id, result);
    if (this.runs.size > 100) this.runs.delete(this.runs.keys().next().value);
    this.store.reflect(run, status, extra.gate ?? status);
    return result;
  }

  end(run, status, gate) {
    if (run.method === "trial" && status !== "done") {
      this.candidates.delete(run.name);
      gate = "retired";
    }
    this.pending = undefined;
    return this.record(run, status, { gate, promoted: run.promoted });
  }

  status(id) {
    const result = this.runs.get(id);
    if (!result) throw new Error("Unknown run.");
    return result;
  }

  reflect(id, lesson, prompts) {
    const result = this.status(id);
    if (result.status === "needs_live_step") throw new Error("Run still active.");
    const run = { ...result, id, owner, site: this.site };
    this.store.reflect(run, result.status, lesson);
    if (prompts) this.store.remember(run, prompts);
    return { reflection: "saved" };
  }
}
