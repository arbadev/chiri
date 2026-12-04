import { GapCursor } from "@tiptap/pm/gapcursor";
import { closeHistory } from "@tiptap/pm/history";
import type { Fragment, Node } from "@tiptap/pm/model";
import { type EditorState, Plugin, Selection, type Transaction } from "@tiptap/pm/state";
import { Mapping, Transform } from "@tiptap/pm/transform";
import { DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import { Effect, Result } from "effect";
import { type KeyboardEvent as ReactKeyboardEvent, useState } from "react";
import { flushSync } from "react-dom";
import { applySuggestion, carrySuggestion } from "../../../../domain/document";
import { InvalidGeneratorOutput, NoChangeSuggested } from "../../../../domain/errors";
import { replacementLimit, MAX_MARKDOWN_LENGTH } from "../../../../domain/limits";
import type { Document, Suggestion, TextRange } from "../../../../domain/model";
import type { Session } from "../../../../domain/session";
import { remoteTransaction } from "../collaboration/binding";
import { plainKey } from "../keys";
import { blockRange, canonicalMarkdown, markdownBlocks } from "../markdown/blocks";
import { postSuggestion, requestModel } from "./client";
import { diffDecorations, emptyOverlay, listJoins, overlayKey, overlayPlugin } from "./decorations";
import { focusKey, focusPlugin, selectionFocus } from "./focus";
import { transactionMapping } from "./mapping";
import { wireSession } from "./session";

export const acceptedEdit = "chiri-accept";
type Acceptance = { suggestion: Suggestion; tr: Transaction; show(dispatch?: (tr: Transaction) => void): void };
type Documents = {
  current(): Document;
  flush(): Promise<Document | null>;
  dismissed(): void;
  localEdits?: () => number;
  accept(prepare: () => Acceptance | null, stillCurrent: () => boolean): void;
};

// A top-level block's Markdown reads only the type of the block before it, whether that one is empty and, back through
// adjacent bullet lists, their alternating markers. Equal keys mean the block at `index` renders the same.
export function precedingKey(doc: Node, index: number) {
  let start = Math.max(0, index - 1);
  while (start > 0 && doc.child(start).type.name === "bulletList") start--;
  return doc.content.content.slice(start, index).map(node => `${node.type.name}:${node.content.size > 0}`);
}

// A selection that lies in code keeps its slash: a code block at either end, or code-marked text throughout.
function inCode({ selection: { $from, $to, from, to }, doc }: EditorState) {
  if ($from.parent.type.spec.code || $to.parent.type.spec.code) return true;
  let text = false, prose = false;
  doc.nodesBetween(from, to, (node, _pos, parent) => {
    if (node.isText) { text = true; prose ||= !parent?.type.spec.code && !node.marks.some(mark => mark.type.spec.code); }
  });
  return text && !prose;
}

export function selectionTarget(editor: Editor, mapped?: TextRange) {
  const selection = mapped ?? editor.state.selection, blocks = markdownBlocks(editor.state.doc, editor.markdown!);
  // Only a caret starts a writing request. Later the mapped span identifies that same paragraph, even at zero Markdown width.
  const blank = blocks.find(b => b.node.type.name === "paragraph" && !b.node.content.size && (mapped
    ? mapped.from === b.editorFrom && mapped.to === b.editorTo
    : selection.from === selection.to && selection.from === b.editorFrom + 1));
  if (blank) return { target: { from: blank.from, to: blank.to, emptyLine: true as const }, range: { from: blank.editorFrom, to: blank.editorTo } };
  const target = blockRange(blocks, selection);
  if (!target) return null;
  const from = blocks.find(block => block.from === target.from)!.editorFrom;
  const to = blocks.find(block => block.to === target.to)!.editorTo;
  return { target, range: { from, to } };
}

// What Accept saves: the suggestion re-cut so that applying it to the stored Markdown gives exactly the Markdown the
// transaction leaves. It reaches past its own target only as far as the transaction changed bytes there, such as a
// separator or the list numbering beside the passage.
function suggestionToSave(suggestion: Suggestion, markdown: string, accepted: string): Suggestion {
  let start = 0, oldEnd = markdown.length, end = accepted.length;
  while (start < suggestion.target.from && markdown[start] === accepted[start]) start++;
  while (oldEnd > suggestion.target.to && end > start && markdown[oldEnd - 1] === accepted[end - 1]) { oldEnd--; end--; }
  const target = start === suggestion.target.from && oldEnd === suggestion.target.to ? suggestion.target : { from: start, to: oldEnd };
  return { ...suggestion, target, original: markdown.slice(start, oldEnd), replacement: accepted.slice(start, end) };
}

type Notice = "stale.gone" | "goneFromBar" | "ask.nothingToEdit" | null;

// In order: ask() opens the prompt on the target blocks; request() lets pending saves finish, keeps its starting point in
// `submitted` and moves the session to generating; the session's generate callback below posts the stored document and
// dispatches the reply as received or as a failure; on arrival, and after every edit while it is shown, a suggestion is
// carried onto the current revision while its passage reads the same, else it goes stale (or closes when the passage is
// gone); accept() saves the writer's edits, carries the proposal, then shows its preview only after the write succeeds.
// Other state: `mapping` collects the edits made since the request, to draw a reply that could not be carried on the
// current text; `previews` keeps each suggestion's parsed replacement, which Accept inserts as drawn; `outsideEdits`
// counts edits outside the passage so a reply knows whether the writer kept writing since Send, even during a save;
// `carriedBlocks` and `drawnSeams` say when the shown diff must be carried or drawn again; `requestNumber` lets the
// session ignore a reply it has moved past.
export function connectSuggestion(editor: Editor, documents: Documents, render: (session: Session) => void, notice: (message: Notice) => void) {
  editor.registerPlugin(overlayPlugin);
  editor.registerPlugin(focusPlugin);
  // "/" asks only while the controls listen (idle, saving not blocked); a prompt it opens starts with the slash.
  let slashes = false, openedBySlash = false;
  // Typed text, not a key, so a phone keyboard or an input method's slash counts too; the slash itself is never inserted.
  editor.registerPlugin(new Plugin({ props: { handleTextInput: (view, _from, _to, text) => text === "/" && !view.composing && askBySlash() } }));
  const overlay = () => overlayKey.getState(editor.state)!;
  const bar = document.createElement("div");
  bar.contentEditable = "false";
  const holdBar = () => bar.querySelector<HTMLElement>('[role="group"]')?.focus({ preventScroll: true, focusVisible: true });
  let inheritedSelection = false, editedIntoStale = false;
  const previews = new WeakMap<Suggestion, Fragment>();
  // Suggestions that arrived or came back while the writer typed outside the passage: the page does not scroll to
  // them, and their bar offers to show them.
  const quiet = new WeakSet<Suggestion>();
  let outsideEdits = 0, sentAfter = 0;
  let requestNumber = 0, decision = 0;
  // Typing or submitting a refinement also supersedes a waiting Accept; it must not close the field.
  bar.addEventListener("input", () => decision++);
  let submitted: { base: Document; target: TextRange; range: TextRange; model: ReturnType<typeof requestModel> };
  let mapping: Mapping | undefined;
  // The passage's blocks, and what their Markdown reads of the blocks before them, when the shown diff was last carried.
  let carriedBlocks: ReadonlyArray<Node | string> = [];
  // The ordered lists a drawn preview would join, and how far they number: Accept numbers the proposal from them.
  let drawnSeams = "";
  const parse = (markdown: string) => editor.schema.nodeFromJSON(editor.markdown!.parse(markdown));
  function replace<T extends Transform>(tr: T, range: TextRange, preview: Fragment): T {
    const joins = listJoins(tr.doc, range, preview);
    tr.replaceWith(range.from, range.to, preview);
    if (joins.right) tr.join(tr.mapping.map(range.to));
    if (joins.left && preview.size) tr.join(tr.mapping.map(range.from));
    return tr;
  }
  const fits = (doc: Node, range: TextRange, preview: Fragment) =>
    canonicalMarkdown(replace(new Transform(doc), range, preview).doc, editor.markdown!).length <= MAX_MARKDOWN_LENGTH;
  const around = ({ from, to }: TextRange) => {
    const { doc } = editor.state, first = doc.resolve(from).index();
    return [...precedingKey(doc, first), ...doc.content.content.slice(first, doc.resolve(to).index())];
  };
  const seams = (range: TextRange, preview: Fragment) => {
    const { left, right } = listJoins(editor.state.doc, range, preview);
    return [left, right].map(list => list?.type.name === "orderedList" ? `${list.attrs.start}:${list.childCount}` : "").join("|");
  };
  // Who edited elsewhere doesn't matter: only the Markdown of the passage, wherever the mapping put it.
  // The session keeps a suggestion as it last carried; whatever applies one carries it again first, as Accept does.
  function carry(suggestion: Suggestion, document: Document, range: TextRange) {
    const live = selectionTarget(editor, range);
    const carried = live && Effect.runSync(Effect.result(carrySuggestion(suggestion, document, live.target)));
    if (!carried || Result.isFailure(carried)) return null;
    carriedBlocks = around(range);
    return carried.success;
  }
  const session = wireSession((state, event, drawing) => {
    const { range = overlay().range, diff = overlay().diff } = drawing ?? {};
    const attempting = state._tag === "generating" || state._tag === "failed";
    const dim = state._tag === "stale" || (attempting && !!state.attempt.previous &&
      (state._tag === "generating" || state.attempt.previous._tag === "stale"));
    bar.classList.toggle("stale", dim);
    // Park focus on the group that outlives its controls, but only if the writer is still in the bar. The Refine field
    // outlives a change to out of date: a writer typing there keeps the words, the caret and the keyboard.
    if (state._tag !== "idle" && bar.contains(document.activeElement) &&
        !(event._tag === "documentChanged" && document.activeElement instanceof HTMLInputElement)) holdBar();
    const tr = editor.state.tr;
    if (event._tag === "ask" || state._tag === "idle") {
      tr.setMeta(focusKey, event._tag === "ask" && range && event.focus ? { block: range, focus: event.focus } : false);
    }
    tr.setMeta(overlayKey, range && state._tag !== "idle" ? {
      range, diff: attempting && !state.attempt.previous ? DecorationSet.empty : diff,
      bar, mark: state._tag === "prompting" || state._tag === "generating", dim,
    } : emptyOverlay);
    // Fence subsequent typing out of the accept undo step too.
    editor.view.dispatch(event._tag === "accept" ? closeHistory(tr) : tr);
    render(state);
  }, async ({ requestId, instruction, history, focus }, signal) => {
    const { base, range, target, model } = submitted;
    if (focus && !focusKey.getState(editor.state)?.find().length) return targetGone();
    const source = editor.state.doc;
    const sinceRequest = mapping = new Mapping();
    const selected = await model;
    if (signal.aborted) { if (mapping === sinceRequest) mapping = undefined; return; }
    const input = { documentId: base.id, baseRevision: base.revision, markdown: base.markdown, target, instruction, history, ...(focus && { focus }), ...(selected !== undefined && { model: selected }) };
    const result = await Effect.runPromise(Effect.result(postSuggestion(input, signal)));
    if (mapping === sinceRequest) mapping = undefined;
    if (signal.aborted || editor.isDestroyed) return;
    if (Result.isFailure(result)) return session.dispatch({ _tag: "failure", requestId, error: result.failure });
    const raw = result.success;
    try {
      const parsed = parse(raw.replacement);
      const replacement = canonicalMarkdown(parsed, editor.markdown!);
      if (replacement.length > replacementLimit(base.markdown.length, raw.original.length, raw.target.emptyLine) || !fits(source, range, parsed.content)) {
        return session.dispatch({ _tag: "failure", requestId, error: new InvalidGeneratorOutput() });
      }
      if (replacement === raw.original || (raw.target.emptyLine && !replacement) || parsed.content.eq(source.slice(range.from, range.to).content)) {
        return session.dispatch({ _tag: "failure", requestId, error: new NoChangeSuggested({ rationale: raw.rationale }) });
      }
      const current = documents.current(), liveRange = overlay().range;
      if (!liveRange) return targetGone();
      const made = { ...raw, replacement };
      let carried = carry(made, current, liveRange);
      if (carried && editor.state.doc !== source && !fits(editor.state.doc, liveRange, parsed.content)) carried = null;
      const diff = carried
        ? diffDecorations(editor.state.doc, liveRange, parsed.content)
        : diffDecorations(source, range, parsed.content).map(sinceRequest, editor.state.doc);
      if (carried) drawnSeams = seams(liveRange, parsed.content);
      const suggestion = carried ?? made;
      previews.set(suggestion, parsed.content);
      if (outsideEdits > sentAfter) quiet.add(suggestion);
      session.dispatch({ _tag: "received", requestId, suggestion, document: current }, { diff });
      if (!carried && session.current()._tag === "pending") session.dispatch({ _tag: "documentChanged" });
    } catch {
      session.dispatch({ _tag: "failure", requestId, error: new InvalidGeneratorOutput() });
    }
  });
  // slash: asked by "/", which quietly types itself instead when there is nothing to ask about.
  function ask(slash = false) {
    const selection = selectionTarget(editor);
    if (session.current()._tag !== "idle") return false;
    const focus = selection ? selectionFocus(editor.state.doc, editor.state.selection, selection.range) : "";
    if (!selection || focus === "") {
      if (!slash) notice("ask.nothingToEdit");
      return false;
    }
    inheritedSelection = !editor.state.selection.empty;
    openedBySlash = slash;
    notice(null);
    session.dispatch({ _tag: "ask", target: selection.target, focus }, { range: selection.range });
    return true;
  }
  // "/" asks by command on an empty line, where the idea prompt is offered, or on selected words outside code.
  function askBySlash() {
    const { state } = editor, { selection } = state, { $from } = selection;
    if (!slashes || session.current()._tag !== "idle") return false;
    const line = selection.empty && $from.depth === 1 && $from.parent.type.name === "paragraph" && !$from.parent.content.size;
    if (line ? (state.storedMarks ?? $from.marks()).some(mark => mark.type.spec.code) : selection.empty || inCode(state)) return false;
    // Render the prompt now: the next key, however soon, belongs in its field.
    return flushSync(() => ask(true));
  }
  function close(refocus = true) {
    const state = session.current(), tag = state._tag;
    // A suggestion this brings back after the writer typed elsewhere must not pull them to it either.
    if (outsideEdits > sentAfter && "attempt" in state && state.attempt.previous) quiet.add(state.attempt.previous.suggestion);
    if (tag === "pending" || tag === "stale") documents.dismissed();
    session.dispatch({ _tag: tag === "pending" ? "reject" : tag === "stale" || tag === "failed" ? "dismiss" : "cancel" });
    if (refocus) editor.view.focus();
  }
  function closeAll(refocus = true) {
    // Closing a failed refinement restores its old diff; dismiss that too.
    while (session.current()._tag !== "idle") close(refocus);
  }
  // The binding can remove the whole bar during the redraw, before the update event sees focus.
  const remoteWithBarFocus = new WeakSet<Transaction>();
  editor.on("beforeTransaction", ({ transaction }) => {
    if (transaction.docChanged && remoteTransaction(transaction) && bar.contains(document.activeElement)) remoteWithBarFocus.add(transaction);
  });
  function targetGone(remote?: Transaction) {
    closeAll(!remote);
    notice(remote && remoteWithBarFocus.has(remote) ? "goneFromBar" : "stale.gone");
  }
  // Another writer may never stop typing: wait for this writer's save, or for their next edit, then take the live text.
  const savedOrLive = () => new Promise<Document | null>(resolve => {
    const arrived = ({ transaction }: { transaction: Transaction }) => { if (transaction.docChanged && remoteTransaction(transaction)) done(documents.current()); };
    const done = (base: Document | null) => { editor.off("transaction", arrived); resolve(base); };
    editor.on("transaction", arrived);
    void documents.flush().then(done);
  });
  // Start from a committed revision with no write in flight, and from the passage where it is now. Co-editing starts from
  // the live text instead: a reply is carried onto the current text anyway.
  async function flushed(before: Session) {
    const coEditing = !!documents.localEdits, own = () => documents.localEdits?.() ?? editor.state.doc;
    let base: Document | null, snapshot: Node | number;
    do {
      snapshot = own();
      base = await (coEditing ? savedOrLive() : documents.flush());
      if (editor.isDestroyed || session.current() !== before) return;
      // Saving is blocked: a prompt closes as before; a suggestion or a failed request stays, and its bar says why.
      if (!base) return before._tag === "prompting" ? closeAll() : undefined;
    } while (snapshot !== own());
    if (coEditing) return atPassage(documents.current());
    if (base !== documents.current()) return;
    return atPassage(base);
  }
  function atPassage(base: Document) {
    const { range } = overlay();
    const live = range && selectionTarget(editor, range);
    if (!live) return targetGone();
    return { base, ...live };
  }
  async function request(action: "submit" | "refine" | "retry" | "regenerate", instruction = ""): Promise<void> {
    decision++;
    // A clicked button does not receive focus in every browser. Take ownership before waiting for saves.
    if (!bar.contains(document.activeElement)) holdBar();
    const before = session.current(), atSend = outsideEdits;
    const model = requestModel();
    const ready = await flushed(before);
    if (!ready || session.current() !== before) return;
    const requestId = String(++requestNumber);
    const original = before._tag === "stale" ? before.suggestion.original : before._tag === "failed"
      ? submitted.base.markdown.slice(submitted.target.from, submitted.target.to) : undefined;
    const previousTarget = before._tag === "stale" ? before.suggestion.target : submitted?.target;
    const resetHistory = original !== undefined && !(previousTarget?.emptyLine && ready.target.emptyLine) &&
      original !== ready.base.markdown.slice(ready.target.from, ready.target.to);
    submitted = { ...ready, model };
    sentAfter = atSend;
    // Regenerate asks with the field's words, or with the suggestion's own instruction when the field is empty.
    session.dispatch(action === "regenerate" ? { _tag: action, requestId, target: ready.target, resetHistory, ...(instruction && { instruction }) }
      : { _tag: action, requestId, target: ready.target, instruction, resetHistory });
  }
  async function accept() {
    const before = session.current();
    if (before._tag !== "pending") return;
    const source = editor.state.doc, edits = documents.localEdits?.(), intent = decision, focus = document.activeElement;
    const stillCurrent = () => !editor.isDestroyed && !editor.view.composing && session.current() === before && decision === intent &&
      (documents.localEdits ? documents.localEdits() === edits : editor.state.doc === source);
    // A sync save includes unsaved text. It needn't wait for the other writer to stop typing.
    if ((!documents.localEdits && !await flushed(before)) || !stillCurrent()) return;
    const stale = () => { session.dispatch({ _tag: "documentChanged" }); return null; };
    documents.accept(() => {
      if (!stillCurrent()) return null;
      const ready = atPassage(documents.current());
      if (!ready) return null;
      const { base, range } = ready, carried = Effect.runSync(Effect.result(carrySuggestion(before.suggestion, base, ready.target)));
      if (Result.isFailure(carried)) return stale();
      const replacement = previews.get(before.suggestion)!;
      const tr = replace(closeHistory(editor.state.tr).setMeta("preventAutolink", true), range, replacement);
      const markdown = canonicalMarkdown(tr.doc, editor.markdown!);
      // Context-sensitive storage markers can change bytes across a seam, never the neighbouring editor blocks.
      if (ready.target.emptyLine && (!tr.doc.content.cut(0, range.from).eq(tr.before.content.cut(0, range.from)) ||
          !tr.doc.content.cut(range.from + replacement.size).eq(tr.before.content.cut(range.to)))) return stale();
      const suggestion = suggestionToSave(carried.success, base.markdown, markdown);
      const applied = Effect.runSync(Effect.result(applySuggestion(base, suggestion)));
      if (Result.isFailure(applied) || applied.success.markdown !== markdown) return stale();
      return { suggestion, tr, show(dispatch = tr => editor.view.dispatch(tr)) {
        const selection = editor.state.selection, refocus = document.activeElement === focus || editor.view.dom.contains(document.activeElement);
        if (editor.state.doc === tr.before) tr.setSelection(selection.from >= range.from && selection.to <= range.to
          ? Selection.near(tr.doc.resolve(tr.mapping.map(range.to)), -1) : selection.map(tr.doc, tr.mapping));
        dispatch(tr.setMeta(acceptedEdit, true));
        session.dispatch({ _tag: session.current()._tag === "stale" ? "dismiss" : "accept" });
        if (refocus) editor.view.focus();
      } };
    }, stillCurrent);
  }
  editor.on("transaction", ({ transaction, appendedTransactions }) => {
    if (!mapping) return;
    for (const tr of [transaction, ...appendedTransactions]) mapping.appendMapping(transactionMapping(tr));
  });
  editor.on("update", ({ transaction }) => {
    const remote = remoteTransaction(transaction);
    if (!remote) notice(null);
    const state = session.current();
    if (transaction.getMeta(acceptedEdit) || state._tag === "idle") return;
    const { range } = overlay();
    const first = range && editor.state.doc.nodeAt(range.from);
    const target = "target" in state ? state.target : "attempt" in state ? state.attempt.target : state.suggestion.target;
    // An empty writing line still exists; an edit whose last block has been emptied no longer does.
    if (!range || !first || (range.to - range.from === first.nodeSize && !(target.emptyLine && first.type.name === "paragraph") &&
        !editor.markdown!.serialize(first.toJSON()))) return targetGone(remote ? transaction : undefined);
    // If the writer starts filling the line themselves, don't silently turn an unsent idea into a passage edit.
    if (state._tag === "prompting" && target.emptyLine && (first.content.size || first.nodeSize !== range.to - range.from))
      return remote ? targetGone(transaction) : closeAll();
    if (editor.state.selection.from < range.from || editor.state.selection.to > range.to) outsideEdits++;
    const shown = state._tag === "pending" ? state : "attempt" in state && state.attempt.previous?._tag === "pending" ? state.attempt.previous : null;
    if (!shown) return;
    // An unchanged passage needs no recheck, but a writing draft must still fit after typing elsewhere.
    const blocks = around(range);
    const unchanged = blocks.length === carriedBlocks.length && blocks.every((block, i) => block === carriedBlocks[i]);
    const preview = previews.get(shown.suggestion)!;
    if (((!unchanged || shown.suggestion.target.emptyLine) && !carry(shown.suggestion, documents.current(), range)) ||
        (shown.suggestion.target.emptyLine && !fits(editor.state.doc, range, preview))) {
      if (state._tag === "pending") editedIntoStale = !remote && editor.view.hasFocus();
      session.dispatch({ _tag: "documentChanged" });
      return;
    }
    const seam = seams(range, preview);
    if (seam === drawnSeams) return;
    drawnSeams = seam;
    editor.view.dispatch(editor.state.tr.setMeta(overlayKey, { ...overlay(), diff: diffDecorations(editor.state.doc, range, preview) }));
  });
  editor.on("selectionUpdate", () => { inheritedSelection = false; });
  function revealCaret() {
    if (editor.isDestroyed || !editor.view.hasFocus()) return;
    const controls = bar.querySelector(".action-bar"), { range } = overlay();
    if (!controls || !range) return;
    const { head } = editor.state.selection, selection = window.getSelection();
    const line = selection?.isCollapsed && selection.rangeCount && editor.view.dom.contains(selection.focusNode)
      ? selection.getRangeAt(0).getClientRects()[0] : undefined;
    const caret = line?.height ? line : editor.view.coordsAtPos(head);
    const style = getComputedStyle(controls), gap = parseFloat(style.rowGap); // The bar's row gap is the small spacing token.
    const top = (document.querySelector("header")?.getBoundingClientRect().bottom ?? 0) + gap;
    // Unlike the phone dock, the desktop slip cannot cover text after its own passage.
    const covers = head <= range.to || style.position === "fixed";
    const bottom = Math.min(innerHeight, covers ? controls.getBoundingClientRect().top : innerHeight) - gap;
    if (caret.top < top || caret.bottom > bottom) {
      // When the viewport cannot fit both clearances, do not move the caret back under the bar.
      const delta = Math.max(Math.ceil(caret.bottom - bottom), Math.min(0, Math.floor(caret.top - top)));
      if (delta) window.scrollBy({ top: delta, behavior: "instant" });
    }
  }
  let stopCaretScroll: (() => void) | undefined;
  const cancelCaretReveal = () => stopCaretScroll?.();
  function revealReturnedCaret() {
    cancelCaretReveal();
    revealCaret();
    const listeners = new AbortController(), { signal } = listeners;
    let quiet: number | undefined;
    const stop = () => { listeners.abort(); window.clearTimeout(quiet); window.clearTimeout(deadline); stopCaretScroll = undefined; };
    const deadline = window.setTimeout(() => { stop(); revealCaret(); }, 500);
    stopCaretScroll = stop;
    // The bar can still move after focus, and a pre-Escape wheel glide can outlast our own scrollend.
    const settle = () => {
      window.clearTimeout(quiet);
      quiet = window.setTimeout(() => {
        if (bar.querySelector(".action-bar")?.getAnimations().length) return settle();
        revealCaret();
      }, 80);
    };
    document.addEventListener("scroll", settle, { signal, passive: true });
    for (const type of ["wheel", "pointerdown"]) window.addEventListener(type, stop, { signal, passive: true, capture: true });
    settle();
  }
  editor.on("focus", () => {
    if (session.current()._tag === "idle") return;
    // Let ProseMirror record a Shift-click's anchor, and Documents restore its previous scroll, before measuring.
    queueMicrotask(() => {
      if (editor.isDestroyed || !editor.view.hasFocus() || session.current()._tag === "idle") return;
      const { view, state } = editor, { $head } = state.selection;
      if (inheritedSelection) {
        const caret = Selection.findFrom($head, -1, true) ?? Selection.findFrom($head, 1, true) ?? new GapCursor($head);
        view.dispatch(state.tr.setSelection(caret));
      }
      revealReturnedCaret();
    });
  });
  editor.on("blur", cancelCaretReveal);
  // Claim Enter on the bar's non-controls before the document listener records ownership of held keys.
  const claimEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter" && plainKey(event) && !event.isComposing && event.keyCode !== 229 &&
        event.target instanceof HTMLElement && event.target.tabIndex === -1 && bar.contains(event.target)) event.preventDefault();
  };
  window.addEventListener("keydown", claimEnter, true);
  editor.on("destroy", () => { cancelCaretReveal(); window.removeEventListener("keydown", claimEnter, true); session.destroy(); });
  function reveal(prompting: boolean, asked = false) {
    const controls = bar.querySelector(".action-bar"), shown = session.current();
    if (!controls || (prompting && getComputedStyle(controls).position !== "fixed")) return;
    if (!asked && "suggestion" in shown && quiet.has(shown.suggestion)) return;
    const scroll = () => {
      const { range } = overlay();
      const line = ((prompting && editor.view.dom.querySelector("[data-selection-focus]")) ||
        editor.view.dom.querySelector(prompting ? "mark" : "del, ins"))?.getClientRects()[0];
      if (!range || !line || !controls.isConnected) return;
      const top = Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0);
      const bottom = Math.min(window.innerHeight, controls.getBoundingClientRect().top);
      const start = Math.min(editor.view.coordsAtPos(range.from).top, line.top);
      const end = prompting ? editor.view.coordsAtPos(range.to, -1).bottom : line.bottom;
      // Past the overlap, the bar's own gap lets it rest in the page below the passage, where its slip edge meets it.
      const gap = parseFloat(getComputedStyle(bar).marginBlockStart) || 0;
      // Where the pending change runs: from its first line to its last, or on to the passage's end, which lies one gap
      // above the bar's empty place in the page.
      const extent = (toPassageEnd: boolean) => {
        const changes = Array.from(editor.view.dom.querySelectorAll("del, ins"), change => change.getBoundingClientRect());
        return { first: Math.min(...changes.map(change => change.top)),
          last: Math.max(...changes.map(change => change.bottom), toPassageEnd ? bar.getBoundingClientRect().top - gap : -Infinity) };
      };
      // A docked bar stands over the page instead, and a reply can lengthen both, a long reason the bar most. A pending
      // passage whose first change starts on screen, below the header, and fits from there to its end is only lifted above
      // the bar, by the overlap.
      const span = getComputedStyle(controls).position === "fixed" && session.current()._tag === "pending" && extent(true);
      const lift = !!span && span.first >= top && span.first < window.innerHeight && span.last - span.first <= bottom - top;
      // Show the whole passage when it fits; otherwise prioritize the first changed line.
      const fits = end - start <= bottom - top;
      const y = fits ? start : line.top;
      if (y < top || (!lift && (fits ? end : line.bottom) > bottom)) window.scrollBy(0, Math.floor(y - top));
      if (session.current()._tag !== "pending") return;
      // A whole pending change that fits between the header and the bar also brings its last line above the bar.
      const { first, last } = extent(lift);
      const barTop = Math.min(window.innerHeight, controls.getBoundingClientRect().top);
      if (last > barTop && last - first <= barTop - top) window.scrollBy(0, Math.min(Math.ceil(last - barTop + (lift ? 0 : gap)), Math.floor(first - top)));
    };
    if (prompting) return scroll();
    // Measure a suggestion's bar where it comes to rest: in the shape Tiptap gives it with the editor's state attribute,
    // after this layout effect, and once its arrival animation ends.
    const settle = () => void Promise.allSettled(controls.getAnimations().map(animation => animation.finished)).then(scroll);
    if (editor.view.dom.getAttribute("data-session-state") === shown._tag) return settle();
    const settled = new MutationObserver(() => { settled.disconnect(); settle(); });
    settled.observe(editor.view.dom, { attributeFilter: ["data-session-state"] });
  }
  return {
    bar, ask: () => void ask(), close: () => close(), request, accept: () => void accept(), reveal, current: session.current,
    listenForSlash: (on: boolean) => { slashes = on; }, openedBySlash: () => openedBySlash,
    // Whether the passage that Regenerate or Try again would ask about now is still an empty line.
    liveLine: () => { const { range } = overlay(); return !!(range && selectionTarget(editor, range)?.target.emptyLine); },
    // A second slash: close the prompt and type one slash in place of the caret or selection it was asked from.
    typeSlash: () => { closeAll(); editor.view.dispatch(editor.state.tr.insertText("/").scrollIntoView()); },
    focusText: () => editor.view.focus(), cancelCaretReveal,
    revealEditedCaret: () => {
      if (!editedIntoStale) return;
      editedIntoStale = false;
      // Both the slip and the editor's state attribute must have committed before measuring its new height.
      queueMicrotask(() => { if (!editor.isDestroyed && editor.view.hasFocus()) revealReturnedCaret(); });
    },
    show: () => reveal(false, true), arrivedQuietly: (suggestion: Suggestion) => quiet.has(suggestion),
  };
}

export type SuggestionFlow = ReturnType<typeof connectSuggestion>;

const focusGoneNotice = (el: HTMLParagraphElement | null) => { el?.focus(); };

export function useSuggestionSession() {
  const [session, setSession] = useState<Session>({ _tag: "idle" });
  const [flow, setFlow] = useState<SuggestionFlow | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  function connect(editor: Editor, documents: Documents) {
    const manuscriptKey = (event: KeyboardEvent) => {
      if (event.target === editor.view.dom) setNotice(message => message === "goneFromBar" ? null : message);
    };
    editor.view.dom.addEventListener("keydown", manuscriptKey, true);
    editor.on("destroy", () => editor.view.dom.removeEventListener("keydown", manuscriptKey, true));
    editor.on("selectionUpdate", () => setNotice(message => message === "ask.nothingToEdit" ? null : message));
    setSession({ _tag: "idle" }); setNotice(null);
    setFlow(connectSuggestion(editor, documents, setSession, setNotice));
  }
  // A focused notice speaks for itself; don't announce the same words again through a live region.
  const goneProps = notice === "goneFromBar" ? { tabIndex: -1, ref: focusGoneNotice, onKeyDown(event: ReactKeyboardEvent) {
    if ((event.key === "Escape" || event.key === "Tab") && plainKey(event.nativeEvent)) {
      event.preventDefault(); flow?.focusText();
    }
  } } : { role: "status" };
  return { session, flow, notice: notice === "goneFromBar" ? "stale.gone" : notice, goneProps, connect };
}
