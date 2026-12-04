import type { Editor, EditorEvents } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { type FormEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CommandId, CommandPlace } from "../../../../domain/commands";
import type { SuggestionRequestError } from "../../../../domain/errors";
import { MAX_INSTRUCTION_LENGTH } from "../../../../domain/limits";
import type { Suggestion } from "../../../../domain/model";
import type { Session } from "../../../../domain/session";
import { commandCopy, copy } from "../copy";
import { commandKey, plainKey } from "../keys";
import { Menu } from "../menu";
import { suggestionModelName } from "./client";
import { commandRow, useCommands } from "./commands";
import { selectionTarget, type SuggestionFlow } from "./flow";
import styles from "./suggestion.module.css";

const messages = {
  NoChangeSuggested: copy.noChange, GeneratorRefused: copy["error.refused"], GeneratorUnavailable: copy["error.unavailable"],
  GeneratorRateLimited: copy["error.rateLimited"], GeneratorMisconfigured: copy["error.misconfigured"],
  InvalidGeneratorOutput: copy["error.invalidOutput"], InvalidRequest: copy["error.invalidRequest"],
} satisfies Record<SuggestionRequestError["_tag"], string>;

// While saving is blocked the bar's first stop is the line that says why: typed there, nothing closes or lands in the text.
const focusBar = (flow: SuggestionFlow, selector: string, options?: FocusOptions) =>
  (flow.bar.querySelector<HTMLElement>('[data-testid="save-blocked"]') ?? flow.bar.querySelector<HTMLElement>(selector))?.focus(options);
const regenerate = '[data-testid="regenerate"]:not(:disabled), input[aria-invalid="true"]';
const resumeBar = (flow: SuggestionFlow, tag: Session["_tag"]) =>
  focusBar(flow, tag === "stale" ? ".action-bar" : "input", { focusVisible: true });

export function shortcut(event: KeyboardEvent, flow: SuggestionFlow) {
  const tag = flow.current()._tag, mod = commandKey(event);
  if (mod && event.key.toLowerCase() === "k") {
    if (!event.repeat) {
      if (tag === "idle") flow.ask();
      // Out of date, Regenerate comes first; it asks with the words in the field too.
      else if (!(tag === "stale" && document.activeElement === flow.bar.querySelector("input")))
        focusBar(flow, tag === "stale" ? regenerate : "input, button:not(:disabled)");
    }
  }
  // While a bar is open Ctrl/⌘ Enter is Accept or nothing, never Tiptap's line break over the selection.
  else if (mod && event.key === "Enter" && tag !== "idle") { if (tag === "pending" && !event.repeat) flow.accept(); }
  // With the command list up in Refine or Rephrase, Esc is the list's: it closes the list and keeps the suggestion.
  else if (plainKey(event) && event.key === "Escape" && tag !== "idle") {
    if (tag !== "prompting" && event.target instanceof HTMLElement && event.target.matches("[data-commands]")) return;
    if (!event.repeat) flow.close();
  }
  else if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey && tag !== "idle" && event.target instanceof HTMLElement) {
    const fromBar = flow.bar.contains(event.target), show = flow.bar.querySelector<HTMLButtonElement>("[data-floating-show]");
    if (!event.shiftKey && !fromBar && event.target.closest("[contenteditable=true]")) {
      if (show) show.focus({ preventScroll: true });
      else focusBar(flow, tag === "stale" ? regenerate : tag === "pending" || tag === "prompting" ? "input" : "button:not(:disabled)");
    } else if (!event.shiftKey && tag === "stale" && event.target.matches(".action-bar")) focusBar(flow, regenerate);
    else if (event.shiftKey && tag === "stale" && event.target.matches('[data-testid="regenerate"]')) focusBar(flow, "input");
    else if (event.shiftKey && fromBar && (event.target.tabIndex === -1 || event.target === show ||
        event.target === flow.bar.querySelector("input:not(:disabled), button:not(:disabled)"))) flow.focusText();
    else return;
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

const askMenu = "selection-ask", emptyLineDwell = 180;
const askTitle = (description: string) => `${description} (${copy["key.ask"]})`;
const emptyLine = ({ selection: { empty, $from } }: Editor["state"]) =>
  empty && $from.depth === 1 && $from.parent.type.name === "paragraph" && !$from.parent.content.size;
const sameSpot = (before: Editor["state"] | null, after: Editor["state"]) =>
  !!before && before.doc === after.doc && before.selection.eq(after.selection);

function showAsk(editor: Editor) {
  editor.commands.setMeta(askMenu, "show");
  editor.commands.setMeta(askMenu, "updatePosition");
}

// Use the paper's right margin when it fits; only a blank paragraph has room inside the writing column.
function askAnchor(editor: Editor, button: HTMLButtonElement) {
  const { view } = editor, { from, to, empty } = view.state.selection, gap = 8;
  button.classList.toggle("primary", !empty);
  button.title = askTitle(copy[empty ? "ask.idea" : "ask.open.tooltip"]);
  const first = view.coordsAtPos(from), last = empty ? first : view.coordsAtPos(to, -1), text = view.dom.getBoundingClientRect();
  const page = document.documentElement.clientWidth, sheet = view.dom.closest("main")?.getBoundingClientRect() ?? text;
  const masthead = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0, top = masthead + gap;
  const room = Math.min(sheet.right, page) - text.right - 2 * gap;
  const hint = button.querySelector("kbd")!;
  hint.hidden = false;
  let width = button.getBoundingClientRect().width;
  // Prefer a label on paper to a label and hint over the writing.
  if (width > room && hint.offsetWidth) {
    hint.hidden = true;
    const compact = button.getBoundingClientRect().width;
    if (compact <= room) width = compact;
    else hint.hidden = false;
  }
  const height = button.offsetHeight;
  let x = text.right + gap, y, hidden = false;
  if (width <= room) {
    y = (first.top + first.bottom - height) / 2;
    if (last.bottom > masthead && first.top < innerHeight) y = Math.max(top, Math.min(y, innerHeight - height - gap));
  } else if (emptyLine(view.state)) {
    const blank = view.nodeDOM(from - 1) as HTMLElement, line = blank.getBoundingClientRect();
    x = Math.min(text.right, sheet.right, page) - width - gap;
    const above = first.top - gap - height, below = first.bottom + gap;
    const level = (line.top + line.bottom - height) / 2;
    const firstFree = Math.max(top, (blank.previousElementSibling?.getBoundingClientRect().bottom ?? -Infinity) + gap);
    const lastFree = Math.min(innerHeight, blank.nextElementSibling?.getBoundingClientRect().top ?? Infinity) - height - gap;
    // Keep the ring clear too. A block fills the measure even if its words leave room for the button.
    const clear = (at: number, next: "previousElementSibling" | "nextElementSibling", padding = gap) => {
      const range = document.createRange(), side = Math.max(0, padding);
      for (let block = blank[next]; block; block = block[next]) {
        const box = block.getBoundingClientRect();
        if (next === "previousElementSibling" ? box.bottom <= at - padding : box.top >= at + height + padding) break;
        range.selectNodeContents(block);
        if (Array.from(range.getClientRects()).some(rect => rect.left < x + width + side && rect.right > x - side &&
          rect.top < at + height + padding && rect.bottom > at - padding)) return false;
      }
      return true;
    };
    const ringRoom = 6, edge = Math.max(masthead + ringRoom, Math.min(level, innerHeight - height - ringRoom));
    const fits = (at: number, padding = gap) => at >= masthead + padding && at + height + padding <= innerHeight;
    if (first.bottom <= masthead || first.top >= innerHeight) { y = level; hidden = true; }
    else if (fits(above) && clear(above, "previousElementSibling")) y = above;
    else if (firstFree <= lastFree) y = Math.max(firstFree, Math.min(level, lastFree));
    else if (fits(below) && clear(below, "nextElementSibling")) y = below;
    // At the window edge borrow two pixels of line leading while leaving room for the ring.
    else if (fits(edge, ringRoom) && clear(edge, "previousElementSibling", -2) && clear(edge, "nextElementSibling", -2)) y = edge;
    else { y = level; hidden = true; }
    if (hidden && document.activeElement === button) view.focus();
  } else {
    const above = first.top - gap - height, below = last.bottom + gap;
    x = Math.max(gap, Math.min(first.left, page - button.offsetWidth - gap));
    y = above >= top ? above : below + height <= innerHeight ? below : top;
  }
  button.style.visibility = hidden ? "hidden" : "";
  return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
}

// The first changed line is readable: below the masthead and above the bar. A changed block counts by its first line of text.
function changeInView(bar: HTMLElement) {
  const change = bar.closest(".ProseMirror")?.querySelector("del, ins"), text = change && document.createTreeWalker(change, NodeFilter.SHOW_TEXT).nextNode();
  const range = document.createRange();
  if (text) range.selectNodeContents(text);
  const line = (text ? range : change)?.getClientRects()[0], controls = bar.querySelector(".action-bar");
  if (!line || !controls) return false;
  const top = Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0);
  return line.top >= top && line.bottom <= Math.min(innerHeight, controls.getBoundingClientRect().top);
}

type ShowRequest = { suggestion: Suggestion; deadline: number };

export function SuggestionControls({ editor, flow, session, blocked, saving, demo }: { editor: Editor; flow: SuggestionFlow; session: Session; blocked: boolean; saving: boolean; demo: boolean }) {
  const { _tag: tag } = session;
  const idle = tag === "idle", prompting = tag === "prompting";
  const suggestion = "suggestion" in session ? session.suggestion : null;
  const menu = useRef<HTMLDivElement>(null), lastSeen = useRef<Suggestion | null>(null);
  const scrolling = useRef(false), pendingShow = useRef<ShowRequest | null>(null);
  useEffect(() => {
    // shortcut: Safari <26.2, Firefox <109 and Chromium <114 reveal immediately; wheel motion can pass the revealed line there.
    if (!("onscrollend" in document)) return;
    const moving = () => { scrolling.current = true; };
    const stopped = () => { scrolling.current = false; };
    document.addEventListener("scroll", moving, { passive: true });
    document.addEventListener("scrollend", stopped);
    return () => {
      document.removeEventListener("scroll", moving);
      document.removeEventListener("scrollend", stopped);
    };
  }, []);
  // The command list's status, heard as it changes. It stays mounted while idle, so a list that "/" opens is still announced.
  const [heard, setHeard] = useState("");
  const rested = useRef<Editor["state"] | null>(null);
  useLayoutEffect(() => {
    // Keep one plugin: a remount's delayed Strict Mode cleanup can remove the new menu.
    if (!idle || blocked) { editor.commands.setMeta(askMenu, "hide"); return; }
    const { view } = editor, wrapper = menu.current!;
    let candidate: Editor["state"] | null = null, timer: number | undefined;
    const clear = () => { window.clearTimeout(timer); candidate = rested.current = null; };
    const hide = () => {
      const wasResting = rested.current;
      clear();
      if (wasResting && !editor.isDestroyed) editor.commands.setMeta(askMenu, "hide");
    };
    const canRest = () => view.hasFocus() && !view.composing && flow.current()._tag === "idle";
    const consider = () => {
      const state = view.state;
      if (sameSpot(candidate, state)) return;
      clear();
      if (!canRest() || !emptyLine(state)) return;
      candidate = state;
      // Tiptap only delays ranges, not carets, and a timer alone does not update the plugin view.
      timer = window.setTimeout(() => {
        if (editor.isDestroyed || !canRest() || !sameSpot(state, view.state)) return;
        rested.current = state;
        showAsk(editor);
      }, emptyLineDwell);
    };
    const blur = ({ event }: EditorEvents["blur"]) => { if (!wrapper.contains(event.relatedTarget as Node | null)) hide(); };
    const leaveAsk = (event: FocusEvent) => { if (event.relatedTarget !== view.dom) hide(); };
    const tabToAsk = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !plainKey(event) || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
          !canRest() || !sameSpot(rested.current, view.state) || !wrapper.isConnected) return;
      const button = wrapper.querySelector("button");
      if (!button) return;
      // Even when there isn't room for Ask, don't let Tab move a blank paragraph into the list before it.
      event.stopPropagation();
      if (button.style.visibility === "hidden") return;
      event.preventDefault();
      button.focus({ preventScroll: true });
    };
    editor.on("transaction", consider).on("blur", blur);
    flow.listenForSlash(true);
    view.dom.addEventListener("keydown", tabToAsk, true);
    view.dom.addEventListener("compositionstart", hide);
    view.dom.addEventListener("compositionend", consider);
    wrapper.addEventListener("focusout", leaveAsk);
    if (view.hasFocus() && !view.state.selection.empty && selectionTarget(editor)) showAsk(editor);
    consider();
    return () => {
      editor.off("transaction", consider).off("blur", blur);
      flow.listenForSlash(false);
      view.dom.removeEventListener("keydown", tabToAsk, true);
      view.dom.removeEventListener("compositionstart", hide);
      view.dom.removeEventListener("compositionend", consider);
      wrapper.removeEventListener("focusout", leaveAsk);
      clear();
    };
  }, [editor, flow, idle, blocked]);
  useLayoutEffect(() => {
    if (pendingShow.current?.suggestion !== suggestion) pendingShow.current = null;
    if (prompting || suggestion) flow.reveal(prompting);
  }, [flow, prompting, suggestion]);
  useLayoutEffect(() => { if (tag === "stale") flow.revealEditedCaret(); }, [flow, tag]);
  return <>
    {/* Each plugin view makes its wrapper a tab stop; Tab should go straight to the Ask AI button. */}
    <BubbleMenu ref={menu} pluginKey={askMenu} editor={editor} updateDelay={0}
      getReferencedVirtualElement={() => askAnchor(editor, menu.current!.querySelector("button")!)}
      options={{ placement: "bottom-start", offset: false, flip: false, shift: false, onShow: () => { menu.current!.tabIndex = -1; } }}
      // Focus on Ask AI itself also counts: a late update must not hide the button under the writer's Tab.
      shouldShow={({ view, state, element }) => !blocked && flow.current()._tag === "idle" &&
        (view.hasFocus() || element.contains(document.activeElement)) &&
        (state.selection.empty ? sameSpot(rested.current, state) : !!selectionTarget(editor))}>
      <button type="button" data-testid="ask" className={`primary ${styles.ask}`}
        title={askTitle(copy["ask.open.tooltip"])} aria-keyshortcuts="Control+K Meta+K"
        onMouseDown={e => e.preventDefault()} onClick={flow.ask}>{copy["ask.open"]}<kbd aria-hidden="true">{copy["key.ask"]}</kbd></button>
    </BubbleMenu>
    {/* The visible Working group's focus target survives a reply, even when a menu needs to return to it later. */}
    {!idle && createPortal(<div role="group" aria-label={copy["suggestion.group"]} tabIndex={-1} className={tag === "generating" ? "action-bar" : undefined}
      onFocus={e => {
        if (tag !== "generating" && e.target === e.currentTarget && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) resumeBar(flow, tag);
      }}
      onKeyDown={e => { if (e.key === " " && e.target instanceof HTMLElement && e.target.tabIndex === -1) e.preventDefault(); }}>
      {/* Going out of date keeps the same controls, so the Refine field keeps its words, caret and focus. */}
      <Actions key={tag === "stale" ? "pending" : tag} session={session} flow={flow} blocked={blocked} saving={saving} lastSeen={lastSeen}
        scrolling={scrolling} pendingShow={pendingShow} demo={demo} onStatus={setHeard} />
    </div>, flow.bar)}
    <span role="status" className={styles.srOnly}>{!idle && heard}</span>
  </>;
}

// The quick actions are commands: a button sends exactly what typing its name would.
const edits = ["improve", "shorten"] as const, tones = ["formal", "friendly", "confident", "plain"] as const;

function Actions({ session, flow, blocked, saving, lastSeen, scrolling, pendingShow, demo, onStatus }: {
  session: Exclude<Session, { _tag: "idle" }>; flow: SuggestionFlow; blocked: boolean; saving: boolean;
  lastSeen: RefObject<Suggestion | null>; scrolling: RefObject<boolean>; pendingShow: RefObject<ShowRequest | null>; demo: boolean;
  onStatus: (status: string) => void;
}) {
  const { _tag: tag } = session;
  // A "/" in the manuscript opens the prompt with that slash in its field, and the command list open.
  const [value, setValue] = useState(tag === "failed" ? session.attempt.instruction : tag === "prompting" && flow.openedBySlash() ? "/" : "");
  // What saves or sends would fail while saving is blocked: it waits here. A prompt keeps closing as before.
  const waits = saving || (blocked && tag !== "prompting");
  const line = useRef<HTMLParagraphElement>(null);
  // Chrome leaves focus on a control that becomes disabled: hand it to the line that says why.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (waits && active?.matches(":disabled") && flow.bar.contains(active)) line.current?.focus();
    if (tag !== "generating" && active === flow.bar.firstElementChild) resumeBar(flow, tag);
  }, [waits, flow, session, tag]);
  // Check once the bar takes its shape and again after edits, scrolling, or Show itself. A change the writer has seen
  // does not need another trip. If Show held focus, return it to the first bar stop by keyboard or to the bar by pointer.
  const quiet = "suggestion" in session && flow.arrivedQuietly(session.suggestion) ? session.suggestion : null;
  const [away, setAway] = useState(false);
  const requestShow = useRef(() => {});
  useEffect(() => {
    if (!quiet || quiet === lastSeen.current) return;
    const editor = flow.bar.closest(".ProseMirror");
    let seen = false, timer: number | undefined, frame: number | undefined;
    const queued = () => pendingShow.current?.suggestion === quiet ? pendingShow.current : null;
    const check = () => {
      if (seen || queued()) return;
      seen = changeInView(flow.bar);
      if (seen) {
        lastSeen.current = quiet; // A different bar for this suggestion (e.g. stale) must not offer it again.
        shaped.disconnect();
      }
      const held = document.activeElement;
      if (seen && held instanceof HTMLElement && held.matches('[data-testid="show"]')) {
        if (held.matches(":focus-visible")) focusBar(flow, tag === "stale" ? regenerate : 'input, button:not(:disabled):not([data-testid="show"])', { preventScroll: true });
        else flow.bar.querySelector<HTMLElement>('[role="group"]')?.focus({ preventScroll: true });
      }
      setAway(!seen);
    };
    const stopped = () => {
      const requested = queued();
      if (!requested) return check();
      const current = () => {
        const state = flow.current();
        return state._tag === tag && "suggestion" in state && state.suggestion === quiet;
      };
      if (frame !== undefined || !current()) return;
      window.clearTimeout(timer);
      if (!changeInView(flow.bar)) flow.show();
      let corrected = false, lastMove = performance.now();
      const settle = () => {
        const y = scrollY, focus = document.activeElement;
        frame = requestAnimationFrame(now => {
          if (!current()) return;
          if (y !== scrollY || focus !== document.activeElement) lastMove = now;
          // Native Tab can shift the page after the reveal's own scrollend.
          if (now < requested.deadline && (scrolling.current || now - lastMove < 80)) return settle();
          if (!corrected && !changeInView(flow.bar)) { corrected = true; lastMove = now; flow.show(); return settle(); }
          frame = undefined;
          pendingShow.current = null;
          check();
        });
      };
      settle();
    };
    const wait = (deadline: number) => { timer = window.setTimeout(stopped, Math.max(0, deadline - performance.now())); };
    requestShow.current = () => {
      if (seen || queued()) return;
      // A scroll need not send scrollend. Keep this click's deadline even if the bar goes out of date.
      const deadline = performance.now() + 900;
      pendingShow.current = { suggestion: quiet, deadline };
      if (scrolling.current) wait(deadline);
      else stopped();
    };
    const shaped = new MutationObserver(() => { if (editor?.getAttribute("data-session-state") === tag) check(); });
    if (editor) shaped.observe(editor, { attributeFilter: ["data-session-state"], childList: true, characterData: true, subtree: true });
    if (editor?.getAttribute("data-session-state") === tag) check();
    const pending = queued();
    if (pending) {
      if (scrolling.current) wait(pending.deadline);
      else stopped();
    }
    document.addEventListener("scroll", check, { passive: true });
    document.addEventListener("scrollend", stopped);
    window.addEventListener("resize", check);
    return () => {
      seen = true; shaped.disconnect();
      window.clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      document.removeEventListener("scroll", check);
      document.removeEventListener("scrollend", stopped);
      window.removeEventListener("resize", check);
    };
  }, [quiet, flow, tag, lastSeen, scrolling, pendingShow]);
  const showButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = showButton.current, header = document.querySelector("header");
    if (!button || !header) return;
    // Watch the decisions' place in the bar, not the Show button that may leave that place.
    const row = button.parentElement!;
    let visibility: IntersectionObserver | undefined;
    const masthead = new ResizeObserver(() => {
      visibility?.disconnect();
      visibility = new IntersectionObserver(([entry]) => {
        if (entry) button.toggleAttribute("data-floating-show", entry.intersectionRatio < 1);
      }, { rootMargin: `-${header.offsetHeight}px 0px 0px`, threshold: 1 });
      visibility.observe(row);
    });
    masthead.observe(header);
    return () => { masthead.disconnect(); visibility?.disconnect(); };
  }, [away]);
  const retryable = tag !== "failed" || (session.error._tag !== "GeneratorMisconfigured" && session.error._tag !== "InvalidRequest");
  const instruction = value.trim(), excess = value.length - MAX_INSTRUCTION_LENGTH, tooLong = excess > 0;
  const canSend = (words: string) => !waits && !tooLong && !!words && (retryable || (tag === "failed" && words !== session.attempt.instruction));
  const canSubmit = canSend(instruction);
  const ask = (words = instruction) => { if (!tooLong) void flow.request(tag === "failed" ? "retry" : tag === "prompting" ? "submit" : tag === "stale" ? "regenerate" : "refine", words); };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (canSubmit) ask();
  };
  // The place of the turn this field would send. Refine edits the draft. Regenerate and Try again ask about the passage as it
  // is now: an empty line still empty repeats its own turn, and one the writer has typed on is text.
  const turn = "suggestion" in session ? session.suggestion.history.length : "attempt" in session ? session.attempt.history.length : 0;
  const onLine = tag === "prompting" ? !!session.target.emptyLine : tag === "pending" ? !!session.suggestion.target.emptyLine : flow.liveLine();
  const place: CommandPlace = tag !== "pending" && onLine && (tag === "prompting" || turn === 0) ? "line" : "text";
  const commands = useCommands({ value, setValue, place, demo, line: onLine, quiet: tag === "failed", run: words => { if (canSend(words)) ask(words); } });
  useEffect(() => onStatus(commands.status), [onStatus, commands.status]);
  useEffect(() => () => onStatus(""), [onStatus]);
  // A control that waits says why, also to a screen reader that comes across it disabled.
  const described = (...ids: (string | false)[]) => ids.filter(Boolean).join(" ") || undefined;
  const button = (id: string, text: string, action: () => void, primary = false, disabled = false) => {
    const accept = id === "accept", escape = id === "cancel" || id === "reject" || id === "dismiss";
    return <button key={id} type="button" data-testid={id} className={primary ? "primary" : undefined} onClick={action} disabled={disabled}
      aria-keyshortcuts={accept ? "Control+Enter Meta+Enter" : escape ? "Escape" : undefined}
      aria-describedby={described(accept && "suggestion-reason", disabled && waits && "suggestion-blocked",
        disabled && tooLong && id === "regenerate" && "suggestion-limit")}>
      {text}{(accept || escape) && <kbd aria-hidden="true">{copy[accept ? "key.accept" : "key.escape"]}</kbd>}
    </button>;
  };
  const field = (id: string, label: string) => <>
    <input name="instruction" enterKeyHint="send" data-testid={id} aria-label={label} aria-invalid={tooLong || undefined}
      aria-describedby={described(tooLong && "suggestion-limit", tag === "pending" && "suggestion-reason", tag === "stale" && "suggestion-stale",
        tag === "failed" && "suggestion-message", waits && "suggestion-blocked")}
      placeholder={label} value={value} autoFocus={tag === "prompting"} disabled={waits} autoComplete="off" {...commands.field}
      onChange={e => {
        // A second slash after the manuscript's first types one slash where it was asked, and nothing else.
        if (tag === "prompting" && flow.openedBySlash() && value === "/" && e.target.value === "//") flow.typeSlash();
        else setValue(e.target.value);
      }} />
    {commands.list}
  </>;
  const lengthWarning = tooLong && <p role="alert" id="suggestion-limit" className={styles.rationale}>
    {copy["ask.tooLong"].replace("{excess}", `${excess} ${excess === 1 ? "character" : "characters"}`)}
  </p>;
  const why = waits && <p ref={line} id="suggestion-blocked" className={styles.rationale} data-testid="save-blocked" tabIndex={-1} role={saving ? "status" : undefined}>{copy[saving ? "save.accepting" : "save.blocked"]}</p>;
  // A change that came into view without a scroll is not scrolled to either: judge again once Show change has done its work.
  const show = away && <button ref={showButton} type="button" data-testid="show"
    onClick={() => requestShow.current()}>{copy["pending.show"]}</button>;
  const model = "suggestion" in session && suggestionModelName(session.suggestion);
  // A command key sends exactly what typing its name would.
  const send = (id: CommandId) => void flow.request("submit", `/${id}`);
  let controls;
  switch (tag) {
    case "prompting": controls = <form className="action-bar" onSubmit={submit}>
      <div className={styles.promptLine}>
        {field("prompt", copy[session.target.emptyLine ? "ask.idea" : "ask.placeholder"])}
        <button type="submit" className="primary" disabled={!canSubmit} aria-describedby={tooLong ? "suggestion-limit" : undefined}>{copy["ask.button"]}</button>
      </div>
      {lengthWarning}
      {!session.target.emptyLine && <>
        {edits.map(id => <button key={id} type="button" data-testid={`quick-${id}`} disabled={tooLong} aria-describedby={tooLong ? "suggestion-limit" : undefined}
          onClick={() => send(id)}>{commandCopy[id].label}</button>)}
        {/* The four tones would push Cancel off the row: one key opens them, each a command like the keys beside it. */}
        <Menu label={copy["ask.tone"]} className={styles.tone!} describedBy={tooLong ? "suggestion-limit" : undefined} disabled={tooLong}>
          {tones.map(id => <button key={id} type="button" data-testid={`quick-${id}`} className={styles.option} onClick={() => send(id)}>{commandRow(id, demo)}</button>)}
        </Menu>
      </>}
      {button("cancel", copy["generating.cancel"], flow.close)}
    </form>; break;
    case "generating": controls = <>
      <span role="status" aria-label={copy.generating}>{copy.generating}</span>{button("cancel", copy["generating.cancel"], flow.close)}
    </>; break;
    // One form for both, so that going out of date leaves the Refine field, its words and its caret in place.
    case "pending": case "stale": controls = <form className="action-bar" data-quiet={quiet ? "" : undefined}
      tabIndex={tag === "stale" ? -1 : undefined} onSubmit={submit}>
      {tag === "pending" ? <span id="suggestion-reason" className={styles.rationale}>
        {model && <span className={styles.byline}>{model} · </span>}{session.suggestion.rationale}
      </span> : <p id="suggestion-stale" data-testid="stale-notice" className={styles.rationale}>
        {copy["stale.notice"]}{model && <span className={styles.byline}> · {model}</span>}
      </p>}
      {why}
      {field("refine", copy["pending.refine.placeholder"])}
      {lengthWarning}
      <div className={styles.decisions}>
        {show}{tag === "pending" ? <>{button("accept", copy["pending.accept"], flow.accept, true, waits)}{button("reject", copy["pending.reject"], flow.close, false, saving)}</> : <>
          <button data-testid="accept" type="button" disabled>{copy["pending.accept"]}<kbd aria-hidden="true">{copy["key.accept"]}</kbd></button>
          {button("regenerate", copy["stale.regenerate"], () => ask(), true, waits || tooLong)}
          {button("dismiss", copy["stale.dismiss"], flow.close, false, saving)}
        </>}
      </div>
    </form>; break;
    case "failed": controls = <form className="action-bar" onSubmit={submit}>
      <div role={session.error._tag === "NoChangeSuggested" ? "status" : "alert"}
        aria-labelledby="suggestion-message"
        aria-describedby={session.error._tag === "NoChangeSuggested" && session.error.rationale ? "suggestion-reason" : undefined}
        className={styles.rationale}>
        <p id="suggestion-message" data-testid="failure-message">
          {session.error._tag === "InvalidRequest" && session.error.field === "markdown" ? copy["error.documentTooLong"]
            : session.error._tag === "NoChangeSuggested" && session.attempt.previous ? copy["noChange.further"] : messages[session.error._tag]}
        </p>
        {session.error._tag === "NoChangeSuggested" && session.error.rationale && <p id="suggestion-reason" className="caption">{session.error.rationale}</p>}
      </div>
      {why}
      {field("refine", copy[session.attempt.target.emptyLine ? "ask.rephrase" : "ask.placeholder"])}
      {lengthWarning}
      <button type="submit" data-testid={retryable ? "retry" : undefined} disabled={!canSubmit}
        aria-describedby={described(waits && "suggestion-blocked", tooLong && "suggestion-limit")}>{retryable ? copy.retry : copy["ask.button"]}</button>
      {/* After a refinement this returns to the earlier suggestion, still drawn, rather than closing the bar. */}
      {button("dismiss", copy[session.attempt.previous ? "failed.back" : "stale.dismiss"], flow.close)}
    </form>; break;
  }
  return controls;
}
