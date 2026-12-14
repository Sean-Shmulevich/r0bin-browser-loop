import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { profile } from "./login-profile.mjs";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const cleanText = (max) => z.string().trim().min(1).max(max).regex(/^[^\p{C}]+$/u);
const secretName = /pass(word|code)?|secret|token|cookie|card|cvv|cvc|csc|cvn|otp|credential|pin$|api[_-]?key|authorization/i;
const secretText = /(?:bearer\s+\S+|(?:password|secret|token|api[_-]?key)\s*[:=]|\b(?:\d[ -]?){13,19}\b)/i;
export const publicText = (max) => cleanText(max).refine((s) => !secretText.test(s), "Credential-like data cannot be saved.");
export const name = z.string().regex(/^[a-z][a-z0-9_-]{1,47}$/);
const param = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).refine((key) => !secretName.test(key));
const path = publicText(240).refine((s) => /^\/(?!\/)[^\\?#%]*$/.test(s), "Use a plain same-site path.");
const control = z.object({
  role: z.enum(["button", "link", "heading", "textbox", "combobox", "checkbox", "searchbox"]),
  label: publicText(90), context: publicText(120).optional(),
}).strict();
const expectation = z.object({ path: path.optional(), visible: control.optional() }).strict()
  .refine((value) => value.path !== undefined || value.visible !== undefined, "Give an exact page path or visible control.");
const targeted = { target: control, expect: expectation };
export const recipeStep = z.discriminatedUnion("op", [
  z.object({ op: z.literal("navigate"), path, expect: expectation }).strict(),
  z.object({ op: z.literal("follow"), ...targeted }).strict(),
  z.object({ op: z.literal("click"), ...targeted }).strict(),
  z.object({ op: z.literal("fill"), parameter: param, ...targeted }).strict(),
  z.object({ op: z.literal("select"), parameter: param, ...targeted }).strict(),
  z.object({ op: z.literal("press"), key: z.enum(["Enter", "Escape", "ArrowDown", "ArrowUp", "Space"]), ...targeted }).strict(),
]);
export const recipe = z.object({
  name, label: publicText(90), parameters: z.record(param, z.enum(["text", "integer", "boolean"])),
  steps: z.array(recipeStep).min(1).max(20), expect: expectation,
}).strict().superRefine((value, ctx) => {
  if (Object.keys(value.parameters).length > 8) ctx.addIssue({ code: "custom", message: "At most eight parameters." });
  for (const step of value.steps) {
    if ("parameter" in step && !Object.hasOwn(value.parameters, step.parameter)) {
      ctx.addIssue({ code: "custom", message: "Every step parameter must be declared." });
    }
  }
});

export function checkParameters(spec, inputs) {
  if (Object.keys(spec).length !== Object.keys(inputs).length) throw new Error("Give exactly the named action parameters.");
  const values = {};
  for (const [key, type] of Object.entries(spec)) {
    if (!Object.hasOwn(inputs, key)) throw new Error("A named action parameter is missing.");
    const rule = type === "integer" ? z.number().int().safe() : type === "boolean" ? z.boolean() : publicText(64);
    const result = rule.safeParse(inputs[key]);
    if (!result.success) throw new Error("A named action parameter has the wrong type or contains credential-like data.");
    values[key] = result.data;
  }
  return values;
}

export class ActionStore {
  constructor(file) {
    try {
      if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      this.db = new DatabaseSync(file);
      this.db.exec("PRAGMA busy_timeout=4000");
      if (this.db.prepare("PRAGMA quick_check").get().quick_check !== "ok") {
        throw new Error("Integrity check failed.");
      }
      this.initialize();
      // Also check the JSON payloads. SQLite can be healthy with invalid rows.
      for (const row of this.db.prepare("SELECT name, recipe FROM recipes").iterate()) {
        if (recipe.parse(JSON.parse(row.recipe)).name !== row.name) throw new Error("Name mismatch.");
      }
      for (const row of this.db.prepare("SELECT prompts FROM login_profiles").iterate()) {
        profile.parse(JSON.parse(row.prompts));
      }
    } catch {
      this.db?.close();
      throw new Error("Cannot open LOOP_DB. Check permissions, locks and database integrity. Restore a backup or set LOOP_DB to a fresh path or :memory:.");
    }
  }

  initialize() {
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS recipes (
        owner TEXT NOT NULL, site TEXT NOT NULL, name TEXT NOT NULL, revision INTEGER NOT NULL,
        recipe TEXT NOT NULL, PRIMARY KEY(owner, site, name, revision)
      );
      CREATE TABLE IF NOT EXISTS reflections (
        run TEXT NOT NULL PRIMARY KEY, owner TEXT NOT NULL, site TEXT NOT NULL, name TEXT NOT NULL,
        outcome TEXT NOT NULL, method TEXT NOT NULL, lesson TEXT NOT NULL, at INTEGER NOT NULL
      );`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS login_profiles (
      owner TEXT, site TEXT, revision INTEGER, run TEXT, prompts TEXT,
      PRIMARY KEY(owner,site,revision)
    )`);
  }

  profile(owner, site) {
    const row = this.db.prepare("SELECT * FROM login_profiles WHERE owner=? AND site=? ORDER BY revision DESC LIMIT 1").get(owner, site);
    return row && { revision: row.revision, prompts: JSON.parse(row.prompts) };
  }

  remember(run, prompts) {
    this.db.prepare(`INSERT INTO login_profiles
      SELECT ?, ?, coalesce(max(revision),0)+1, ?, ? FROM login_profiles WHERE owner=? AND site=?`)
      .run(run.owner, run.site, run.id, JSON.stringify(prompts), run.owner, run.site);
  }

  find(owner, site, name) {
    const row = this.db.prepare("SELECT * FROM recipes WHERE owner=? AND site=? AND name=? ORDER BY revision DESC LIMIT 1").get(owner, site, name);
    return row ? { revision: row.revision, ...JSON.parse(row.recipe) } : undefined;
  }

  list(owner, site) {
    return this.db.prepare(`SELECT r.* FROM recipes r JOIN (
      SELECT name, max(revision) AS rev FROM recipes WHERE owner=? AND site=? GROUP BY name
    ) AS latest ON r.name=latest.name AND r.revision=latest.rev WHERE r.owner=? AND r.site=? ORDER BY r.name LIMIT 50`)
      .all(owner, site, owner, site).map((row) => {
        const spec = JSON.parse(row.recipe);
        return { name: row.name, label: spec.label, parameters: spec.parameters, revision: row.revision };
      });
  }

  save(owner, site, spec, after) {
    const revision = (after ?? 0) + 1;
    const parsed = recipe.parse(spec);
    const result = this.db.prepare(`INSERT INTO recipes (owner,site,name,revision,recipe)
      SELECT ?,?,?,?,? WHERE coalesce((SELECT max(revision) FROM recipes WHERE owner=? AND site=? AND name=?),0)=?
    `).run(owner, site, spec.name, revision, JSON.stringify(parsed), owner, site, spec.name, after ?? 0);
    if (!result.changes) throw new Error("This action changed since the run started. Review the latest revision.");
    return revision;
  }

  reflect(run, outcome, lesson) {
    this.db.prepare(`INSERT INTO reflections VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(run) DO UPDATE SET outcome=excluded.outcome,method=excluded.method,lesson=excluded.lesson,at=excluded.at`)
      .run(run.id, run.owner, run.site, run.name, outcome, run.method, lesson, Date.now());
  }

  notes(owner, site) {
    return this.db.prepare("SELECT name,outcome,method,lesson FROM reflections WHERE owner=? AND site=? ORDER BY at DESC LIMIT 5").all(owner, site);
  }
}
