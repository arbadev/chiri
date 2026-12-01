import type { DecorationSet } from "@tiptap/pm/view";
import type { TextRange } from "../../../../domain/model";
import { transition, type Session, type SessionEvent } from "../../../../domain/session";

export type Attempt = Extract<Session, { _tag: "generating" }>["attempt"];

// React and editor transactions share this synchronous cursor; an edit must disable Accept before the next render.
export function wireSession(changed: (state: Session, event: SessionEvent, drawing?: { range?: TextRange; diff?: DecorationSet }) => void,
  generate: (attempt: Attempt, signal: AbortSignal, event: SessionEvent) => void) {
  let state: Session = { _tag: "idle" };
  let controller: AbortController | undefined;
  return {
    current: () => state,
    dispatch(event: SessionEvent, drawing?: Parameters<typeof changed>[2]) {
      const before = state;
      state = transition(before, event);
      if (state === before) return;
      changed(state, event, drawing);
      if (state._tag === "generating" && before._tag === "generating" && before.attempt.requestId === state.attempt.requestId) return;
      controller?.abort();
      if (state._tag === "generating") {
        controller = new AbortController();
        generate(state.attempt, controller.signal, event);
      }
    },
    destroy: () => controller?.abort(),
  };
}
