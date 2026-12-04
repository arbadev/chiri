import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";
import { rewrites } from "../../fixtures/ai/eval-rewrites";
import unchanged from "../../fixtures/ai/no-change.json";
import message from "../../fixtures/providers/claude/message.json";
import { cases } from "./fixture-cases";

const cwd = mkdtempSync(join(tmpdir(), "chiri-eval-"));
afterAll(() => rmSync(cwd, { recursive: true }));
const script = fileURLToPath(new URL("../../../scripts/eval.ts", import.meta.url));
const names = (dir: string) => readdirSync(new URL(dir, import.meta.url)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort();
const fixtures = names("../../fixtures/ai/"), evalFixtures = names("../../fixtures/ai/eval/");
// The commands the demo has no rule for: their cases need a real model (AI-6), and a mock run names them instead.
const needsModel = evalFixtures.filter(name => JSON.parse(readFileSync(new URL(`../../fixtures/ai/eval/${name}.json`, import.meta.url), "utf8")).needsModel);
const mockFixtures = evalFixtures.filter(name => !needsModel.includes(name));
const sentinel = "test-only-private-value";
const replies = JSON.stringify(Object.fromEntries(cases.map(({ fixture, good, rationale }) => [fixture.request.original, { replacement: good, rationale }])));

// No inherited environment, project env file, or unmocked fetch in these subprocesses; results land in the temporary folder.
function run(args: string[], env: Record<string, string>, preload = 'globalThis.fetch = () => { throw Error("unexpected fetch") }') {
  const result = spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, script, ...args],
    { cwd, env: { NODE_ENV: "test", TMPDIR: cwd, ...env }, encoding: "utf8", timeout: 20_000 });
  if (result.error) throw result.error;
  expect((result.stdout + result.stderr).includes(sentinel)).toBe(false);
  return result;
}
/** The case lines of a run, with its measured latencies masked. */
function caseLines(stdout: string) {
  const lines = stdout.trimEnd().split("\n");
  expect(lines.at(-5)).toMatch(/^(?:mock|live) sample size \d+: \d+ passed, \d+ failed$/);
  return lines.slice(1, -5).map(line => line.replace(/ latency_ms=\d+$/, " latency_ms=*"));
}
const results = (stdout: string) => JSON.parse(readFileSync(/^results: (.+)$/m.exec(stdout)![1]!, "utf8"));

test.each([{}, { ANTHROPIC_WORKSPACE_ID: " " }, { ANTHROPIC_WORKSPACE_ID: sentinel }])("status prints only setting presence, even with an unknown provider: %#", workspace => {
  const result = run(["--status"], { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: sentinel, ...workspace });
  expect(result.status).toBe(0);
  expect(result.stdout).toBe(`ANTHROPIC_API_KEY: set\nOPENROUTER_API_KEY: missing\nANTHROPIC_WORKSPACE_ID: ${workspace.ANTHROPIC_WORKSPACE_ID ? "set" : "missing"}\n`);
  expect(result.stderr).toBe("");
});

test("without --live every eval fixture the demo can answer runs on the labelled mock, with no network and no usage invented, even when a paid provider is configured", () => {
  expect(needsModel).toEqual(["bullets", "confident", "continue", "expand", "fix", "friendly", "outline", "plain", "summary", "translate"].map(id => `command-${id}`));
  for (const env of [{}, { SUGGESTION_PROVIDER: "claude", ANTHROPIC_API_KEY: sentinel }]) {
    const result = run([], env);
    expect(result.status).toBe(0);
    expect(result.stdout.split("\n", 1)[0]).toBe("mock: deterministic fake, no network; tokens and cost are unavailable by design");
    expect(caseLines(result.stdout)).toEqual([...mockFixtures.map(name => `${name} PASS provider=fake model=deterministic-fake outcome=${name === "spelling-only" ? "NoChangeSuggested" : "success"}` +
      " instruction=pass facts=pass markdown=pass hard=pass input_tokens=unavailable output_tokens=unavailable cost_usd=unavailable latency_ms=*"),
      `need a real model, run with --live: ${needsModel.join(", ")}`]);
    expect(result.stdout).toContain(`\nmock sample size ${mockFixtures.length}: ${mockFixtures.length} passed, 0 failed\n` +
      "total input_tokens=unavailable output_tokens=unavailable cost_usd=unavailable\n");
    expect(result.stdout).toMatch(/\nlatency_ms total=\d+ mean=\d+\nhuman rubric: not scored \(docs\/eval-rubric\.md\)\nresults: .+\n$/);
    expect(results(result.stdout)).toMatchObject({ mode: "mock", provider: "fake", suite: "eval", sampleSize: mockFixtures.length, passed: mockFixtures.length,
      humanRubric: "not scored", totals: { inputTokens: "unavailable", outputTokens: "unavailable", costUsd: "unavailable",
        unavailable: { inputTokens: mockFixtures.length, outputTokens: mockFixtures.length, costUsd: mockFixtures.length } } });
    expect(result.stderr).toBe("");
  }
});

test("a mock run never consults the owner's env file", () => {
  const result = run(["--only", "cursor-heading"], {}, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    const exists = fs.existsSync; fs.existsSync = path => { if (path === '.env.local') throw Error('unexpected env access'); return exists(path); };
    syncBuiltinESMExports(); globalThis.fetch = () => { throw Error('unexpected fetch') };`);
  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/^cursor-heading PASS /m);
});

test("the contract fixtures run on the mock too, and the fake fails the ones it cannot do", () => {
  const fake = run(["--contract"], {});
  const lines = caseLines(fake.stdout);
  expect(fake.status).toBe(lines.some(line => line.includes(" FAIL ")) ? 1 : 0);
  expect(lines.map(line => line.split(" ")[0])).toEqual(fixtures);
  expect(lines.every(line => line.includes("provider=fake model=deterministic-fake") && line.includes("input_tokens=unavailable output_tokens=unavailable cost_usd=unavailable"))).toBe(true);
  expect(fake.stdout).toMatch(/^shorten PASS /m);
  expect(fake.stdout).toMatch(/^no-change PASS /m);
});

test.each([{}, { SUGGESTION_PROVIDER: "fake" }, { SUGGESTION_PROVIDER: sentinel }])("--live refuses to run without a paid provider (%#)", env => {
  const result = run(["--live"], env);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("SUGGESTION_PROVIDER");
});

test("mocked OpenRouter reports the serving model, counts and fixture result without provider diagnostics", () => {
  const env = { OPENROUTER_API_KEY: sentinel, OPENROUTER_MODEL: "test/requested", SUGGESTION_PROVIDER: "openrouter" };
  const success = run(["--live", "--contract"], env, `globalThis.fetch = async (_, init) => {
    const { document } = JSON.parse(JSON.parse(init.body).messages[1].content);
    return Response.json({ model: "test/served-1.0", usage: { prompt_tokens: 24, completion_tokens: 8 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify((${replies})[document.target]) } }] });
  };`);
  expect(success.status).toBe(0);
  expect(caseLines(success.stdout)).toEqual(fixtures.map(name => `${name} PASS provider=openrouter model=test/served-1.0` +
    ` outcome=${name === "no-change" ? "NoChangeSuggested" : "success"} structure=pass hard=pass input_tokens=24 output_tokens=8 cost_usd=unavailable latency_ms=*`));
  const denied = run(["--live", "--contract"], { ...env, OPENROUTER_API_KEY: sentinel + " " }, `globalThis.fetch = async () => Response.json({ model: "test/${sentinel}",
    usage: { prompt_tokens: "${sentinel}", completion_tokens: 8 }, error: { code: 401, message: "Authorization: Bearer ${sentinel}" } });`);
  expect(denied.status).toBe(1);
  expect(caseLines(denied.stdout)).toEqual(fixtures.map(name =>
    `${name} FAIL provider=openrouter model=unavailable outcome=GeneratorMisconfigured hard=pass input_tokens=unavailable output_tokens=unavailable cost_usd=unavailable latency_ms=*`));
  expect(success.stderr + denied.stderr).toBe("");
});

const openRouterEnv = { SUGGESTION_PROVIDER: "openrouter", OPENROUTER_MODEL: "test/model", OPENROUTER_API_KEY: "mock-active-key" };
function completion(draft: unknown) {
  return `globalThis.fetch = async () => Response.json({ model: "test/served", diagnostic: "wire-only", usage: { prompt_tokens: 10, completion_tokens: 4 }, choices: [{ finish_reason: "stop", message: { content: ${JSON.stringify(JSON.stringify(draft))} } }] }, { headers: { "x-test": "wire-only" } });`;
}

test("--only spends one request on the named target; --show prints just its decoded draft on one line", () => {
  const draft = { replacement: "Follow the trail.\nBring water.", rationale: "Kept the directions." };
  const preload = completion(draft) + `const send = globalThis.fetch; let calls = 0;
    globalThis.fetch = async (url, init) => { calls++; const { document } = JSON.parse(JSON.parse(init.body).messages[1].content);
      if (document.target !== ${JSON.stringify(unchanged.request.original)}) throw Error("wrong fixture"); return send(url, init); };
    process.on('exit', () => { if (calls !== 1) process.exitCode = 2; });`;
  // A schema-valid but structurally wrong no-change response is exactly what the owner needs to see.
  const result = run(["--live", "--only", "no-change", "--show"], openRouterEnv, preload);
  expect(result.status).toBe(1);
  expect(caseLines(result.stdout)).toEqual([
    "no-change FAIL provider=openrouter model=test/served outcome=success structure=fail(expected-no-change) hard=pass input_tokens=10 output_tokens=4 cost_usd=unavailable latency_ms=*",
    JSON.stringify(draft),
  ]);
  expect(results(result.stdout).cases[0].draft).toEqual(draft);
  expect(result.stderr).toBe("");
});

test("the near-limit latency check is opt-in and issues one request with almost 20,000 target characters", () => {
  const result = run(["--live", "--only", "near-limit"], openRouterEnv, `let calls = 0; globalThis.fetch = async (_, init) => {
    calls++; const { document } = JSON.parse(JSON.parse(init.body).messages[1].content);
    if (document.target.length < 19000 || document.target.length > 20000) throw Error();
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ replacement: document.target, rationale: "Spelling is correct." }) } }] });
  }; process.on('exit', () => { if (calls !== 1) process.exitCode = 2; });`);
  expect(result.status).toBe(0);
  expect(caseLines(result.stdout)).toEqual([
    "near-limit PASS provider=openrouter model=unavailable outcome=NoChangeSuggested structure=pass hard=pass input_tokens=unavailable output_tokens=unavailable cost_usd=unavailable latency_ms=*"]);
});

test.each([["--only"], ["--only", "--show"], ["--only", "../no-change"], ["--only", "unknown"], ["--only", "shorten", "--only", "list"]])(
  "an invalid --only selection fails without HTTP (%#)", (...args) => {
    const result = run(["--live", ...args], openRouterEnv, 'globalThis.fetch = () => { console.log("unexpected request"); throw Error() }');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/fixture|--only/);
  },
);

test.each([
  ["replacement", "OPENROUTER_API_KEY"], ["rationale", "ANTHROPIC_API_KEY"], ["replacement", "ANTHROPIC_WORKSPACE_ID"],
])("--show withholds the entire draft if %s contains the configured %s", (field, key) => {
  const draft = { replacement: "Visible only if safe", rationale: "Keep this private too.", [field]: `prefix ${sentinel} suffix` };
  const result = run(["--live", "--show", "--only", "shorten"], { ...openRouterEnv, [key]: sentinel }, completion(draft));
  expect(result.status).toBe(1);
  expect(caseLines(result.stdout)).toEqual([
    "shorten FAIL provider=openrouter model=test/served outcome=draft-withheld hard=pass input_tokens=10 output_tokens=4 cost_usd=unavailable latency_ms=*"]);
  expect(result.stderr).toBe("");
});

test("--show withholds both fields if a rationale was clipped through a configured credential", () => {
  const rationale = "x".repeat(192) + " " + sentinel;
  const result = run(["--live", "--only", "shorten", "--show"], { ...openRouterEnv, ANTHROPIC_API_KEY: sentinel }, completion({ replacement: "Don't print this either.", rationale }));
  expect(result.status).toBe(1);
  expect(caseLines(result.stdout)).toEqual([
    "shorten FAIL provider=openrouter model=test/served outcome=draft-withheld hard=pass input_tokens=10 output_tokens=4 cost_usd=unavailable latency_ms=*"]);
  expect(result.stderr).toBe("");
});

test("--show never prints an invalid wire payload or diagnostics", () => {
  const result = run(["--live", "--only", "shorten", "--show"], openRouterEnv, completion({ replacement: "wire-only", unexpected: "wire-only" }));
  expect(result.status).toBe(1);
  expect(caseLines(result.stdout)).toEqual([
    "shorten FAIL provider=openrouter model=test/served outcome=InvalidGeneratorOutput hard=pass input_tokens=10 output_tokens=4 cost_usd=unavailable latency_ms=*"]);
  expect(result.stdout).not.toContain("wire-only");
  expect(result.stderr).toBe("");
});

test("no serving model or tokens are claimed when Claude returns an HTTP error", () => {
  const result = run(["--live", "--only", "shorten", "--show"], { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: "claude" },
    'globalThis.fetch = async () => Response.json({ type: "error", error: { type: "permission_error", message: "wire-only" } }, { status: 403 })');
  expect(result.status).toBe(1);
  expect(caseLines(result.stdout)).toEqual([
    "shorten FAIL provider=claude model=unavailable outcome=GeneratorMisconfigured hard=pass input_tokens=unavailable output_tokens=unavailable cost_usd=unavailable latency_ms=*"]);
  expect(result.stderr).toBe("");
});

test("mocked Messages runs every fixture, reports actual model, usage and estimated cost, and exits zero only on success", () => {
  const env = { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: "claude" };
  const success = run(["--live", "--contract"], env, `globalThis.fetch = async (_, init) => {
    const { document } = JSON.parse(JSON.parse(init.body).messages[0].content);
    return Response.json({ ...${JSON.stringify(message)}, model: "claude-sonnet-5-5", content: [{ type: "text", text: JSON.stringify((${replies})[document.target]) }] });
  };`);
  expect(success.status).toBe(0);
  expect(caseLines(success.stdout)).toEqual(fixtures.map(name => `${name} PASS provider=claude model=claude-sonnet-5-5` +
    ` outcome=${name === "no-change" ? "NoChangeSuggested" : "success"} structure=pass hard=pass input_tokens=137 output_tokens=21 cost_usd=0.000484(estimate) latency_ms=*`));
  const wrongDraft = run(["--live", "--contract"], env, `globalThis.fetch = async () => Response.json(${JSON.stringify({ ...message, model: "claude-mythos-preview" })})`);
  expect(wrongDraft.status).toBe(1);
  expect(wrongDraft.stdout).toMatch(/^list FAIL provider=claude model=claude-mythos-preview outcome=success structure=fail\(bullet-count\) .*cost_usd=unavailable latency_ms=\d+$/m);
  const refused = run(["--live", "--contract"], env, `globalThis.fetch = async () => Response.json({ ...${JSON.stringify(message)}, model: ${JSON.stringify(sentinel)}, stop_reason: "refusal" })`);
  expect(refused.status).toBe(1);
  expect(caseLines(refused.stdout)).toEqual(fixtures.map(name =>
    `${name} FAIL provider=claude model=unavailable outcome=GeneratorRefused hard=pass input_tokens=137 output_tokens=21 cost_usd=unavailable latency_ms=*`));
});

test("a paid eval run scores each case per dimension, totals what was reported and writes the results file it names", () => {
  const drafts = Object.fromEntries(evalFixtures.map(name => {
    const { request } = JSON.parse(readFileSync(new URL(`../../fixtures/ai/eval/${name}.json`, import.meta.url), "utf8"));
    // One lost fact fails its case whatever it cost.
    const replacement = name === "facts-dense" ? rewrites[name]!.replace("Dr. Ana Ruiz", "Ana Ruiz") : rewrites[name]!;
    return [JSON.stringify([request.original, request.instruction]), { replacement, rationale: name === "spelling-only" ? "Spelling is already correct." : "Cut the filler and kept the facts." }];
  }));
  const out = join(cwd, "live.json");
  const result = run(["--live", "--out", out], { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: "claude" }, `globalThis.fetch = async (_, init) => {
    const { document, instruction } = JSON.parse(JSON.parse(init.body).messages[0].content);
    return Response.json({ ...${JSON.stringify(message)}, content: [{ type: "text", text: JSON.stringify((${JSON.stringify(drafts)})[JSON.stringify([document.target, instruction])]) }] });
  };`);
  expect(result.status).toBe(1);
  expect(result.stdout.split("\n", 1)[0]).toBe("live: claude, paid; each case below is one request");
  expect(caseLines(result.stdout)).toEqual(evalFixtures.map(name => `${name} ${name === "facts-dense" ? "FAIL" : "PASS"} provider=claude model=claude-opus-5-5 outcome=${name === "spelling-only" ? "NoChangeSuggested" : "success"}` +
    ` instruction=pass facts=${name === "facts-dense" ? "fail(lost-fact)" : "pass"} markdown=pass hard=pass input_tokens=137 output_tokens=21 cost_usd=0.000968(estimate) latency_ms=*`));
  const n = evalFixtures.length;
  expect(result.stdout).toContain(`\nlive sample size ${n}: ${n - 1} passed, 1 failed\ntotal input_tokens=${137 * n} output_tokens=${21 * n} cost_usd=${968 * n / 1e6}\n`);
  expect(result.stdout).toContain(`\nresults: ${out}\n`);
  const written = JSON.parse(readFileSync(out, "utf8"));
  expect(written).toMatchObject({ mode: "live", provider: "claude", suite: "eval", sampleSize: n, passed: n - 1, failed: 1, humanRubric: "not scored",
    totals: { inputTokens: 137 * n, outputTokens: 21 * n, costUsd: 968 * n / 1e6, unavailable: { inputTokens: 0, outputTokens: 0, costUsd: 0 } } });
  expect(written.cases.find(({ case: name }: { case: string }) => name === "facts-dense")).toMatchObject({ pass: false, scope: "selection", action: "generate",
    quality: { instruction: [], facts: ["lost-fact"], markdown: [] }, hard: [], usage: { model: "claude-opus-5-5", inputTokens: 137, outputTokens: 21 } });
  expect(written.cases.every(({ draft }: { draft?: unknown }) => draft === undefined)).toBe(true);
});

test("--writing runs a passage's asks and chains, feeds each chain step the drafts before it, and fails tones that read alike", () => {
  // Tones differ from each other by one word here: too close for a passage of this length.
  const preload = `globalThis.fetch = async (_, init) => {
    const { document, instruction, history } = JSON.parse(JSON.parse(init.body).messages[1].content);
    const tone = ["/formal", "/friendly", "/confident", "/plain"].includes(instruction);
    const replacement = document.target + (tone ? \` Written as \${instruction.slice(1)} by the test.\` : \` Then \${instruction} after \${history.map(turn => turn.instruction).join(" > ") || "nothing"}.\`);
    return Response.json({ model: "test/served", usage: { prompt_tokens: 10, completion_tokens: 4 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ replacement, rationale: "Edited by the test." }) } }] });
  };`;
  const out = join(cwd, "writing.json");
  const result = run(["--live", "--writing", "--only", "trip", "--show", "--out", out], openRouterEnv, preload);
  expect(result.status).toBe(1);
  const lines = result.stdout.trimEnd().split("\n");
  const chain = lines.filter(line => line.startsWith("trip chain1 ")).map(line => line.split(" provider=")[0]!.replace(/ (?:PASS|FAIL)$/, ""));
  expect(chain).toEqual(["trip chain1 shorter", "trip chain1 more formal", "trip chain1 add an example"]);
  const last = lines[lines.findIndex(line => line.startsWith("trip chain1 add an example ")) + 1]!;
  expect(JSON.parse(last).replacement).toMatch(/ Then add an example after shorter > more formal\.$/);
  expect(lines).toContain("trip distinct FAIL min_words_apart=3 /formal~/friendly=2 /formal~/confident=2 /formal~/plain=2 /friendly~/confident=2 /friendly~/plain=2 /confident~/plain=2");
  expect(lines).toContain("distinct tones: 0 of 1 passages");
  const written = JSON.parse(readFileSync(out, "utf8"));
  expect(written).toMatchObject({ suite: "writing", sampleSize: 16, distinct: [{ passage: "trip", pass: false }] });
  expect(written.cases.every(({ suite }: { suite: string }) => suite === "writing")).toBe(true);
  expect(result.stderr).toBe("");
});

test("a chain step with no change leaves the earlier draft to refine, as the editor does", () => {
  const preload = `globalThis.fetch = async (_, init) => {
    const { document, instruction, history } = JSON.parse(JSON.parse(init.body).messages[1].content);
    const replacement = instruction === "shorter" ? document.target : document.target + \` Then \${instruction} after \${history.map(turn => turn.instruction).join(" > ") || "nothing"}.\`;
    return Response.json({ model: "test/served", usage: { prompt_tokens: 10, completion_tokens: 4 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ replacement, rationale: "Edited by the test." }) } }] });
  };`;
  const result = run(["--live", "--writing", "--only", "trip", "--show"], openRouterEnv, preload);
  const lines = result.stdout.trimEnd().split("\n");
  expect(lines.filter(line => line.startsWith("trip chain1 ")).map(line => line.split(" provider=")[0]!.replace(/ (?:PASS|FAIL)$/, "")))
    .toEqual(["trip chain1 shorter", "trip chain1 more formal", "trip chain1 add an example"]);
  expect(lines.find(line => line.startsWith("trip chain1 shorter "))).toContain(" outcome=NoChangeSuggested ");
  const last = lines[lines.findIndex(line => line.startsWith("trip chain1 add an example ")) + 1]!;
  expect(JSON.parse(last).replacement).toMatch(/ Then add an example after more formal\.$/);
});

test("--writing runs alone: with --contract it refuses before any request", () => {
  const result = run(["--live", "--writing", "--contract"], openRouterEnv, 'globalThis.fetch = () => { console.log("unexpected request"); throw Error() }');
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe("Choose one suite: --contract or --writing.\n");
});

test("--writing --only names a passage, and refuses anything else before any request", () => {
  const result = run(["--live", "--writing", "--only", "no-change"], openRouterEnv, 'globalThis.fetch = () => { console.log("unexpected request"); throw Error() }');
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(/^Expected --only with one passage name: email, /);
});
