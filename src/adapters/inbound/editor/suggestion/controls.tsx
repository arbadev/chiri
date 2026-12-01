import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import type { FormEvent, KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { SuggestionRequestError } from "../../../../domain/errors";
import { MAX_INSTRUCTION_LENGTH } from "../../../../domain/limits";
import type { Session } from "../../../../domain/session";
import { copy } from "../copy";
import { selectionTarget, type SuggestionFlow } from "./flow";
import styles from "./suggestion.module.css";

const messages = {
  NoChangeSuggested: copy.noChange, GeneratorRefused: copy["error.refused"], GeneratorUnavailable: copy["error.unavailable"],
  GeneratorRateLimited: copy["error.rateLimited"], GeneratorMisconfigured: copy["error.misconfigured"],
  InvalidGeneratorOutput: copy["error.invalidOutput"], InvalidRequest: copy["error.invalidRequest"],
} satisfies Record<SuggestionRequestError["_tag"], string>;

export function shortcut(event: KeyboardEvent, flow: SuggestionFlow | null) {
  if (!flow || event.nativeEvent.isComposing) return;
  const tag = flow.current()._tag, mod = event.metaKey || event.ctrlKey;
  if (mod && event.key.toLowerCase() === "k" && tag === "idle") flow.ask();
  else if (mod && event.key === "Enter" && tag === "pending") flow.accept();
  else if (event.key === "Escape" && tag !== "idle") flow.close();
  else if (event.key === "Tab" && !event.shiftKey && tag !== "idle" && !flow.bar.contains(event.target as Node)) {
    flow.bar.querySelector<HTMLElement>(tag === "pending" || tag === "prompting" ? "input" : "button:not(:disabled)")?.focus();
  }
  else return;
  event.preventDefault();
  event.stopPropagation();
}

export function SuggestionControls({ editor, flow, session }: { editor: Editor; flow: SuggestionFlow; session: Session }) {
  const { _tag: tag } = session;
  if (tag === "idle") return <BubbleMenu editor={editor} updateDelay={0} options={{ placement: "top", offset: 8 }}
    shouldShow={({ view, state }) => view.hasFocus() && !state.selection.empty && !!selectionTarget(editor)}>
    <button type="button" data-testid="ask" className={`primary ${styles.ask}`} onMouseDown={e => e.preventDefault()} onClick={flow.ask}>{copy["ask.button"]}</button>
  </BubbleMenu>;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const instruction = new FormData(e.currentTarget).get("instruction");
    if (typeof instruction === "string" && instruction.trim()) void flow.request(tag === "prompting" ? "submit" : "refine", instruction.trim());
  };
  const button = (id: string, text: string, action: () => void, primary = false) => {
    const accept = id === "accept", escape = id === "cancel" || id === "reject" || id === "dismiss";
    return <button key={id} type="button" data-testid={id} className={primary ? "primary" : undefined} onClick={action}
      aria-keyshortcuts={accept ? "Control+Enter Meta+Enter" : escape ? "Escape" : undefined} aria-describedby={accept ? "suggestion-reason" : undefined}>
      {text}{(accept || escape) && <kbd aria-hidden="true">{copy[accept ? "key.accept" : "key.escape"]}</kbd>}
    </button>;
  };
  const field = (id: string, label: string) => <input name="instruction" maxLength={MAX_INSTRUCTION_LENGTH} data-testid={id} aria-label={label}
    aria-describedby={id === "refine" ? "suggestion-reason" : undefined} placeholder={label} autoFocus={id === "prompt"} />;
  let controls;
  switch (tag) {
    case "prompting": controls = <form className="action-bar" onSubmit={submit}>
      <div className={styles.promptLine}>
        {field("prompt", copy["ask.placeholder"])}
        <button type="submit" className="primary">{copy["ask.button"]}</button>
      </div>
      {([['improve', copy['ask.improve']], ['shorten', copy['ask.shorten']], ['tone', copy['ask.tone']]] as const).map(([id, label]) =>
        button(`quick-${id}`, label, () => void flow.request("submit", label)))}
      {button("cancel", copy["generating.cancel"], flow.close)}
    </form>; break;
    case "generating": controls = <div className="action-bar">
      <span role="status" aria-label={copy.generating}>{copy.generating}</span>{button("cancel", copy["generating.cancel"], flow.close)}
    </div>; break;
    case "pending": controls = <form className="action-bar" onSubmit={submit}>
      <span id="suggestion-reason" className={styles.rationale}>{session.suggestion.rationale}</span>
      {field("refine", copy["pending.refine.placeholder"])}
      {button("accept", copy["pending.accept"], flow.accept, true)}{button("reject", copy["pending.reject"], flow.close)}
    </form>; break;
    case "stale": controls = <div className="action-bar">
      <span data-testid="stale-notice" role="status" aria-label={copy["stale.notice"]} className={styles.rationale}>{copy["stale.notice"]}</span>
      <button data-testid="accept" type="button" disabled>{copy["pending.accept"]}<kbd aria-hidden="true">{copy["key.accept"]}</kbd></button>
      {button("regenerate", copy["stale.regenerate"], () => void flow.request("regenerate"), true)}{button("dismiss", copy["stale.dismiss"], flow.close)}
    </div>; break;
    case "failed": controls = <div className="action-bar">
      <div role={session.error._tag === "NoChangeSuggested" ? "status" : "alert"}
        aria-labelledby="suggestion-message" aria-describedby={session.error._tag === "NoChangeSuggested" && session.error.rationale ? "suggestion-reason" : undefined}
        className={styles.rationale}>
        <p id="suggestion-message" data-testid="failure-message">{session.error._tag === "InvalidRequest" && session.error.field === "markdown" ? copy["error.documentTooLong"] : messages[session.error._tag]}</p>
        {session.error._tag === "NoChangeSuggested" && session.error.rationale && <p id="suggestion-reason" className="caption">{session.error.rationale}</p>}
      </div>
      {button("retry", copy.retry, () => void flow.request("retry"))}{button("dismiss", copy["stale.dismiss"], flow.close)}
    </div>; break;
  }
  // Chromium otherwise flattens a noneditable group inside the document textbox.
  return createPortal(<div role="group" aria-label={copy.wordmark} tabIndex={-1}>{controls}</div>, flow.bar);
}
