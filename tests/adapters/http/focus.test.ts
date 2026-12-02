import { expect, test } from "vitest";
import { makeSuggestionHandler } from "../../../src/adapters/inbound/http/handler";
import { FakeSuggestionGenerator } from "../../../src/adapters/outbound/suggestion/fake";
import { request } from "../../fixtures/eng-2";

test("an invalid focus gets a field-only 400, not a full-block edit or echoed private text", async () => {
  const post = makeSuggestionHandler(() => ({ name: "fake", layer: FakeSuggestionGenerator }));
  const response = await post(new Request("http://localhost/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...request, focus: { quote: "private phrase" } }) }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { _tag: "InvalidRequest", message: "Invalid focus." } });
});
