import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { type FormEvent, useLayoutEffect, useRef, useState } from "react";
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
  // While saving is blocked the bar's first stop is the line that says why: typed there, nothing closes or lands in the text.
  const focusBar = (selector: string) =>
    (flow.bar.querySelector<HTMLElement>('[data-testid="save-blocked"]') ?? flow.bar.querySelector<HTMLElement>(selector))?.focus();
  if (mod && event.key.toLowerCase() === "k") {
    if (tag === "idle") flow.ask();
    else focusBar("input, button:not(:disabled)");
  }
  else if (mod && event.key === "Enter" && tag === "pending") flow.accept();
  else if (event.key === "Escape" && tag !== "idle") flow.close();
  else if (event.key === "Tab" && !event.shiftKey && tag !== "idle" && event.target instanceof Element &&
      event.target.closest("[contenteditable=true]") && !flow.bar.contains(event.target)) {
    focusBar(tag === "pending" || tag === "prompting" ? "input" : "button:not(:disabled)");
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

export function SuggestionControls({ editor, flow, session, blocked }: { editor: Editor; flow: SuggestionFlow; session: Session; blocked: boolean }) {
  const { _tag: tag } = session;
  const idle = tag === "idle", prompting = tag === "prompting";
  const suggestion = "suggestion" in session ? session.suggestion : null;
  const menu = useRef<HTMLDivElement>(null);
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
    {/* Each time the plugin builds its view it makes this wrapper a tab stop; with text selected, Tab goes straight to Ask AI. */}
    <BubbleMenu ref={menu} pluginKey="selection-ask" editor={editor} updateDelay={0}
      options={{ placement: "top", offset: 8, onShow: () => { menu.current!.tabIndex = -1; } }}
      // Focus on Ask AI itself also counts, as in Tiptap's own default: a late update must not hide the button under the writer's Tab.
      shouldShow={({ view, state, element }) => flow.current()._tag === "idle" &&
        (view.hasFocus() || element.contains(document.activeElement)) && !state.selection.empty && !!selectionTarget(editor)}>
      <button type="button" data-testid="ask" className={`primary ${styles.ask}`} title={copy["ask.open.tooltip"]} aria-keyshortcuts="Control+K Meta+K"
        onMouseDown={e => e.preventDefault()} onClick={flow.ask}>{copy["ask.open"]}<kbd aria-hidden="true">{copy["key.ask"]}</kbd></button>
    </BubbleMenu>
    {!idle && createPortal(<Actions key={tag} session={session} flow={flow} blocked={blocked} />, flow.bar)}
  </>;
}

function Actions({ session, flow, blocked }: { session: Exclude<Session, { _tag: "idle" }>; flow: SuggestionFlow; blocked: boolean }) {
  const { _tag: tag } = session;
  const [value, setValue] = useState(tag === "failed" ? session.attempt.instruction : "");
  // What saves or sends would fail while saving is blocked: it waits here. A prompt keeps closing as before.
  const waits = blocked && tag !== "prompting";
  const line = useRef<HTMLParagraphElement>(null);
  // Chrome leaves focus on a control that becomes disabled: hand it to the line that says why.
  useLayoutEffect(() => {
    if (waits && document.activeElement?.matches(":disabled") && flow.bar.contains(document.activeElement)) line.current?.focus();
  }, [waits, flow]);
  const retryable = tag !== "failed" || (session.error._tag !== "GeneratorMisconfigured" && session.error._tag !== "InvalidRequest");
  const instruction = value.trim();
  const canSubmit = !waits && !!instruction && (retryable || (tag === "failed" && instruction !== session.attempt.instruction));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (canSubmit) void flow.request(tag === "failed" ? "retry" : tag === "prompting" ? "submit" : "refine", instruction);
  };
  // A control that waits says why, also to a screen reader that comes across it disabled.
  const described = (...ids: (string | false)[]) => ids.filter(Boolean).join(" ") || undefined;
  const button = (id: string, text: string, action: () => void, primary = false, disabled = false) => {
    const accept = id === "accept", escape = id === "cancel" || id === "reject" || id === "dismiss";
    return <button key={id} type="button" data-testid={id} className={primary ? "primary" : undefined} onClick={action} disabled={disabled}
      aria-keyshortcuts={accept ? "Control+Enter Meta+Enter" : escape ? "Escape" : undefined}
      aria-describedby={described(accept && "suggestion-reason", disabled && "suggestion-blocked")}>
      {text}{(accept || escape) && <kbd aria-hidden="true">{copy[accept ? "key.accept" : "key.escape"]}</kbd>}
    </button>;
  };
  const field = (id: string, label: string) => <input name="instruction" maxLength={MAX_INSTRUCTION_LENGTH} data-testid={id} aria-label={label}
    aria-describedby={described(tag === "pending" && "suggestion-reason", tag === "failed" && "suggestion-message", waits && "suggestion-blocked")}
    placeholder={label} value={value} onChange={e => setValue(e.target.value)} autoFocus={tag === "prompting"} disabled={waits} />;
  // Space on the focused line would scroll the page away from the bar.
  const why = waits && <p ref={line} id="suggestion-blocked" className={styles.rationale} data-testid="save-blocked" tabIndex={-1}
    onKeyDown={e => { if (e.key === " ") e.preventDefault(); }}>{copy["save.blocked"]}</p>;
  const show = "suggestion" in session && flow.arrivedQuietly(session.suggestion) && button("show", copy["pending.show"], flow.show);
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
      {why}
      {field("refine", copy["pending.refine.placeholder"])}
      {show}
      {button("accept", copy["pending.accept"], flow.accept, true, waits)}{button("reject", copy["pending.reject"], flow.close)}
    </form>; break;
    case "stale": controls = <div className="action-bar">
      <span data-testid="stale-notice" role="status" aria-label={copy["stale.notice"]} className={styles.rationale}>{copy["stale.notice"]}</span>
      {why}
      {show}
      <button data-testid="accept" type="button" disabled>{copy["pending.accept"]}<kbd aria-hidden="true">{copy["key.accept"]}</kbd></button>
      {button("regenerate", copy["stale.regenerate"], () => void flow.request("regenerate"), true, waits)}{button("dismiss", copy["stale.dismiss"], flow.close)}
    </div>; break;
    case "failed": controls = <form className="action-bar" onSubmit={submit}>
      <div role={session.error._tag === "NoChangeSuggested" ? "status" : "alert"}
        aria-labelledby="suggestion-message"
        aria-describedby={session.error._tag === "NoChangeSuggested" && session.error.rationale ? "suggestion-reason" : undefined}
        className={styles.rationale}>
        <p id="suggestion-message" data-testid="failure-message">
          {session.error._tag === "InvalidRequest" && session.error.field === "markdown" ? copy["error.documentTooLong"] : messages[session.error._tag]}
        </p>
        {session.error._tag === "NoChangeSuggested" && session.error.rationale && <p id="suggestion-reason" className="caption">{session.error.rationale}</p>}
      </div>
      {why}
      {field("refine", copy["ask.placeholder"])}
      <button type="submit" data-testid={retryable ? "retry" : undefined} disabled={!canSubmit}
        aria-describedby={described(waits && "suggestion-blocked")}>{retryable ? copy.retry : copy["ask.button"]}</button>
      {button("dismiss", copy["stale.dismiss"], flow.close)}
    </form>; break;
  }
  // Chromium otherwise flattens a noneditable group inside the document textbox.
  return <div role="group" aria-label={copy.wordmark} tabIndex={-1}>{controls}</div>;
}
