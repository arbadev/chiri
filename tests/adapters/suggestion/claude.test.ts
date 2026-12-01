import { inspect } from "node:util";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callClaude, makeClaudeGenerator } from "../../../src/adapters/outbound/suggestion/claude";
import { suggestionDraftJsonSchema } from "../../../src/adapters/outbound/suggestion/draft";
import { buildPrompt } from "../../../src/adapters/outbound/suggestion/prompt";
import { POST } from "../../../src/app/api/suggestions/route";
import { suggestionGeneratorContract } from "../../contract/suggestion-generator";
import { original, request } from "../../fixtures/eng-2";
import errors from "../../fixtures/providers/claude/errors.json";
import message from "../../fixtures/providers/claude/message.json";

const sentinel = "test-only-secret-never-print";
const input = { ...request, original };
const expected = { replacement: "Deadlines matter.", rationale: "Remove filler." };
const canned = (body: unknown, status = 200): typeof fetch => async () => Response.json(body, { status });
const pending: typeof fetch = (_, init) => new Promise<Response>((_, reject) => {
  const signal = init!.signal!;
  signal.throwIfAborted();
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
});

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", sentinel);
  for (const name of ["ANTHROPIC_WORKSPACE_ID", "CLAUDE_MODEL", "CLAUDE_EFFORT", "CLAUDE_REFUSAL_FALLBACK", "CLAUDE_TIMEOUT_MS"]) vi.stubEnv(name, undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("injected HTTP", () => {
  beforeEach(() => { vi.stubEnv("CLAUDE_TIMEOUT_MS", "100"); });
  suggestionGeneratorContract("Claude", makeClaudeGenerator, {
    success: { fetch: canned(message), expected },
    undecodable: { fetch: canned({ ...message, content: [{ type: "text", text: "not JSON" }] }) },
    refusal: { fetch: canned({ ...message, stop_reason: "refusal" }) },
    unauthorized401: { fetch: canned(errors[401], 401) },
    forbidden403: { fetch: canned(errors[403], 403) },
    rateLimited429: { fetch: canned(errors[429], 429) },
    provider5xx: { fetch: canned(errors[503], 503) },
    networkError: { fetch: async () => { throw new TypeError("offline"); } },
    timeout: { fetch: pending },
  });
});

test.each([undefined, "default", "off"])("Messages request has exact structured output and fallback %s", async fallback => {
  vi.stubEnv("CLAUDE_REFUSAL_FALLBACK", fallback);
  if (fallback === "off") {
    vi.stubEnv("CLAUDE_MODEL", "claude-sonnet-5-5"); vi.stubEnv("CLAUDE_EFFORT", "high"); vi.stubEnv("CLAUDE_TIMEOUT_MS", "11000");
  }
  let sent: Request | undefined;
  const fetch: typeof globalThis.fetch = async (url, init) => { sent = new Request(url, init); return Response.json(message); };
  expect(await Effect.runPromise(makeClaudeGenerator(fetch).generate(input))).toEqual(expected);
  const { system, user } = buildPrompt(input);
  expect(new URL(sent!.url).origin + new URL(sent!.url).pathname).toBe("https://api.anthropic.com/v1/messages");
  expect(sent!.method).toBe("POST");
  expect(sent!.headers.get("content-type")).toBe("application/json");
  expect(sent!.headers.get("anthropic-version")).toBe("2026-10-21");
  expect(sent!.headers.has("anthropic-workspace-id")).toBe(false);
  expect(sent!.headers.get("authorization") === `Bearer ${sentinel}`).toBe(true);
  expect(sent!.headers.get("x-stainless-retry-count")).toBe("0");
  expect(sent!.headers.get("x-stainless-timeout")).toBe(fallback === "off" ? "11" : "60");
  expect(sent!.headers.get("anthropic-beta")).toBe(fallback === "off" ? null : "server-side-fallback-2026-07-01");
  expect(await sent!.json()).toEqual({
    model: fallback === "off" ? "claude-sonnet-5-5" : "claude-opus-5-5", max_tokens: 16_000,
    system, messages: [{ role: "user", content: user }],
    output_config: { effort: fallback === "off" ? "high" : "low", format: { type: "json_schema", schema: suggestionDraftJsonSchema } },
    ...(fallback === "off" ? {} : { fallbacks: "default" }),
  });
});

test.each([
  { ...message, stop_reason: "max_tokens" }, { ...message, stop_reason: "model_context_window_exceeded" }, { ...message, stop_reason: "tool_use" },
  { ...message, content: [] }, { ...message, content: null }, { ...message, content: [{ type: "text", text: 17 }] },
  { ...message, content: [{ type: "text", text: JSON.stringify({ ...expected, extra: 1 }) }] }, null,
])("incomplete or malformed responses fail even if part of the message looks usable: %#", async body => {
  const error = await Effect.runPromise(Effect.flip(makeClaudeGenerator(canned(body)).generate(input)));
  expect(error._tag).toBe("InvalidGeneratorOutput");
});

test.each([[undefined, ""], [undefined, "wrkspc_test"], ["off", "wrkspc_test"]])("workspace setting on the transport: %#", async (fallback, workspace) => {
  vi.stubEnv("ANTHROPIC_WORKSPACE_ID", workspace);
  vi.stubEnv("CLAUDE_REFUSAL_FALLBACK", fallback);
  const http: typeof fetch = async (url, init) => {
    expect(new Request(url, init).headers.get("anthropic-workspace-id")).toBe(workspace || null);
    return Response.json(message);
  };
  expect(await Effect.runPromise(makeClaudeGenerator(http).generate(input))).toEqual(expected);
});

test("unparseable HTTP JSON is a typed output error; an unknown model is misconfiguration", async () => {
  const badJson: typeof fetch = async () => new Response("{", { headers: { "content-type": "application/json" } });
  for (const [fetch, tag] of [[badJson, "InvalidGeneratorOutput"], [canned(errors[404], 404), "GeneratorMisconfigured"]] as const) {
    expect((await Effect.runPromise(Effect.flip(makeClaudeGenerator(fetch).generate(input))))._tag).toBe(tag);
  }
});

test("a billing error requires configuration, not an outage retry", async () => {
  const billing = canned({ type: "error", error: { type: "billing_error", message: sentinel } }, 402);
  const failure = await Effect.runPromise(Effect.flip(makeClaudeGenerator(billing).generate(input)));
  expect(failure._tag).toBe("GeneratorMisconfigured");
  expect(failure.message).not.toContain(sentinel);
});

test("reports the serving model and only the numeric usage, including on a refusal", async () => {
  for (const stop_reason of ["refusal", "end_turn"]) {
    const result = await Effect.runPromise(callClaude(input, canned({ ...message, stop_reason, model: "claude-sonnet-5-5",
      usage: { ...message.usage, raw: sentinel, iterations: [
        { type: "message", model: "claude-opus-5-5", input_tokens: 90, output_tokens: 0 },
        { type: "fallback_message", model: "claude-sonnet-5-5", ...message.usage },
      ] }, content: [{ type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-sonnet-5-5" },
        trigger: { type: "refusal", category: null } }, ...message.content],
    })));
    expect(result.model).toBe("claude-sonnet-5-5");
    expect(result.usage).toEqual(message.usage);
    expect(Result.isFailure(result.draft) ? result.draft.failure._tag : result.draft.success)
      .toEqual(stop_reason === "refusal" ? "GeneratorRefused" : expected);
  }
});

test("the configured deadline also aborts a body stalled after headers; no retry", async () => {
  vi.stubEnv("CLAUDE_TIMEOUT_MS", "100");
  let aborted = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => new Response(new ReadableStream({ start(controller) {
    init!.signal!.addEventListener("abort", () => { aborted = true; controller.error(new Error("aborted")); }, { once: true });
  } }), { headers: { "content-type": "application/json" } }));
  expect((await Effect.runPromise(Effect.flip(makeClaudeGenerator(fetch).generate(input))))._tag).toBe("GeneratorUnavailable");
  expect(aborted).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("cancelling generation aborts the SDK transport", async () => {
  const started = Promise.withResolvers<AbortSignal>();
  const controller = new AbortController();
  const running = Effect.runPromiseExit(callClaude(input, (url, init) => {
    started.resolve(init!.signal!); return pending(url, init);
  }), { signal: controller.signal });
  const transport = await started.promise;
  controller.abort();
  await running;
  expect(transport.aborted).toBe(true);
});

const post = () => POST(new Request("http://localhost/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }));

test.each([undefined, "", "   "])("route rejects missing/empty Claude key before HTTP: %#", async value => {
  vi.stubEnv("SUGGESTION_PROVIDER", "claude"); vi.stubEnv("ANTHROPIC_API_KEY", value);
  const fetch = vi.fn(canned(message)); vi.stubGlobal("fetch", fetch);
  const response = await post();
  expect(response.status).toBe(503);
  expect((await response.json()).error._tag).toBe("GeneratorMisconfigured");
  expect(fetch).not.toHaveBeenCalled();
});

test("a workspace-required 400 exposes only the fixed misconfiguration message", async () => {
  vi.stubEnv("SUGGESTION_PROVIDER", "claude");
  vi.stubGlobal("fetch", canned({ type: "error", error: { type: "invalid_request_error",
    message: "This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use." } }, 400));
  const response = await post();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { _tag: "GeneratorMisconfigured", message: "Check the suggestion provider, model and credentials." } });
});

test.each([["ANTHROPIC_WORKSPACE_ID", "a\u200bb"], ["ANTHROPIC_WORKSPACE_ID", "a b"], ["ANTHROPIC_WORKSPACE_ID", "a\tb"], ["CLAUDE_EFFORT", "unknown"], ["CLAUDE_REFUSAL_FALLBACK", "yes"], ["CLAUDE_TIMEOUT_MS", "0"]])(
  "invalid %s is a configuration failure before HTTP", async (name, value) => {
    vi.stubEnv(name, value);
    const fetch = vi.fn(canned(message));
    expect((await Effect.runPromise(Effect.flip(makeClaudeGenerator(fetch).generate(input))))._tag).toBe("GeneratorMisconfigured");
    expect(fetch).not.toHaveBeenCalled();
  },
);

test("credentials, headers and provider errors are absent from route bodies, failures and SDK logs", async () => {
  vi.stubEnv("SUGGESTION_PROVIDER", "claude"); vi.stubEnv("ANTHROPIC_LOG", "debug");
  const logs = (["debug", "info", "log", "warn", "error", "trace"] as const).map(key => vi.spyOn(console, key).mockImplementation(() => {}));
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ type: "error", error: { type: "api_error", message: sentinel } },
    { status: 503, headers: { "x-test-private-header": sentinel } }));
  vi.stubGlobal("fetch", fetch);
  const response = await post();
  expect(response.status).toBe(502);
  const failure = await Effect.runPromise(Effect.flip(makeClaudeGenerator(fetch).generate(input)));
  expect(fetch).toHaveBeenCalledTimes(2); // Two explicit calls, not the SDK's default retries.
  const visible = [await response.text(), failure.message, inspect(failure, { depth: null }), inspect(logs.map(s => s.mock.calls), { depth: null })].join("\n");
  expect([sentinel, "x-test-private-header", "authorization"].some(value => visible.toLowerCase().includes(value))).toBe(false);
});
