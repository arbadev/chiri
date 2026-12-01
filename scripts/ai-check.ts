import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import { loadEnvFile } from "node:process";
import { parseArgs } from "node:util";
import { Effect, Result } from "effect";

function containsCredential(text: string) {
  return [process.env.ANTHROPIC_API_KEY?.trim(), process.env.OPENROUTER_API_KEY?.trim(), process.env.ANTHROPIC_WORKSPACE_ID]
    .some(value => value && text.includes(value));
}

function modelLabel(provider: string, model: unknown) {
  if (provider === "fake") return "deterministic-fake";
  const id = provider === "openrouter" ? /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?::[a-z0-9-]+)?$/i :
    /^claude-(?:[a-z]+-)?(?:preview|\d+(?:-\d+)*(?:-[a-z]+)?(?:-\d+)?)$/;
  if (typeof model !== "string" || model.length > 200 || !id.test(model)) return "unavailable";
  // Even a slug-shaped field must not echo a credential embedded by a broken provider.
  return containsCredential(model) ? "unavailable" : model;
}

async function main() {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  let flags;
  try {
    flags = parseArgs({ options: { status: { type: "boolean" }, "allow-fake": { type: "boolean" },
      only: { type: "string", multiple: true }, show: { type: "boolean" } } }).values;
  } catch {
    console.error("Supported flags: --status, --allow-fake, --only <fixture>, --show.");
    return 1;
  }
  if (flags.status) {
    for (const key of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) {
      console.log(`${key}: ${process.env[key]?.trim() ? "set" : "missing"}`);
    }
    console.log(`ANTHROPIC_WORKSPACE_ID: ${process.env.ANTHROPIC_WORKSPACE_ID ? "set" : "missing"}`);
    return 0;
  }
  const provider = process.env.SUGGESTION_PROVIDER ?? "fake";
  if (provider !== "fake" && provider !== "claude" && provider !== "openrouter") {
    console.error("Expected provider fake, claude or openrouter.");
    return 1;
  }
  if (provider === "fake" && !flags["allow-fake"]) {
    console.error("Fake provider selected. Pass --allow-fake to evaluate it.");
    return 1;
  }

  // Node 24 strips types but, unlike the app bundler, requires extensions for local TS imports.
  registerHooks({ resolve(specifier, context, next) {
    const local = context.parentURL?.endsWith(".ts") && specifier.startsWith(".") && !extname(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  } });
  const { checkDraft } = await import("../tests/fixtures/ai/check-draft");
  const { decodeDraft } = await import("../src/adapters/outbound/suggestion/draft");
  const { callClaude } = await import("../src/adapters/outbound/suggestion/claude");
  const { callOpenRouter } = await import("../src/adapters/outbound/suggestion/openrouter");
  const call: typeof callOpenRouter = provider === "openrouter" ? callOpenRouter : callClaude;
  const { fakeSuggestionGenerator } = await import("../src/adapters/outbound/suggestion/fake");
  const dir = new URL("../tests/fixtures/ai/", import.meta.url);
  const defaults = readdirSync(dir).filter(file => file.endsWith(".json")).map(file => file.slice(0, -5)).sort();
  const names = [...defaults, "near-limit"];
  const selected = flags.only ?? defaults;
  if (flags.only && (selected.length !== 1 || !names.includes(selected[0]!))) {
    console.error(`Expected --only with one fixture name: ${names.join(", ")}.`);
    return 1;
  }
  let exitCode = 0;
  for (const name of selected) {
    const fixture = name === "near-limit" ? (await import("../tests/fixtures/ai/near-limit")).nearLimit : JSON.parse(readFileSync(new URL(`${name}.json`, dir), "utf8"));
    let withheld = false;
    // Inspect the original rationale only after strict decoding; clipping must not reveal a credential prefix.
    const forDisplay: typeof decodeDraft = text => decodeDraft(text).pipe(Effect.map(draft => {
      withheld = containsCredential(JSON.parse(text).rationale);
      return draft;
    }));
    const { draft, model, usage } = provider !== "fake" ? await Effect.runPromise(call(fixture.request, undefined, flags.show ? forDisplay : undefined).pipe(
      Effect.catch(error => Effect.succeed({ draft: Result.fail(error), model: undefined, usage: null })),
    )) : {
      draft: await Effect.runPromise(Effect.result(fakeSuggestionGenerator.generate(fixture.request))),
      model: "deterministic-fake", usage: { input_tokens: 0, output_tokens: 0 },
    };
    const failures = draft._tag === "Failure" ? [draft.failure._tag] : checkDraft(fixture, draft.success);
    let shown: string | undefined;
    if (flags.show && draft._tag === "Success" && !failures.includes("schema")) {
      const { replacement, rationale } = draft.success;
      const json = JSON.stringify({ replacement, rationale });
      if (withheld || [replacement, rationale, json].some(containsCredential)) failures.push("draft-withheld");
      else shown = json;
    }
    const label = modelLabel(provider, model);
    console.log(`${name} ${failures.length ? "FAIL" : "PASS"} provider=${provider} model=${label}` +
      ` input_tokens=${usage?.input_tokens ?? "n/a"} output_tokens=${usage?.output_tokens ?? "n/a"}` +
      (failures.length ? ` (${failures.join(", ")})` : ""));
    if (shown !== undefined) console.log(shown);
    if (failures.length) exitCode = 1;
  }
  return exitCode;
}

process.exitCode = await main().catch(() => { console.error("Could not run the fixture check."); return 1; });
