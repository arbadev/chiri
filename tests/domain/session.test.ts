import { expect, test } from "vitest";
import { GeneratorRefused } from "../../src/domain/errors";
import { MAX_HISTORY_TURNS } from "../../src/domain/limits";
import { Revision } from "../../src/domain/model";
import { transition, type Session, type SessionEvent } from "../../src/domain/session";
import { document, suggestion, target } from "../fixtures/eng-2";

const idle = { _tag: "idle" } as const;
const prompting = { _tag: "prompting", target } as const;
const requestId = "first";
const attempt = { requestId, target, instruction: suggestion.instruction, history: [] };
const generating = { _tag: "generating", attempt } as const;
const pending = { _tag: "pending", suggestion } as const;
const stale = { _tag: "stale", suggestion } as const;
const error = new GeneratorRefused();
const failed = { _tag: "failed", attempt, error } as const;
const turn = { instruction: suggestion.instruction, replacement: suggestion.replacement };
const refining = { _tag: "generating", attempt: { ...attempt, requestId: "refinement", instruction: "Shorter", history: [turn], previous: pending } } as const;
const refineFailed = { _tag: "failed", attempt: refining.attempt, error } as const;
const remapped = { from: 0, to: 1 };

const cases: ReadonlyArray<readonly [Session, SessionEvent, Session]> = [
  [idle, { _tag: "ask", target }, prompting],
  [prompting, { _tag: "submit", requestId, instruction: suggestion.instruction }, generating],
  [prompting, { _tag: "cancel" }, idle],
  [generating, { _tag: "received", requestId, suggestion, document }, pending],
  [generating, { _tag: "received", requestId, suggestion, document: { ...document, revision: Revision.make(4) } }, stale],
  [generating, { _tag: "failure", requestId, error }, failed],
  [generating, { _tag: "cancel" }, idle],
  [refining, { _tag: "cancel" }, pending],
  [pending, { _tag: "accept" }, idle], [pending, { _tag: "reject" }, idle],
  [pending, { _tag: "refine", requestId: "refinement", instruction: "Shorter" }, refining],
  [pending, { _tag: "documentChanged" }, stale],
  [stale, { _tag: "regenerate", requestId: "regenerated", target: remapped }, { ...generating, attempt: { ...attempt, requestId: "regenerated", target: remapped } }],
  [stale, { _tag: "dismiss" }, idle],
  [failed, { _tag: "retry", requestId: "retried" }, { ...generating, attempt: { ...attempt, requestId: "retried" } }],
  [failed, { _tag: "dismiss" }, idle],
  [refining, { _tag: "failure", requestId: "refinement", error }, refineFailed],
  [refineFailed, { _tag: "dismiss" }, pending],
  [refineFailed, { _tag: "retry", requestId: "retried" }, { ...refining, attempt: { ...refining.attempt, requestId: "retried" } }],
];
for (const [before, event, after] of cases) {
  test(`${before._tag} + ${event._tag} → ${after._tag}${"attempt" in before && before.attempt.previous ? " (refine)" : ""}`, () => {
    expect(transition(before, event)).toEqual(after);
  });
}

test("every inapplicable event returns the identical state (including accept while stale)", () => {
  const states = [idle, prompting, generating, pending, stale, failed];
  for (const state of states) {
    for (const [,event] of cases) {
      if (!cases.some(([before, legal]) => before._tag === state._tag && legal._tag === event._tag)) {
        expect(transition(state, event)).toBe(state);
      }
    }
  }
});

test("late success and failure from a cancelled request cannot settle a new request at the same revision", () => {
  const cancelled = transition(generating, { _tag: "cancel" });
  const asking = transition(cancelled, { _tag: "ask", target: remapped });
  const active = transition(asking, { _tag: "submit", requestId: "second", instruction: "Edit the new target" });
  expect(transition(active, { _tag: "received", requestId, suggestion, document })).toBe(active);
  expect(transition(active, { _tag: "failure", requestId, error })).toBe(active);
  expect(transition(active, { _tag: "failure", requestId: "second", error })._tag).toBe("failed");
});

test("cancelling or dismissing a refinement after an edit never resurrects an applicable diff", () => {
  expect(transition(transition(refining, { _tag: "documentChanged" }), { _tag: "cancel" })).toEqual(stale);
  expect(transition(transition(refineFailed, { _tag: "documentChanged" }), { _tag: "dismiss" })).toEqual(stale);
});

test("retry after a target edit drops old replacements but keeps the refinement instruction", () => {
  const retry = transition(refineFailed, { _tag: "retry", requestId: "again", resetHistory: true });
  expect(retry).toMatchObject({ _tag: "generating", attempt: { instruction: "Shorter", history: [] } });
});

test("a failed idea retries on the writer's newly filled passage; losing that passage cancels the edit", () => {
  const blank = { from: 8, to: 8, emptyLine: true } as const, filled = { from: 8, to: 9 };
  const asking = transition(idle, { _tag: "ask", target: blank });
  const sent = transition(asking, { _tag: "submit", requestId, instruction: "Label the jars" });
  const failedIdea = transition(sent, { _tag: "failure", requestId, error });
  const edit = transition(failedIdea, { _tag: "retry", requestId: "again", target: filled });
  expect(edit).toMatchObject({ _tag: "generating", attempt: { instruction: "Label the jars", target: filled } });
  // The editor signals cancel when the mapped edit passage is gone; a late reply must not return it.
  const gone = transition(edit, { _tag: "cancel" });
  expect(gone).toEqual(idle);
  expect(transition(gone, { _tag: "received", requestId: "again", suggestion, document })).toBe(gone);
});

test.each([[undefined, false], [undefined, true], ["Warmer", false], ["Warmer", true]] as const)(
  "regenerating an out-of-date suggestion asks with the typed words (%s) or the original, and drops history only when reset (%s)", (instruction, resetHistory) => {
    const asked = { ...stale, suggestion: { ...suggestion, history: [turn] } };
    expect(transition(asked, { _tag: "regenerate", requestId: "again", target: remapped, resetHistory, ...(instruction && { instruction }) })).toEqual({
      _tag: "generating", attempt: { requestId: "again", target: remapped, instruction: instruction ?? suggestion.instruction, history: resetHistory ? [] : [turn] },
    });
  },
);

test("rephrasing a failed refinement changes only its instruction and request id", () => {
  expect(transition(refineFailed, { _tag: "retry", requestId: "edited", instruction: "Clearer" })).toEqual({
    ...refining, attempt: { ...refining.attempt, requestId: "edited", instruction: "Clearer" },
  });
});

test("refinement carries the five most recent instruction/replacement pairs", () => {
  const history = Array.from({ length: MAX_HISTORY_TURNS }, (_, i) => ({ ...turn, instruction: `edit ${i}` }));
  const next = transition({ ...pending, suggestion: { ...suggestion, history } }, { _tag: "refine", requestId: "again", instruction: "Again" });
  expect(next).toMatchObject({ _tag: "generating", attempt: { history: [...history.slice(1), turn] } });
});
