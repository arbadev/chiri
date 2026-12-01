import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeSuggestionHandler } from "../../../src/adapters/inbound/http/handler";
import { FailureResponse, SuggestionResponse } from "../../../src/adapters/inbound/http/contract";
import { POST } from "../../../src/app/api/suggestions/route";
import { getProviderName } from "../../../src/composition/server";
import { MAX_MARKDOWN_LENGTH } from "../../../src/domain/limits";
import { original, request } from "../../fixtures/eng-2";

const post = (body: string) => POST(new Request("http://localhost/api/suggestions", {
  method: "POST", headers: { "Content-Type": "application/json" }, body,
}));
const send = (input: unknown) => post(JSON.stringify(input));
const decodeError = Schema.decodeUnknownSync(FailureResponse);

beforeEach(() => { vi.stubEnv("SUGGESTION_PROVIDER", "fake"); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test.each([undefined, "fake"])("provider %s exposes the demo name and returns a scoped suggestion", async (name) => {
  vi.stubEnv("SUGGESTION_PROVIDER", name);
  expect(getProviderName()).toBe("fake");
  const response = await send(request);
  expect(response.status).toBe(200);
  const { suggestion } = Schema.decodeUnknownSync(SuggestionResponse)(await response.json());
  expect(suggestion).toMatchObject({ documentId: request.documentId, baseRevision: request.baseRevision, target: request.target, original });
  expect(suggestion.replacement).not.toBe(original);
});

test.each([
  ["body", '{"markdown":"private text",'],
  ["documentId", JSON.stringify({ ...request, documentId: undefined, instruction: false })],
  ["target", JSON.stringify({ ...request, target: { from: 0, to: request.markdown.length + 1 } })],
  ["markdown", JSON.stringify({ ...request, markdown: "x".repeat(MAX_MARKDOWN_LENGTH + 1) })],
])("invalid %s reveals only the first field", async (field, raw) => {
  const response = await post(raw);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { _tag: "InvalidRequest", message: `Invalid ${field}.` } });
});

test.each([
  ["GeneratorRefused", 422], ["GeneratorRateLimited", 429], ["GeneratorUnavailable", 502],
  ["InvalidGeneratorOutput", 502], ["GeneratorMisconfigured", 503], ["NoChangeSuggested", 422],
] as const)("%s maps to HTTP %i", async (tag, status) => {
  const response = await send({ ...request, instruction: tag === "NoChangeSuggested" ? "noop" : `fail:${tag}` });
  expect(response.status).toBe(status);
  const body: unknown = await response.json();
  const { error } = decodeError(body);
  expect(body).toEqual({ error: { _tag: tag, message: expect.any(String),
    ...(tag === "NoChangeSuggested" ? { rationale: "Demo mode: the original is unchanged." } : {}),
  } });
  expect(error.message).not.toContain(original);
});

test("the wire limit counts actual bytes, including chunked padding, before generation", async () => {
  const chunk = new TextEncoder().encode(" ".repeat(1024 * 1024));
  let remaining = 6, cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (remaining-- > 0) controller.enqueue(chunk);
      else { controller.enqueue(new TextEncoder().encode(JSON.stringify(request))); controller.close(); }
    },
    cancel() { cancelled = true; },
  });
  const init = { method: "POST", body: stream, duplex: "half", headers: { "Content-Type": "application/json" } };
  const response = await POST(new Request("http://localhost/api/suggestions", init));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { _tag: "InvalidRequest", message: "Invalid body." } });
  expect(cancelled).toBe(true);
});

test.each([{ "Content-Type": "application/xml" }, { "Content-Type": "text/plain" }, { "Content-Type": "text/plain", Origin: "https://other.example" }])(
  "rejects unsupported or cross-origin browser submissions without using the generator", async headers => {
    const provider = vi.fn((): never => { throw Error("generator must not be selected"); });
    const response = await makeSuggestionHandler(provider)(new Request("http://localhost/api/suggestions", { method: "POST", body: JSON.stringify(request), headers }));
    expect(response.status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ error: { _tag: "InvalidRequest", message: "Invalid body." } });
  },
);

test("invalid input still names the first failing field when no provider is registered", async () => {
  vi.stubEnv("SUGGESTION_PROVIDER", "unregistered");
  const response = await send({ ...request, documentId: undefined });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { _tag: "InvalidRequest", message: "Invalid documentId." } });
});

test.each(["private-unregistered-value", "constructor", ""])("unknown provider never reaches the badge or response", async (value) => {
  vi.stubEnv("SUGGESTION_PROVIDER", value);
  expect(getProviderName()).toBeNull();
  const response = await send(request);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: {
    _tag: "GeneratorMisconfigured", message: expect.stringMatching(/^Accepted providers: fake(?:, [a-z]+)*\.$/),
  } });
});

test("unexpected defects return a fixed message instead of request or exception details", async () => {
  vi.spyOn(crypto, "randomUUID").mockImplementationOnce(() => { throw new Error(original); });
  const response = await send(request);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: { _tag: "UnexpectedFailure", message: "Couldn't generate a suggestion." } });
});
