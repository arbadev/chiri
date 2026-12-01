import { Effect } from "effect";
import { expect, test } from "vitest";
import { GeneratorRateLimited } from "../../src/domain/errors";
import { MAX_TARGET_LENGTH } from "../../src/domain/limits";
import { decodeSuggestionRequest } from "../../src/domain/request";
import { transition } from "../../src/domain/session";
import { document, request, suggestion, target } from "../fixtures/eng-2";

test("focus is an optional bounded plain-text hint, not another Markdown range", () => {
  expect(Effect.runSync(decodeSuggestionRequest(request))).not.toHaveProperty("focus");
  for (const focus of ["x", "  **not a Markdown offset**  ", "a".repeat(MAX_TARGET_LENGTH)]) {
    expect(Effect.runSync(decodeSuggestionRequest({ ...request, focus })).focus).toBe(focus);
  }
  for (const focus of ["", null, 3, "a".repeat(MAX_TARGET_LENGTH + 1)]) {
    expect(Effect.runSync(Effect.flip(decodeSuggestionRequest({ ...request, focus })))).toMatchObject({ _tag: "InvalidRequest", field: "focus" });
  }
});

test("submit, refine, retry and stale regenerate retain the Ask focus, even when discarding old history", () => {
  const focus = "very important", requestId = "first", instruction = "Shorten";
  const ask = transition({ _tag: "idle" }, { _tag: "ask", target, focus });
  const sent = transition(ask, { _tag: "submit", requestId, instruction });
  const pending = transition(sent, { _tag: "received", requestId, suggestion, document });
  const refine = transition(pending, { _tag: "refine", requestId: "followup", instruction });
  const failed = transition(refine, { _tag: "failure", requestId: "followup", error: new GeneratorRateLimited() });
  const retry = transition(failed, { _tag: "retry", requestId: "retry", resetHistory: true });
  const stale = transition(pending, { _tag: "documentChanged" });
  const mapped = { from: target.from + 2, to: target.to + 2 };
  const regenerate = transition(stale, { _tag: "regenerate", requestId: "regenerate", target: mapped, resetHistory: true });
  for (const attempt of [sent, refine, retry, regenerate]) expect(attempt).toMatchObject({ _tag: "generating", attempt: { focus } });
  expect(regenerate).toMatchObject({ attempt: { target: mapped, history: [] } });
  expect(transition(ask, { _tag: "submit", requestId, instruction, target: mapped })).toMatchObject({ attempt: { target: mapped, focus } });
});
