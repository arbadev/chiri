import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";
import unchanged from "../../fixtures/ai/no-change.json";
import message from "../../fixtures/providers/claude/message.json";
import { cases } from "./fixture-cases";

const cwd = mkdtempSync(join(tmpdir(), "chiri-ai-check-"));
afterAll(() => rmdirSync(cwd));
const script = fileURLToPath(new URL("../../../scripts/ai-check.ts", import.meta.url));
const fixtures = readdirSync(new URL("../../fixtures/ai/", import.meta.url)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort();
const sentinel = "test-only-private-value";
const replies = JSON.stringify(Object.fromEntries(cases.map(({ fixture, good, rationale }) => [fixture.request.original, { replacement: good, rationale }])));

// No inherited environment, project env file, or unmocked fetch in these subprocesses.
function run(args: string[], env: Record<string, string>, preload = 'globalThis.fetch = () => { throw Error("unexpected fetch") }') {
  const result = spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, script, ...args],
    { cwd, env: { NODE_ENV: "test", ...env }, encoding: "utf8", timeout: 10_000 });
  if (result.error) throw result.error;
  expect((result.stdout + result.stderr).includes(sentinel)).toBe(false);
  return result;
}

test.each([{}, { ANTHROPIC_WORKSPACE_ID: " " }, { ANTHROPIC_WORKSPACE_ID: sentinel }])("status prints only setting presence, even with an unknown provider: %#", workspace => {
  const result = run(["--status"], { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: sentinel, ...workspace });
  expect(result.status).toBe(0);
  expect(result.stdout).toBe(`ANTHROPIC_API_KEY: set\nOPENROUTER_API_KEY: missing\nANTHROPIC_WORKSPACE_ID: ${workspace.ANTHROPIC_WORKSPACE_ID ? "set" : "missing"}\n`);
  expect(result.stderr).toBe("");
});

test("fake is opt-in and reports every fixture with zero token usage", () => {
  const denied = run([], {});
  expect(denied.status).toBe(1);
  expect(denied.stderr).toContain("--allow-fake");
  const fake = run(["--allow-fake"], { SUGGESTION_PROVIDER: "fake" });
  const lines = fake.stdout.trimEnd().split("\n");
  expect(fake.status).toBe(lines.some(line => line.includes(" FAIL ")) ? 1 : 0);
  expect(lines.map(line => line.split(" ")[0])).toEqual(fixtures);
  expect(lines.every(line => line.includes("provider=fake model=deterministic-fake input_tokens=0 output_tokens=0"))).toBe(true);
  expect(fake.stdout).toMatch(/^shorten PASS /m);
  expect(fake.stdout).toMatch(/^no-change PASS /m);
});

test("mocked OpenRouter reports the serving model, counts and fixture result without provider diagnostics", () => {
  const env = { OPENROUTER_API_KEY: sentinel, OPENROUTER_MODEL: "test/requested", SUGGESTION_PROVIDER: "openrouter" };
  const success = run([], env, `globalThis.fetch = async (_, init) => {
    const { document } = JSON.parse(JSON.parse(init.body).messages[1].content);
    return Response.json({ model: "test/served-1.0", usage: { prompt_tokens: 24, completion_tokens: 8 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify((${replies})[document.target]) } }] });
  };`);
  expect(success.status).toBe(0);
  expect(success.stdout.trimEnd().split("\n")).toEqual(fixtures.map(name =>
    `${name} PASS provider=openrouter model=test/served-1.0 input_tokens=24 output_tokens=8`));
  const denied = run([], { ...env, OPENROUTER_API_KEY: sentinel + " " }, `globalThis.fetch = async () => Response.json({ model: "test/${sentinel}",
    usage: { prompt_tokens: "${sentinel}", completion_tokens: 8 }, error: { code: 401, message: "Authorization: Bearer ${sentinel}" } });`);
  expect(denied.status).toBe(1);
  expect(denied.stdout.trimEnd().split("\n")).toEqual(fixtures.map(name =>
    `${name} FAIL provider=openrouter model=unavailable input_tokens=n/a output_tokens=n/a (GeneratorMisconfigured)`));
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
  const result = run(["--only", "no-change", "--show"], openRouterEnv, preload);
  expect(result.status).toBe(1);
  expect(result.stdout.split("\n")).toEqual([
    "no-change FAIL provider=openrouter model=test/served input_tokens=10 output_tokens=4 (expected-no-change)", JSON.stringify(draft), "",
  ]);
  expect(result.stderr).toBe("");
});

test("the near-limit latency check is opt-in and issues one request with almost 20,000 target characters", () => {
  const result = run(["--only", "near-limit"], openRouterEnv, `let calls = 0; globalThis.fetch = async (_, init) => {
    calls++; const { document } = JSON.parse(JSON.parse(init.body).messages[1].content);
    if (document.target.length < 19000 || document.target.length > 20000) throw Error();
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ replacement: document.target, rationale: "Spelling is correct." }) } }] });
  }; process.on('exit', () => { if (calls !== 1) process.exitCode = 2; });`);
  expect(result.status).toBe(0);
  expect(result.stdout.trim().split("\n")).toEqual(["near-limit PASS provider=openrouter model=unavailable input_tokens=n/a output_tokens=n/a"]);
});

test.each([["--only"], ["--only", "--show"], ["--only", "../no-change"], ["--only", "unknown"], ["--only", "shorten", "--only", "list"]])(
  "an invalid --only selection fails without HTTP (%#)", (...args) => {
    const result = run(args, openRouterEnv, 'globalThis.fetch = () => { console.log("unexpected request"); throw Error() }');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/fixture|--only/);
  },
);

test.each([
  ["replacement", "OPENROUTER_API_KEY"], ["rationale", "ANTHROPIC_API_KEY"], ["replacement", "ANTHROPIC_WORKSPACE_ID"],
])("--show withholds the entire draft if %s contains the configured %s", (field, key) => {
  const draft = { replacement: "Visible only if safe", rationale: "Keep this private too.", [field]: `prefix ${sentinel} suffix` };
  const result = run(["--show", "--only", "shorten"], { ...openRouterEnv, [key]: sentinel }, completion(draft));
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("shorten FAIL provider=openrouter model=test/served input_tokens=10 output_tokens=4 (draft-withheld)\n");
  expect(result.stderr).toBe("");
});

test("--show withholds both fields if a rationale was clipped through a configured credential", () => {
  const rationale = "x".repeat(192) + " " + sentinel;
  const result = run(["--only", "shorten", "--show"], { ...openRouterEnv, ANTHROPIC_API_KEY: sentinel }, completion({ replacement: "Don't print this either.", rationale }));
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("shorten FAIL provider=openrouter model=test/served input_tokens=10 output_tokens=4 (draft-withheld)\n");
  expect(result.stderr).toBe("");
});

test("--show never prints an invalid wire payload or diagnostics", () => {
  const result = run(["--only", "shorten", "--show"], openRouterEnv, completion({ replacement: "wire-only", unexpected: "wire-only" }));
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("shorten FAIL provider=openrouter model=test/served input_tokens=10 output_tokens=4 (InvalidGeneratorOutput)\n");
  expect(result.stderr).toBe("");
});

test("no serving model or tokens are claimed when Claude returns an HTTP error", () => {
  const result = run(["--only", "shorten", "--show"], { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: "claude" },
    'globalThis.fetch = async () => Response.json({ type: "error", error: { type: "permission_error", message: "wire-only" } }, { status: 403 })');
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("shorten FAIL provider=claude model=unavailable input_tokens=n/a output_tokens=n/a (GeneratorMisconfigured)\n");
  expect(result.stderr).toBe("");
});

test("mocked Messages runs every fixture, reports actual model and usage and exits zero only on success", () => {
  const env = { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: "claude" };
  const success = run([], env, `globalThis.fetch = async (_, init) => {
    const { document } = JSON.parse(JSON.parse(init.body).messages[0].content);
    return Response.json({ ...${JSON.stringify(message)}, model: "claude-sonnet-5-5", content: [{ type: "text", text: JSON.stringify((${replies})[document.target]) }] });
  };`);
  expect(success.status).toBe(0);
  expect(success.stdout.trimEnd().split("\n")).toEqual(fixtures.map(name =>
    `${name} PASS provider=claude model=claude-sonnet-5-5 input_tokens=137 output_tokens=21`));
  const wrongDraft = run([], env, `globalThis.fetch = async () => Response.json(${JSON.stringify({ ...message, model: "claude-mythos-preview" })})`);
  expect(wrongDraft.status).toBe(1);
  expect(wrongDraft.stdout).toMatch(/^list FAIL provider=claude model=claude-mythos-preview .*\(bullet-count\)$/m);
  const refused = run([], env, `globalThis.fetch = async () => Response.json({ ...${JSON.stringify(message)}, model: ${JSON.stringify(sentinel)}, stop_reason: "refusal" })`);
  expect(refused.status).toBe(1);
  expect(refused.stdout.trimEnd().split("\n")).toEqual(fixtures.map(name =>
    `${name} FAIL provider=claude model=unavailable input_tokens=137 output_tokens=21 (GeneratorRefused)`));
});
