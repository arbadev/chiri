import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { parseArgs } from "node:util";
import { Effect, Layer } from "effect";

function containsCredential(text: string) {
  return [process.env.ANTHROPIC_API_KEY?.trim(), process.env.OPENROUTER_API_KEY?.trim(), process.env.ANTHROPIC_WORKSPACE_ID]
    .some(value => value && text.includes(value));
}

const verdict = (codes: readonly string[]) => codes.length ? `fail(${codes.join(",")})` : "pass";
// A total of reported values; cases without one are counted, never added as 0.
function sum(values: ReadonlyArray<number | "unavailable">) {
  const known = values.filter(value => value !== "unavailable"), unavailable = values.length - known.length;
  const total = known.length ? Math.round(known.reduce((a, b) => a + b, 0) * 1e9) / 1e9 : "unavailable" as const;
  return { total, unavailable, text: known.length && unavailable ? `${total} (${unavailable} of ${values.length} cases unavailable)` : String(total) };
}

async function main() {
  let flags;
  try {
    flags = parseArgs({ options: { live: { type: "boolean" }, contract: { type: "boolean" }, only: { type: "string", multiple: true },
      show: { type: "boolean" }, out: { type: "string" }, status: { type: "boolean" } } }).values;
  } catch {
    console.error("Supported flags: --live, --contract, --only <fixture>, --show, --out <file>, --status.");
    return 1;
  }
  if ((flags.live || flags.status) && existsSync(".env.local")) loadEnvFile(".env.local");
  if (flags.status) {
    for (const key of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) {
      console.log(`${key}: ${process.env[key]?.trim() ? "set" : "missing"}`);
    }
    console.log(`ANTHROPIC_WORKSPACE_ID: ${process.env.ANTHROPIC_WORKSPACE_ID ? "set" : "missing"}`);
    return 0;
  }
  // Without --live the run is the deterministic fake, whatever the app is configured to use: nothing paid happens by accident.
  const provider = flags.live ? (process.env.SUGGESTION_PROVIDER ?? "").trim().toLowerCase() : "fake";
  if (flags.live && provider !== "claude" && provider !== "openrouter") {
    console.error("A --live run is paid and needs SUGGESTION_PROVIDER set to claude or openrouter.");
    return 1;
  }

  // Node 24 strips types but, unlike the app bundler, requires extensions for local TS imports.
  registerHooks({ resolve(specifier, context, next) {
    const local = context.parentURL?.endsWith(".ts") && specifier.startsWith(".") && !extname(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  } });
  const { checkDraft } = await import("../tests/fixtures/ai/check-draft");
  const { evaluateCase, scoreEval } = await import("../tests/fixtures/ai/evaluate");
  const { SuggestionGenerator } = await import("../src/application/ports/suggestion-generator");
  const { fakeSuggestionGenerator } = await import("../src/adapters/outbound/suggestion/fake");
  const { callClaude } = await import("../src/adapters/outbound/suggestion/claude");
  const { callOpenRouter } = await import("../src/adapters/outbound/suggestion/openrouter");
  const evalDir = new URL("../tests/fixtures/ai/eval/", import.meta.url), contractDir = new URL("../tests/fixtures/ai/", import.meta.url);
  const list = (dir: URL) => readdirSync(dir).filter(file => file.endsWith(".json")).map(file => file.slice(0, -5)).sort();
  const suites = { eval: list(evalDir), contract: list(contractDir) };
  const names = [...suites.eval, ...suites.contract, "near-limit"];
  if (flags.only && (flags.only.length !== 1 || !names.includes(flags.only[0]!))) {
    console.error(`Expected --only with one fixture name: ${names.join(", ")}.`);
    return 1;
  }
  const read = (name: string, dir = evalDir) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), "utf8"));
  // The demo has no rule for most commands: their cases need a real model, and a mock run names them instead of failing them.
  const needsModel = flags.live || flags.only || flags.contract ? [] : suites.eval.filter(name => read(name).needsModel);
  const selected = flags.only ?? (flags.contract ? suites.contract : suites.eval.filter(name => !needsModel.includes(name)));
  const suite = flags.only ? (suites.eval.includes(flags.only[0]!) ? "eval" : "contract") : flags.contract ? "contract" : "eval";

  let withheld = false;
  const forDisplay = (field: string) => withheld ||= containsCredential(field);
  const call = provider === "openrouter" ? callOpenRouter : callClaude;
  const generator: typeof SuggestionGenerator.Service = provider === "fake" ? fakeSuggestionGenerator
    : { generate: request => call(request, undefined, flags.show ? forDisplay : undefined) };
  const mode = flags.live ? "live" : "mock";
  console.log(flags.live
    ? `live: ${provider}, paid; each case below is one request`
    : "mock: deterministic fake, no network; tokens and cost are unavailable by design");

  const cases = [];
  for (const name of selected) {
    withheld = false;
    const isEval = suites.eval.includes(name);
    const fixture = name === "near-limit" ? (await import("../tests/fixtures/ai/near-limit")).nearLimit : read(name, isEval ? evalDir : contractDir);
    const run = await Effect.runPromise(evaluateCase(fixture.request).pipe(Effect.provide(Layer.succeed(SuggestionGenerator, generator))));
    const draft = withheld ? undefined : run.draft;
    const quality = draft && (isEval ? scoreEval(fixture, draft) : { structure: checkDraft(fixture, draft) });
    let shown: string | undefined;
    if (flags.show && draft) {
      const json = JSON.stringify(draft);
      if (containsCredential(json)) withheld = true;
      else shown = json;
    }
    const outcome = withheld ? "draft-withheld" : run.outcome;
    const pass = !withheld && quality !== undefined && !run.hard.length && Object.values(quality).every(codes => !codes.length);
    const model = containsCredential(run.usage.model) ? "unavailable" : run.usage.model;
    const { inputTokens, outputTokens, cost } = run.usage;
    const usd = cost === "unavailable" ? cost : `${cost.usd}(${cost.source})`;
    console.log(`${name} ${pass ? "PASS" : "FAIL"} provider=${provider} model=${model} outcome=${outcome}` +
      `${quality && !withheld ? ` ${Object.entries(quality).map(([dimension, codes]) => `${dimension}=${verdict(codes)}`).join(" ")}` : ""}` +
      ` hard=${verdict(run.hard)} input_tokens=${inputTokens} output_tokens=${outputTokens} cost_usd=${usd} latency_ms=${run.latencyMs}`);
    if (shown !== undefined && !withheld) console.log(shown);
    cases.push({ case: name, suite: isEval ? "eval" : "contract", pass, outcome, scope: run.scope, action: run.action,
      quality: withheld ? null : quality ?? null, hard: run.hard, usage: { ...run.usage, model }, latencyMs: run.latencyMs,
      ...(shown !== undefined && !withheld ? { draft: JSON.parse(shown) } : {}) });
  }

  if (needsModel.length) console.log(`need a real model, run with --live: ${needsModel.join(", ")}`);
  const passed = cases.filter(({ pass }) => pass).length;
  const totals = {
    inputTokens: sum(cases.map(({ usage }) => usage.inputTokens)), outputTokens: sum(cases.map(({ usage }) => usage.outputTokens)),
    costUsd: sum(cases.map(({ usage: { cost } }) => cost === "unavailable" ? cost : cost.usd)),
    latencyMs: { total: cases.reduce((total, { latencyMs }) => total + latencyMs, 0) },
  };
  const mean = cases.length ? Math.round(totals.latencyMs.total / cases.length) : 0;
  console.log(`${mode} sample size ${cases.length}: ${passed} passed, ${cases.length - passed} failed`);
  console.log(`total input_tokens=${totals.inputTokens.text} output_tokens=${totals.outputTokens.text} cost_usd=${totals.costUsd.text}`);
  // A handful of calls supports a mean, not a percentile.
  console.log(`latency_ms total=${totals.latencyMs.total} mean=${mean}`);
  console.log("human rubric: not scored (docs/eval-rubric.md)");
  const out = resolve(flags.out ?? join(tmpdir(), "chiri-eval", `${mode}-${provider}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ mode, provider, suite, sampleSize: cases.length,
    passed, failed: cases.length - passed, humanRubric: "not scored", cases,
    totals: { inputTokens: totals.inputTokens.total, outputTokens: totals.outputTokens.total, costUsd: totals.costUsd.total,
      unavailable: { inputTokens: totals.inputTokens.unavailable, outputTokens: totals.outputTokens.unavailable, costUsd: totals.costUsd.unavailable },
      latencyMs: { total: totals.latencyMs.total, mean } } }, null, 2)}\n`);
  console.log(`results: ${out}`);
  return passed === cases.length ? 0 : 1;
}

process.exitCode = await main().catch(() => { console.error("Could not run the evaluation."); return 1; });
