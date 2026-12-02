import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeSuggestionHandler } from "../../../src/adapters/inbound/http/handler";
import { SuggestionGenerator, unreportedUsage } from "../../../src/application/ports/suggestion-generator";
import { POST } from "../../../src/app/api/suggestions/route";
import { original, request } from "../../fixtures/eng-2";
import message from "../../fixtures/providers/claude/message.json";
import completions from "../../fixtures/providers/openrouter/completions.json";

let console_: ReturnType<typeof spyConsole>;
function spyConsole() {
  return (["debug", "info", "log", "warn", "error", "trace"] as const).map(name => vi.spyOn(console, name).mockImplementation(() => {}));
}
/** The annotations of every JSON line logged so far; anything else on the console fails the test. */
function records() {
  const [debug, info, log, warn, error, trace] = console_;
  for (const quiet of [debug, info, warn, error, trace]) expect(quiet).not.toHaveBeenCalled();
  return log!.mock.calls.map(([line]) => {
    const { message: text, level, annotations } = JSON.parse(String(line));
    expect({ text, level }).toEqual({ text: "suggestion usage", level: "INFO" });
    return annotations;
  });
}

const json = (body: unknown, init: RequestInit = {}) => new Request("http://localhost/api/suggestions", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...init,
});
const fakeRecord = { provider: "fake", scope: "selection", action: "generate", latencyMs: expect.any(Number), model: "deterministic-fake",
  inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" };
const generator = (generate: typeof SuggestionGenerator.Service.generate) => ({ name: "test", layer: Layer.succeed(SuggestionGenerator, { generate }) });

beforeEach(() => {
  console_ = spyConsole();
  vi.stubEnv("SUGGESTION_PROVIDER", "fake");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test.each([
  ["Improve", "success", 200], ["noop", "NoChangeSuggested", 422], ["fail:GeneratorRefused", "GeneratorRefused", 422],
  ["fail:GeneratorRateLimited", "GeneratorRateLimited", 429], ["fail:GeneratorUnavailable", "GeneratorUnavailable", 502],
  ["fail:InvalidGeneratorOutput", "InvalidGeneratorOutput", 502], ["fail:GeneratorMisconfigured", "GeneratorMisconfigured", 503],
] as const)("%s yields exactly one record with outcome %s, and the response is unchanged", async (instruction, outcome, status) => {
  const response = await POST(json({ ...request, instruction }));
  expect(response.status).toBe(status);
  const body = await response.json();
  expect(Object.keys(body)).toEqual([status === 200 ? "suggestion" : "error"]);
  expect(records()).toEqual([{ ...fakeRecord, outcome }]);
});

test.each([
  ["invalid JSON", new Request("http://localhost/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" })],
  ["an invalid field", json({ ...request, target: { from: 0, to: request.markdown.length + 1 } })],
])("a request with %s never reaches a generator and leaves no record", async (_, sent) => {
  expect((await POST(sent)).status).toBe(400);
  expect(records()).toEqual([]);
});

test("an unregistered provider is not a generator, so it leaves no record", async () => {
  vi.stubEnv("SUGGESTION_PROVIDER", "unregistered");
  expect((await POST(json(request))).status).toBe(503);
  expect(records()).toEqual([]);
});

test("scope is the whole document apart from surrounding whitespace; history makes a refinement", async () => {
  const markdown = "\n\n# Notes\n\nDeadlines are very important.\n\n";
  const whole = { from: 2, to: markdown.length - 2 };
  const turn = { instruction: "Improve", replacement: "Deadlines are important." };
  for (const body of [{ ...request, markdown, target: whole }, { ...request, markdown, target: { from: 11, to: whole.to } },
    { ...request, markdown, target: whole, history: [turn] }]) {
    await POST(json(body));
  }
  expect(records().map(({ scope, action }) => [scope, action])).toEqual([["document", "generate"], ["selection", "generate"], ["document", "refine"]]);
});

test("latency runs from the request reaching the handler, through reading its body, to the response being ready", async () => {
  const encoded = new TextEncoder().encode(JSON.stringify(request));
  let sent = false;
  const body = new ReadableStream<Uint8Array>({ async pull(controller) {
    if (sent) return controller.close();
    await new Promise(resolve => setTimeout(resolve, 60));
    controller.enqueue(encoded); sent = true;
  } });
  const slow = generator(() => Effect.sleep("60 millis").pipe(Effect.as({ draft: Result.succeed({ replacement: "Deadlines matter.", rationale: "Shorter." }), usage: unreportedUsage })));
  const response = await makeSuggestionHandler(() => slow)(new Request("http://localhost/api/suggestions", {
    method: "POST", headers: { "Content-Type": "application/json" }, body, duplex: "half",
  } as RequestInit));
  expect(response.status).toBe(200);
  const [record] = records();
  expect(record).toMatchObject({ provider: "test", outcome: "success" });
  expect(record.latencyMs).toBeGreaterThanOrEqual(110);
});

test("a cancelled generation still yields one record, with nothing reported", async () => {
  const started = Promise.withResolvers<void>();
  const stuck = generator(() => Effect.sync(started.resolve).pipe(Effect.andThen(Effect.never)));
  const cancel = new AbortController();
  const pending = makeSuggestionHandler(() => stuck)(json(request, { signal: cancel.signal }));
  await started.promise;
  cancel.abort();
  expect((await pending).status).toBe(500);
  expect(records()).toEqual([{ ...fakeRecord, provider: "test", outcome: "Interrupted", model: "unavailable" }]);
});

test("an unexpected failure after validation is recorded once, with a fixed response", async () => {
  vi.spyOn(crypto, "randomUUID").mockImplementationOnce(() => { throw new Error(original); });
  const response = await POST(json(request));
  expect(await response.json()).toEqual({ error: { _tag: "UnexpectedFailure", message: "Couldn't generate a suggestion." } });
  expect(records()).toEqual([{ ...fakeRecord, outcome: "UnexpectedFailure", model: "unavailable" }]);
  expect(JSON.stringify(console_.map(spy => spy.mock.calls))).not.toContain(original);
});

test("a paid Claude call records its serving model, tokens and estimated cost, including when it failed afterwards", async () => {
  vi.stubEnv("SUGGESTION_PROVIDER", "claude");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-only-key");
  for (const name of ["ANTHROPIC_WORKSPACE_ID", "CLAUDE_MODEL", "CLAUDE_EFFORT", "CLAUDE_REFUSAL_FALLBACK"]) vi.stubEnv(name, undefined);
  const unchanged = { ...message, content: [{ type: "text", text: JSON.stringify({ replacement: original, rationale: "Already clear." }) }] };
  const unreadable = { ...message, content: [{ type: "text", text: "not JSON" }] };
  for (const body of [message, { ...message, stop_reason: "refusal" }, unchanged, unreadable]) {
    vi.stubGlobal("fetch", async () => Response.json(body));
    await POST(json(request));
  }
  const paid = { provider: "claude", scope: "selection", action: "generate", latencyMs: expect.any(Number), model: "claude-opus-5-5", inputTokens: 137, outputTokens: 21 };
  expect(records()).toEqual([
    { ...paid, outcome: "success", cost: { usd: 0.000968, source: "estimate" } },
    { ...paid, outcome: "GeneratorRefused", cost: "unavailable" },
    { ...paid, outcome: "NoChangeSuggested", cost: { usd: 0.000968, source: "estimate" } },
    { ...paid, outcome: "InvalidGeneratorOutput", cost: { usd: 0.000968, source: "estimate" } },
  ]);
});

test("no document text, selection, instruction, history, output, rationale, key or workspace id reaches the log", async () => {
  const marker = (name: string) => `MARKER-${name}-4f1c9e`;
  const markdown = `# ${marker("TITLE")}\n\nKeep ${marker("SELECTION")} short.\n\nAfter ${marker("DOCUMENT")}.`;
  const selection = `Keep ${marker("SELECTION")} short.`;
  const from = markdown.indexOf(selection);
  const body = { ...request, markdown, target: { from, to: from + selection.length }, focus: marker("SELECTION"), instruction: `Shorten ${marker("INSTRUCTION")}`,
    history: [{ instruction: marker("HISTORY-ASK"), replacement: `Keep ${marker("HISTORY-DRAFT")}.` }] };
  const echo = { replacement: `Keep ${marker("OUTPUT")} ${marker("SELECTION")}.`, rationale: `Cut ${marker("RATIONALE")} ${marker("INSTRUCTION")}.` };
  // Assembled at run time so no key-shaped literal sits in the repository.
  const keys = { ANTHROPIC_API_KEY: ["sk", "ant", "api03", "Q".repeat(24)].join("-"), OPENROUTER_API_KEY: ["sk", "or", "v1", "Q".repeat(24)].join("-"),
    ANTHROPIC_WORKSPACE_ID: `wrkspc_${marker("WORKSPACE")}` };
  for (const [name, value] of Object.entries(keys)) vi.stubEnv(name, value);
  vi.stubEnv("OPENROUTER_MODEL", "anthropic/claude-sonnet-5.5");
  const replies = {
    claude: [{ ...message, content: [{ type: "text", text: JSON.stringify(echo) }] }, { ...message, model: `claude-${keys.ANTHROPIC_API_KEY}` }],
    openrouter: [{ ...completions.success, model: "anthropic/claude-sonnet-5.5", choices: [{ finish_reason: "stop", message: { content: JSON.stringify(echo) } }] },
      { ...completions.success, model: `anthropic/${keys.OPENROUTER_API_KEY}` }],
  };
  for (const [provider, bodies] of Object.entries(replies)) {
    vi.stubEnv("SUGGESTION_PROVIDER", provider);
    for (const reply of bodies) {
      vi.stubGlobal("fetch", async () => Response.json(reply));
      await POST(json(body));
    }
  }
  const logged = records();
  expect(logged.map(({ provider, outcome, model }) => [provider, outcome, model])).toEqual([
    ["claude", "success", "claude-opus-5-5"], ["claude", "success", "unavailable"],
    ["openrouter", "success", "anthropic/claude-sonnet-5.5"], ["openrouter", "success", "unavailable"],
  ]);
  const everything = JSON.stringify(console_.map(spy => spy.mock.calls));
  expect(everything).not.toMatch(/MARKER-/);
  expect(everything).not.toMatch(/sk-(?:ant|or)-|wrkspc_/);
  expect(Object.keys(logged[0]).sort()).toEqual(["action", "cost", "inputTokens", "latencyMs", "model", "outcome", "outputTokens", "provider", "scope"]);
});
