import { expect, test } from "vitest";
import { GeneratorRefused } from "../../src/domain/errors";
import { MAX_HISTORY_TURNS } from "../../src/domain/limits";
import { Revision } from "../../src/domain/model";
import { transition, type Session, type SessionEvent } from "../../src/domain/session";
import { document, suggestion, target } from "../fixtures/eng-2";

const idle = { _tag: "idle" } as const;
const prompting = { _tag: "prompting", target } as const;
const attempt = { target, instruction: suggestion.instruction, history: [] };
const generating = { _tag: "generating", attempt } as const;
const pending = { _tag: "pending", suggestion } as const;
const stale = { _tag: "stale", suggestion } as const;
const error = new GeneratorRefused();
const failed = { _tag: "failed", attempt, error } as const;
const turn = { instruction: suggestion.instruction, replacement: suggestion.replacement };
const refining = { _tag: "generating", attempt: { ...attempt, instruction: "Shorter", history: [turn], previous: pending } } as const;
const refineFailed = { _tag: "failed", attempt: refining.attempt, error } as const;
const remapped = { from: 0, to: 1 };

const cases: ReadonlyArray<readonly [Session, SessionEvent, Session]> = [
  [idle, { _tag: "ask", target }, prompting],
  [prompting, { _tag: "submit", instruction: suggestion.instruction }, generating],
  [prompting, { _tag: "cancel" }, idle],
  [generating, { _tag: "received", suggestion, document }, pending],
  [generating, { _tag: "received", suggestion, document: { ...document, revision: Revision.make(4) } }, stale],
  [generating, { _tag: "failure", error }, failed],
  [generating, { _tag: "cancel" }, idle],
  [refining, { _tag: "cancel" }, pending],
  [pending, { _tag: "accept" }, idle], [pending, { _tag: "reject" }, idle],
  [pending, { _tag: "refine", instruction: "Shorter" }, refining],
  [pending, { _tag: "documentChanged" }, stale],
  [stale, { _tag: "regenerate", target: remapped }, { ...generating, attempt: { ...attempt, target: remapped } }],
  [stale, { _tag: "dismiss" }, idle],
  [failed, { _tag: "retry" }, generating], [failed, { _tag: "dismiss" }, idle],
  [refining, { _tag: "failure", error }, refineFailed],
  [refineFailed, { _tag: "dismiss" }, pending], [refineFailed, { _tag: "retry" }, refining],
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

test("cancelling or dismissing a refinement after an edit never resurrects an applicable diff", () => {
  expect(transition(transition(refining, { _tag: "documentChanged" }), { _tag: "cancel" })).toEqual(stale);
  expect(transition(transition(refineFailed, { _tag: "documentChanged" }), { _tag: "dismiss" })).toEqual(stale);
});

test("refinement carries the five most recent instruction/replacement pairs", () => {
  const history = Array.from({ length: MAX_HISTORY_TURNS }, (_, i) => ({ ...turn, instruction: `edit ${i}` }));
  const next = transition({ ...pending, suggestion: { ...suggestion, history } }, { _tag: "refine", instruction: "Again" });
  expect(next).toMatchObject({ _tag: "generating", attempt: { history: [...history.slice(1), turn] } });
});
