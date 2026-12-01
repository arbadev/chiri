import { afterEach, expect, test, vi } from "vitest";
import { POST } from "../../../src/app/api/suggestions/route";
import { original, request } from "../../fixtures/eng-2";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test.each([undefined, "fake", "claude", "openrouter", "unregistered"])("keyless route with SUGGESTION_PROVIDER=%s", async provider => {
  vi.stubEnv("SUGGESTION_PROVIDER", provider);
  vi.stubEnv("ANTHROPIC_API_KEY", undefined);
  vi.stubEnv("OPENROUTER_API_KEY", undefined);
  vi.stubEnv("OPENROUTER_MODEL", "test/model");
  const send = vi.fn(() => { throw new Error("unexpected provider call"); });
  vi.stubGlobal("fetch", send);

  const response = await POST(new Request("http://localhost/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }));
  const body = await response.json();
  if (provider === undefined || provider === "fake") {
    expect(response.status).toBe(200);
    expect(body.suggestion).toMatchObject({ documentId: request.documentId, original, replacement: original.replace("very ", "") });
  } else {
    expect(response.status).toBe(503);
    expect(body).toEqual({ error: { _tag: "GeneratorMisconfigured", message: provider === "unregistered"
      ? "Accepted providers: fake, openrouter, claude." : "Check the suggestion provider, model and credentials." } });
  }
  expect(send).not.toHaveBeenCalled();
});
