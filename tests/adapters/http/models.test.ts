import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET } from "../../../src/app/api/models/route";
import { POST } from "../../../src/app/api/suggestions/route";
import { request } from "../../fixtures/eng-2";
import canned from "../../fixtures/providers/openrouter/completions.json";

const first = "openai/gpt-6-luna", second = "test/second:free";
const send = vi.fn<typeof fetch>(async () => Response.json({ ...canned.success, model: "test/served" }));
const ask = (model?: string) => POST(new Request("http://localhost/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...request, model }) }));

beforeEach(() => {
  vi.stubEnv("SUGGESTION_PROVIDER", "openrouter");
  vi.stubEnv("OPENROUTER_MODEL", "ignored/single");
  vi.stubEnv("OPENROUTER_EFFORT", "high");
  vi.stubEnv("OPENROUTER_MODELS", `${first}@none, ${second}`);
  vi.stubEnv("OPENROUTER_API_KEY", "test-sentinel");
  vi.stubGlobal("fetch", send.mockClear());
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("GET lists only public model ids and labels, default first, without the key or a network call", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", undefined);
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("private");
  expect(await response.json()).toEqual({ provider: "OpenRouter", default: first, models: [{ id: first, name: "GPT Luna" }, { id: second, name: second }] });
  expect(send).not.toHaveBeenCalled();
});

test.each([":free", ":batch", ":tee"])("an OpenRouter variant (%s) is not a reasoning effort", async variant => {
  const id = `test/model${variant}`;
  vi.stubEnv("OPENROUTER_MODELS", `${id}@low`);
  expect((await GET()).status).toBe(200);
  expect((await ask(id)).status).toBe(200);
  expect(JSON.parse(String(send.mock.calls[0]![1]?.body))).toMatchObject({ model: id, reasoning: { effort: "low" } });
});

test.each([undefined, first, second])("a chosen model (or the first by default) has only its own effort: %s", async model => {
  const response = await ask(model);
  expect(response.status).toBe(200);
  expect((await response.json()).suggestion.model).toBe("test/served");
  expect(send).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(send.mock.calls[0]![1]?.body));
  expect(body.model).toBe(model ?? first);
  if (model === second) expect(body).not.toHaveProperty("reasoning");
  else expect(body.reasoning).toEqual({ effort: "none" });
});

test.each(["", " ", "test/one,", "no-provider", "test/one@", "test/one@@low", "test/one@unknown", "test/one@low,test/one@none", "test/test-sentinel"])(
  "a malformed offer list is misconfiguration, never the single-model fallback (%#)", async list => {
    vi.stubEnv("OPENROUTER_MODELS", list);
    for (const response of [await GET(), await ask()]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: { _tag: "GeneratorMisconfigured", message: "Check the suggestion provider, model and credentials." } });
    }
    expect(send).not.toHaveBeenCalled();
  },
);

test.each(["claude", "openrouter"])("%s refuses a misplaced credential even when its key is absent or different", async provider => {
  const keySetting = provider === "claude" ? "ANTHROPIC_API_KEY" : "OPENROUTER_API_KEY";
  const misplaced = ["sk", provider === "claude" ? "ant" : "or-v1", "x".repeat(32)].join("-");
  vi.stubEnv("SUGGESTION_PROVIDER", provider);
  vi.stubEnv("OPENROUTER_MODELS", undefined);
  vi.stubEnv(provider === "claude" ? "CLAUDE_MODEL" : "OPENROUTER_MODEL", misplaced);
  for (const key of [undefined, "different-sentinel"]) {
    vi.stubEnv(keySetting, key);
    for (const response of [await GET(), await ask()]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: { _tag: "GeneratorMisconfigured", message: "Check the suggestion provider, model and credentials." } });
    }
  }
  expect(send).not.toHaveBeenCalled();
  expect(JSON.stringify(vi.mocked(console.log).mock.calls).includes(misplaced)).toBe(false);
});

test("Claude shares its safe configured default between listing and generation", async () => {
  vi.stubEnv("SUGGESTION_PROVIDER", "claude");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-claude");
  vi.stubEnv("CLAUDE_MODEL", "model-test-sentinel");
  expect((await GET()).status).toBe(503);
  expect((await ask()).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
});

test("a configured list failure during membership validation is not logged as generation", async () => {
  vi.stubEnv("OPENROUTER_MODELS", "test/invalid@");
  expect((await ask(first)).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
  expect(console.log).not.toHaveBeenCalled();
});

test.each(["not/offered", "test/no spaces", "test/m@high", `a/${"b".repeat(199)}`, ""])("shape and membership refusals are indistinguishable before HTTP (%#)", async model => {
  const response = await ask(model);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { _tag: "InvalidRequest", message: "Invalid model." } });
  expect(send).not.toHaveBeenCalled();
  expect(console.log).not.toHaveBeenCalled();
});

test.each([["fake", "Demo mode", "deterministic-fake", "Demo mode"], ["claude", "Claude", "claude-haiku-5-5", "Claude Haiku 5.5"],
  ["openrouter", "OpenRouter", "ignored/single", "ignored/single"]])("%s exposes only its configured single model", async (provider, label, id, name) => {
  vi.stubEnv("SUGGESTION_PROVIDER", provider);
  vi.stubEnv("CLAUDE_MODEL", id);
  vi.stubEnv("OPENROUTER_MODELS", undefined);
  expect(await (await GET()).json()).toEqual({ provider: label, default: id, models: [{ id, name }] });
  expect((await ask("not/offered")).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});
