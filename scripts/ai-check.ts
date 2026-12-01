import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import { loadEnvFile } from "node:process";
import { Effect, Result } from "effect";

async function main() {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  const args = process.argv.slice(2);
  if (args.includes("--status")) {
    for (const key of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) {
      console.log(`${key}: ${process.env[key]?.trim() ? "set" : "missing"}`);
    }
    return 0;
  }
  const provider = process.env.SUGGESTION_PROVIDER ?? "fake";
  if (args.some(arg => arg !== "--allow-fake") || (provider !== "fake" && provider !== "claude")) {
    console.error("Expected provider fake or claude; supported flags: --status, --allow-fake.");
    return 1;
  }
  if (provider === "fake" && !args.includes("--allow-fake")) {
    console.error("Fake provider selected. Pass --allow-fake to evaluate it.");
    return 1;
  }

  // Node 24 strips types but, unlike the app bundler, requires extensions for local TS imports.
  registerHooks({ resolve(specifier, context, next) {
    const local = context.parentURL?.endsWith(".ts") && specifier.startsWith(".") && !extname(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  } });
  const { checkDraft } = await import("../tests/fixtures/ai/check-draft");
  const { callClaude, defaultClaudeModel } = await import("../src/adapters/outbound/suggestion/claude");
  const { fakeSuggestionGenerator } = await import("../src/adapters/outbound/suggestion/fake");
  const dir = new URL("../tests/fixtures/ai/", import.meta.url);
  let exitCode = 0;
  for (const name of readdirSync(dir).filter(file => file.endsWith(".json")).sort()) {
    const fixture = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
    const { draft, model, usage } = provider === "claude" ? await Effect.runPromise(callClaude(fixture.request).pipe(
      Effect.catch(error => Effect.succeed({ draft: Result.fail(error), model: process.env.CLAUDE_MODEL ?? defaultClaudeModel, usage: null })),
    )) : {
      draft: await Effect.runPromise(Effect.result(fakeSuggestionGenerator.generate(fixture.request))),
      model: "deterministic-fake", usage: { input_tokens: 0, output_tokens: 0 },
    };
    const failures = draft._tag === "Failure" ? [draft.failure._tag] : checkDraft(fixture, draft.success);
    // Only print model identifiers, counts and fixed failure codes, never arbitrary provider text.
    const modelId = /^claude-(?:[a-z]+-)?(?:preview|\d+(?:-\d+)*(?:-[a-z]+)?(?:-\d+)?)$/;
    const label = provider === "fake" ? "deterministic-fake" : typeof model === "string" && modelId.test(model) ? model : "unavailable";
    console.log(`${name.slice(0, -5)} ${failures.length ? "FAIL" : "PASS"} provider=${provider} model=${label}` +
      ` input_tokens=${usage?.input_tokens ?? "n/a"} output_tokens=${usage?.output_tokens ?? "n/a"}` +
      (failures.length ? ` (${failures.join(", ")})` : ""));
    if (failures.length) exitCode = 1;
  }
  return exitCode;
}

process.exitCode = await main().catch(() => { console.error("Could not run the fixture check."); return 1; });
