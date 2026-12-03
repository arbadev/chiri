import type { SuggestionRequestError } from "./errors";
import { isStale } from "./document";
import { MAX_HISTORY_TURNS } from "./limits";
import type { Document, Suggestion, TextRange, Turn } from "./model";

type Focus = { readonly focus?: string | undefined };
type Diff = Focus & { readonly _tag: "pending" | "stale"; readonly suggestion: Suggestion };
type Attempt = Focus & {
  readonly requestId: string;
  readonly target: TextRange;
  readonly instruction: string;
  readonly history: ReadonlyArray<Turn>;
  readonly previous?: Diff;
};
export type Session =
  | { readonly _tag: "idle" }
  | (Focus & { readonly _tag: "prompting"; readonly target: TextRange })
  | { readonly _tag: "generating"; readonly attempt: Attempt }
  | Diff
  | { readonly _tag: "failed"; readonly attempt: Attempt; readonly error: SuggestionRequestError };

export type SessionEvent =
  | (Focus & { readonly _tag: "ask"; readonly target: TextRange })
  | { readonly _tag: "regenerate"; readonly target: TextRange; readonly requestId: string; readonly resetHistory?: boolean; readonly instruction?: string }
  | { readonly _tag: "submit" | "refine"; readonly instruction: string; readonly requestId: string; readonly target?: TextRange }
  | { readonly _tag: "retry"; readonly requestId: string; readonly target?: TextRange; readonly instruction?: string; readonly resetHistory?: boolean }
  | { readonly _tag: "received"; readonly requestId: string; readonly suggestion: Suggestion; readonly document: Document }
  | { readonly _tag: "failure"; readonly requestId: string; readonly error: SuggestionRequestError }
  | { readonly _tag: "accept" | "reject" | "documentChanged" | "cancel" | "dismiss" };

const idle = { _tag: "idle" } as const;

export function transition(state: Session, event: SessionEvent): Session {
  switch (state._tag) {
    case "idle":
      if (event._tag === "ask") return { _tag: "prompting", target: event.target, focus: event.focus };
      break;
    case "prompting":
      if (event._tag === "submit") return { _tag: "generating", attempt: {
        requestId: event.requestId,
        target: event.target ?? state.target,
        focus: state.focus,
        instruction: event.instruction,
        history: [],
      } };
      if (event._tag === "cancel") return idle;
      break;
    case "generating":
      if ((event._tag === "received" || event._tag === "failure") && event.requestId !== state.attempt.requestId) return state;
      if (event._tag === "received") return {
        _tag: isStale(event.suggestion, event.document) ? "stale" : "pending",
        suggestion: event.suggestion,
        focus: state.attempt.focus,
      };
      if (event._tag === "failure") return { _tag: "failed", attempt: state.attempt, error: event.error };
      if (event._tag === "cancel") return state.attempt.previous ?? idle;
      break;
    case "pending": {
      if (event._tag === "accept" || event._tag === "reject") return idle;
      if (event._tag === "documentChanged") return { ...state, _tag: "stale" };
      if (event._tag === "refine") {
        const { target, history, instruction, replacement } = state.suggestion;
        return { _tag: "generating", attempt: {
          requestId: event.requestId,
          target,
          focus: state.focus,
          instruction: event.instruction,
          history: [...history, { instruction, replacement }].slice(-MAX_HISTORY_TURNS),
          previous: state,
        } };
      }
      break;
    }
    case "stale":
      if (event._tag === "dismiss") return idle;
      if (event._tag === "regenerate") return { _tag: "generating", attempt: {
        requestId: event.requestId,
        target: event.target,
        focus: state.focus,
        instruction: event.instruction ?? state.suggestion.instruction,
        history: event.resetHistory ? [] : state.suggestion.history,
      } };
      break;
    case "failed":
      if (event._tag === "retry") return { _tag: "generating", attempt: {
        ...state.attempt,
        requestId: event.requestId,
        target: event.target ?? state.attempt.target,
        instruction: event.instruction ?? state.attempt.instruction,
        history: event.resetHistory ? [] : state.attempt.history,
      } };
      if (event._tag === "dismiss") return state.attempt.previous ?? idle;
      break;
  }
  // A cancelled or failed refinement must not re-enable Accept on a superseded draft.
  if (event._tag === "documentChanged" && (state._tag === "generating" || state._tag === "failed") && state.attempt.previous?._tag === "pending") {
    return { ...state, attempt: {
      ...state.attempt,
      previous: { ...state.attempt.previous, _tag: "stale" },
    } };
  }
  return state;
}
