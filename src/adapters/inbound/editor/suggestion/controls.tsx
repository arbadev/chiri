import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { type FormEvent, useLayoutEffect, useState } from "react";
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

export function shortcut(event: KeyboardEvent, flow: SuggestionFlow) {
  if (event.isComposing) return;
  const tag = flow.current()._tag, mod = event.metaKey || event.ctrlKey;
  const focusBar = (selector: string) => flow.bar.querySelector<HTMLElement>(selector)?.focus();
  if (mod && event.key.toLowerCase() === "k") {
    if (tag === "idle") flow.ask();
    else focusBar("input, button:not(:disabled)");
  }
  else if (mod && event.key === "Enter" && tag === "pending") flow.accept();
  else if (event.key === "Escape" && tag !== "idle") flow.close();
  else if (event.key === "Tab" && !event.shiftKey && tag !== "idle" && event.target instanceof Element && event.target.closest("[contenteditable=true]") && !flow.bar.contains(event.target)) {
    focusBar(tag === "pending" || tag === "prompting" ? "input" : "button:not(:disabled)");
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

export function SuggestionControls({ editor, flow, session }: { editor: Editor; flow: SuggestionFlow; session: Session }) {
  const { _tag: tag } = session;
  const idle = tag === "idle", prompting = tag === "prompting";
  const suggestion = "suggestion" in session ? session.suggestion : null;
  useLayoutEffect(() => {
    // Keep one plugin: a remount's delayed Strict Mode cleanup can remove the new menu.
    if (!idle) editor.commands.setMeta("selection-ask", "hide");
    else if (editor.view.hasFocus() && !editor.state.selection.empty && selectionTarget(editor)) {
      editor.commands.setMeta("selection-ask", "show");
      editor.commands.setMeta("selection-ask", "updatePosition");
    }
  }, [editor, idle]);
  useLayoutEffect(() => { if (prompting || suggestion) flow.reveal(prompting); }, [flow, prompting, suggestion]);
  return <>
    <BubbleMenu pluginKey="selection-ask" editor={editor} updateDelay={0} options={{ placement: "top", offset: 8 }}
      shouldShow={({ view, state }) => flow.current()._tag === "idle" && view.hasFocus() && !state.selection.empty && !!selectionTarget(editor)}>
      <button type="button" data-testid="ask" className={`primary ${styles.ask}`} title={copy["ask.open.tooltip"]} aria-keyshortcuts="Control+K Meta+K"
        onMouseDown={e => e.preventDefault()} onClick={flow.ask}>{copy["ask.open"]}<kbd aria-hidden="true">{copy["key.ask"]}</kbd></button>
    </BubbleMenu>
    {!idle && createPortal(<Actions key={tag} session={session} flow={flow} />, flow.bar)}
  </>;
}

function Actions({ session, flow }: { session: Exclude<Session, { _tag: "idle" }>; flow: SuggestionFlow }) {
  const { _tag: tag } = session;
  const [value, setValue] = useState(tag === "failed" ? session.attempt.instruction : "");
  const retryable = tag !== "failed" || (session.error._tag !== "GeneratorMisconfigured" && session.error._tag !== "InvalidRequest");
  const instruction = value.trim();
  const canSubmit = !!instruction && (retryable || (tag === "failed" && instruction !== session.attempt.instruction));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (canSubmit) void flow.request(tag === "failed" ? "retry" : tag === "prompting" ? "submit" : "refine", instruction);
  };
  const button = (id: string, text: string, action: () => void, primary = false) => {
    const accept = id === "accept", escape = id === "cancel" || id === "reject" || id === "dismiss";
    return <button key={id} type="button" data-testid={id} className={primary ? "primary" : undefined} onClick={action}
      aria-keyshortcuts={accept ? "Control+Enter Meta+Enter" : escape ? "Escape" : undefined} aria-describedby={accept ? "suggestion-reason" : undefined}>
      {text}{(accept || escape) && <kbd aria-hidden="true">{copy[accept ? "key.accept" : "key.escape"]}</kbd>}
    </button>;
  };
  const field = (id: string, label: string) => <input name="instruction" maxLength={MAX_INSTRUCTION_LENGTH} data-testid={id} aria-label={label}
    aria-describedby={tag === "pending" ? "suggestion-reason" : tag === "failed" ? "suggestion-message" : undefined}
    placeholder={label} value={value} onChange={e => setValue(e.target.value)} autoFocus={tag === "prompting"} />;
  let controls;
  switch (tag) {
    case "prompting": controls = <form className="action-bar" onSubmit={submit}>
      <div className={styles.promptLine}>
        {field("prompt", copy["ask.placeholder"])}
        <button type="submit" className="primary" disabled={!canSubmit}>{copy["ask.button"]}</button>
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
    case "failed": controls = <form className="action-bar" onSubmit={submit}>
      <div role={session.error._tag === "NoChangeSuggested" ? "status" : "alert"}
        aria-labelledby="suggestion-message" aria-describedby={session.error._tag === "NoChangeSuggested" && session.error.rationale ? "suggestion-reason" : undefined}
        className={styles.rationale}>
        <p id="suggestion-message" data-testid="failure-message">{session.error._tag === "InvalidRequest" && session.error.field === "markdown" ? copy["error.documentTooLong"] : messages[session.error._tag]}</p>
        {session.error._tag === "NoChangeSuggested" && session.error.rationale && <p id="suggestion-reason" className="caption">{session.error.rationale}</p>}
      </div>
      {field("refine", copy["ask.placeholder"])}
      <button type="submit" data-testid={retryable ? "retry" : undefined} disabled={!canSubmit}>{retryable ? copy.retry : copy["ask.button"]}</button>
      {button("dismiss", copy["stale.dismiss"], flow.close)}
    </form>; break;
  }
  // Chromium otherwise flattens a noneditable group inside the document textbox.
  return <div role="group" aria-label={copy.wordmark} tabIndex={-1}>{controls}</div>;
}
