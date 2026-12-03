import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { suggestionDraftJsonSchema } from "../../../src/adapters/outbound/suggestion/draft";
import { callOpenRouter, makeOpenRouterGenerator } from "../../../src/adapters/outbound/suggestion/openrouter";
import { buildPrompt } from "../../../src/adapters/outbound/suggestion/prompt";
import { POST } from "../../../src/app/api/suggestions/route";
import { draftOf, suggestionGeneratorContract } from "../../contract/suggestion-generator";
import { original, request } from "../../fixtures/eng-2";
import canned from "../../fixtures/providers/openrouter/completions.json";

const sentinel = "fictional-openrouter-test-sentinel";
const model = "test/model";
const input = { ...request, original };
const reply = (body: unknown, status = 200): typeof fetch => async () => Response.json(body, { status });
const networkError: typeof fetch = async () => { throw new Error(`Authorization: Bearer ${sentinel}`); };
const timeout: typeof fetch = async () => { throw new DOMException("Request timed out", "TimeoutError"); };
const generate = (send: typeof fetch) => draftOf(makeOpenRouterGenerator(send).generate(input));
const post = () => POST(new Request("http://localhost/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }));

beforeEach(() => {
  vi.stubEnv("SUGGESTION_PROVIDER", "openrouter");
  vi.stubEnv("OPENROUTER_API_KEY", sentinel);
  vi.stubEnv("OPENROUTER_MODEL", model);
  vi.stubEnv("OPENROUTER_EFFORT", undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

suggestionGeneratorContract("OpenRouter", makeOpenRouterGenerator, {
  success: { fetch: reply(canned.success), expected: { replacement: "Deadlines matter.", rationale: "Remove filler." } },
  unmetered: { fetch: reply({ ...canned.success, usage: undefined }) },
  undecodable: { fetch: reply(canned.undecodable) }, refusal: { fetch: reply(canned.refusal) },
  unauthorized401: { fetch: reply(canned.unauthorized401, 401) }, forbidden403: { fetch: reply(canned.forbidden403, 403) },
  rateLimited429: { fetch: reply(canned.rateLimited429, 429) }, provider5xx: { fetch: reply(canned.provider5xx, 502) },
  networkError: { fetch: networkError }, timeout: { fetch: timeout },
});

test.each([canned.success, canned.refusal, canned.undecodable])("serving model and metered usage survive draft evaluation (%#)", async completion => {
  const result = await Effect.runPromise(callOpenRouter(input, reply({ ...completion, model: "test/served", usage: canned.success.usage })));
  // No price is known for this test slug, and the mock reports no cost.
  expect(result.usage).toEqual({ model: "test/served", inputTokens: 90, outputTokens: 15, cost: "unavailable" });
  expect(result.draft._tag).toBe(completion === canned.success ? "Success" : "Failure");
});

test("malformed telemetry is unavailable without discarding a valid draft", async () => {
  const result = await Effect.runPromise(callOpenRouter(input, reply({ ...canned.success, model: {}, usage: { prompt_tokens: 0, completion_tokens: sentinel } })));
  expect(result.usage).toEqual({ model: "unavailable", inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" });
  expect(result.draft._tag).toBe("Success");
});

test("copying the example configures the first OpenRouter request", async () => {
  const example = parseEnv(readFileSync(new URL("../../../.env.example", import.meta.url), "utf8"));
  vi.stubEnv("OPENROUTER_MODEL", example.OPENROUTER_MODEL);
  vi.stubEnv("OPENROUTER_EFFORT", example.OPENROUTER_EFFORT);
  const send = vi.fn(reply(canned.success));
  await Effect.runPromise(generate(send));
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body)).model).toBe("openai/gpt-6-luna");
});

test.each([undefined, "", " \t"])("one chat completion carries the shared prompt and strict schema without reasoning or sampling parameters (%#)", async effort => {
  vi.stubEnv("OPENROUTER_EFFORT", effort);
  const send = vi.fn(reply(canned.success));
  const refinement = { ...input, history: [{ instruction: "shorten", replacement: "Deadlines matter." }] };
  await Effect.runPromise(draftOf(makeOpenRouterGenerator(send).generate(refinement)));
  const { system, user } = buildPrompt(refinement);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0]!;
  expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
  expect(init?.method).toBe("POST");
  const headers = new Headers(init?.headers);
  expect(headers.get("Authorization") === `Bearer ${sentinel}`).toBe(true);
  expect(headers.get("Content-Type")).toBe("application/json");
  expect(init?.body).toBe(JSON.stringify({
    model, messages: [{ role: "system", content: system }, { role: "user", content: user }],
    response_format: { type: "json_schema", json_schema: { name: "suggestion", strict: true, schema: suggestionDraftJsonSchema } },
    provider: { require_parameters: true }, max_completion_tokens: 16000,
  }));
});

test.each(["none", "minimal", "low", "medium", "high", "xhigh", "max"])("sends the configured reasoning effort %s", async effort => {
  vi.stubEnv("OPENROUTER_EFFORT", effort);
  const send = vi.fn(reply(canned.success));
  await Effect.runPromise(generate(send));
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body)).reasoning).toEqual({ effort });
});

test.each([
  [400, "GeneratorMisconfigured"], [404, "GeneratorMisconfigured"], [401, "GeneratorMisconfigured"],
  [402, "GeneratorMisconfigured"], [403, "GeneratorMisconfigured"], [429, "GeneratorRateLimited"],
  [408, "GeneratorUnavailable"], [503, "GeneratorUnavailable"],
])("status %i maps the same over HTTP and inside 200", async (code, tag) => {
  for (const status of [code, 200]) {
    const send = vi.fn(reply({ error: { code, message: "provider diagnostic" } }, Number(status)));
    expect((await Effect.runPromise(Effect.flip(generate(send))))._tag).toBe(tag);
    expect(send).toHaveBeenCalledTimes(1);
  }
});

test.each([
  [403, { error_type: "refusal" }, "GeneratorRefused"], [403, { error_type: "content_policy_violation" }, "GeneratorRefused"],
  [403, { reasons: ["moderation"], flagged_input: sentinel, provider_name: "Example", model_slug: model }, "GeneratorRefused"],
  [403, { patterns: [sentinel] }, "GeneratorRefused"],
  [402, { limit_source: "openrouter_in_flight_budget" }, "GeneratorRateLimited"], [400, { error_type: "max_tokens_exceeded" }, "InvalidGeneratorOutput"],
] as const)("typed diagnostics on a %i are classified without echoing the provider (%#)", async (code, metadata, tag) => {
  const error = { code, metadata: { ...metadata, raw: sentinel }, message: sentinel };
  for (const send of [reply({ error }, code), reply({ error }), reply({ choices: [{ error, finish_reason: "error" }] })]) {
    const failure = await Effect.runPromise(Effect.flip(generate(send)));
    expect(failure._tag).toBe(tag);
    expect(failure.message).not.toContain(sentinel);
  }
});

test("an errored body cannot mask the provider's HTTP status", async () => {
  const send: typeof fetch = async () => new Response(new ReadableStream({
    start(controller) { controller.error(new Error(sentinel)); },
  }), { status: 403 });
  const failure = await Effect.runPromise(Effect.flip(generate(send)));
  expect(failure._tag).toBe("GeneratorMisconfigured");
  expect(failure.message).not.toContain(sentinel);
});

test("stops reading an oversized moderation body; only the HTTP status survives", async () => {
  let cancelled = false;
  const send: typeof fetch = async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(32_768)); },
    async pull(controller) { await new Promise(resolve => setTimeout(resolve, 10)); if (!cancelled) controller.close(); }, cancel() { cancelled = true; },
  }), { status: 403 });
  const failure = await Effect.runPromise(Effect.flip(generate(send)));
  expect(failure._tag).toBe("GeneratorMisconfigured");
  expect(cancelled).toBe(true);
});

test.each([
  [canned.choiceError, "GeneratorRateLimited"],
  [{ choices: [{ ...canned.success.choices[0], finish_reason: "error", error: { code: 400, metadata: { error_type: "context_length_exceeded" } } }] }, "InvalidGeneratorOutput"],
  [{ choices: [{ ...canned.success.choices[0], finish_reason: "length" }] }, "InvalidGeneratorOutput"],
  [{ choices: [{ ...canned.success.choices[0], finish_reason: "refusal" }] }, "GeneratorRefused"],
  [{ choices: [{ ...canned.success.choices[0], native_finish_reason: "refusal" }] }, "GeneratorRefused"],
  [{ choices: [{ ...canned.success.choices[0], native_finish_reason: "content_filter" }] }, "GeneratorRefused"],
  [{ choices: [{ finish_reason: "stop", message: { refusal: {} } }] }, "InvalidGeneratorOutput"],
  [{ choices: [{ finish_reason: "stop" }] }, "InvalidGeneratorOutput"],
  [{ choices: [{ finish_reason: "error" }] }, "GeneratorUnavailable"],
  [{ choices: [] }, "InvalidGeneratorOutput"],
])("rejects failed and incomplete completions (%#)", async (body, tag) => {
  expect((await Effect.runPromise(Effect.flip(generate(reply(body)))))._tag).toBe(tag);
});

test("the single 60-second deadline aborts the pending fetch", async () => {
  const clock = new AbortController();
  const deadline = vi.spyOn(AbortSignal, "timeout").mockReturnValue(clock.signal);
  const send = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    clock.abort();
  }));
  expect((await Effect.runPromise(Effect.flip(generate(send))))._tag).toBe("GeneratorUnavailable");
  expect(deadline).toHaveBeenCalledExactlyOnceWith(60_000);
  expect(send).toHaveBeenCalledTimes(1);
});

test.each([
  ["OPENROUTER_API_KEY", undefined], ["OPENROUTER_MODEL", undefined],
  ["OPENROUTER_API_KEY", ""], ["OPENROUTER_MODEL", " "],
  ["OPENROUTER_EFFORT", "unknown"],
] as const)("invalid %s fails at request time without HTTP (%#)", async (name, value) => {
  vi.stubEnv(name, value);
  const send = vi.fn(networkError);
  vi.stubGlobal("fetch", send);
  const response = await post();
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ error: { _tag: "GeneratorMisconfigured" } });
  expect(send).not.toHaveBeenCalled();
});

test.each([{ replacement: original, rationale: "x".repeat(192) + " " + sentinel },
  { replacement: `Edited ${sentinel}`, rationale: "Changed." }])("a credential in a successful completion never reaches the route (%#)", async draft => {
  vi.stubGlobal("fetch", reply({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(draft) } }] }));
  const response = await post();
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: { _tag: "InvalidGeneratorOutput", message: "The model returned an unreadable suggestion." } });
});

test("neither transport exceptions nor provider diagnostics expose credentials in failures, HTTP bodies or logs", async () => {
  const logs = (["debug", "info", "log", "warn", "error", "trace"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
  for (const send of [networkError, reply({ error: { code: 401, message: `Authorization: Bearer ${sentinel}` } })]) {
    vi.stubGlobal("fetch", send);
    const failure = await Effect.runPromise(Effect.flip(generate(send)));
    expect(failure.message).not.toContain(sentinel);
    const response = await post();
    expect(response.status).toBe(send === networkError ? 502 : 503);
    expect(await response.text()).not.toContain(sentinel);
  }
  // AI-E1: the only output is one usage record per request that reached the generator, holding no credential.
  const [debug, info, log, warn, error, trace] = logs;
  for (const quiet of [debug, info, warn, error, trace]) expect(quiet).not.toHaveBeenCalled();
  expect(log!.mock.calls.map(([line]) => JSON.parse(String(line)).annotations.outcome)).toEqual(["GeneratorUnavailable", "GeneratorMisconfigured"]);
  expect(JSON.stringify(log!.mock.calls)).not.toContain(sentinel);
});
