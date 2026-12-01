import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";
import unchanged from "../../fixtures/ai/no-change.json";
import message from "../../fixtures/providers/claude/message.json";

const cwd = mkdtempSync(join(tmpdir(), "chiri-ai-check-"));
afterAll(() => rmdirSync(cwd));
const script = fileURLToPath(new URL("../../../scripts/ai-check.ts", import.meta.url));
const fixtures = readdirSync(new URL("../../fixtures/ai/", import.meta.url)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort();
const sentinel = "test-only-private-value";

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
    const replacement = document.target === ${JSON.stringify(unchanged.request.original)} ? document.target : ${JSON.stringify("- A\n- B\n- C\n\n```sh\nx\n```")};
    return Response.json({ model: "test/served-1.0", usage: { prompt_tokens: 24, completion_tokens: 8 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ replacement, rationale: "Mocked." }) } }] });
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

test("mocked Messages runs every fixture, reports actual model and usage and exits zero only on success", () => {
  const env = { ANTHROPIC_API_KEY: sentinel, SUGGESTION_PROVIDER: "claude" };
  const success = run([], env, `globalThis.fetch = async (_, init) => {
    const { document } = JSON.parse(JSON.parse(init.body).messages[0].content);
    const replacement = document.target === ${JSON.stringify(unchanged.request.original)} ? document.target : ${JSON.stringify("- A\n- B\n- C\n\n```sh\nx\n```")};
    return Response.json({ ...${JSON.stringify(message)}, model: "claude-sonnet-5-5", content: [{ type: "text", text: JSON.stringify({ replacement, rationale: "Mocked." }) }] });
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
