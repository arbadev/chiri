import { ChangeSet } from "@tiptap/pm/changeset";
import { closeHistory } from "@tiptap/pm/history";
import type { Fragment, Node } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { Mapping, StepMap } from "@tiptap/pm/transform";
import { DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import { Effect, Result } from "effect";
import { useState } from "react";
import { InvalidGeneratorOutput, NoChangeSuggested } from "../../../../domain/errors";
import type { Document, Suggestion, TextRange } from "../../../../domain/model";
import type { Session } from "../../../../domain/session";
import { blockRange, canonicalMarkdown, markdownBlocks } from "../markdown/blocks";
import { postSuggestion } from "./client";
import { diffDecorations, emptyOverlay, overlayKey, overlayPlugin } from "./decorations";
import { wireSession } from "./session";

export const acceptedEdit = "chiri-accept";
type Documents = {
  current(): Document;
  flush(): Promise<Document | null>;
  accept(suggestion: Suggestion, transaction: Transaction): boolean;
};

export function selectionTarget(editor: Editor, selection: TextRange = editor.state.selection) {
  const blocks = markdownBlocks(editor.state.doc, editor.markdown!);
  const target = blockRange(blocks, selection);
  if (!target) return null;
  const from = blocks.find(block => block.from === target.from)!.editorFrom;
  const to = blocks.find(block => block.to === target.to)!.editorTo;
  return { target, range: { from, to } };
}

export function connectSuggestion(editor: Editor, documents: Documents, render: (session: Session) => void, notice: (gone: boolean) => void) {
  editor.registerPlugin(overlayPlugin);
  const overlay = () => overlayKey.getState(editor.state)!;
  const bar = document.createElement("div");
  bar.contentEditable = "false";
  const previews = new WeakMap<Suggestion, Fragment>();
  let askedDoc: Node | undefined;
  let requestBase: Document;
  let mapping: Mapping | undefined;
  const parse = (markdown: string) => {
    const parsed = editor.schema.nodeFromJSON(editor.markdown!.parse(markdown));
    // An empty replacement still occupies a block between the two surrounding Markdown separators.
    return parsed.childCount ? parsed : editor.schema.topNodeType.createAndFill()!;
  };
  const session = wireSession((state, event, drawing) => {
    const { range = overlay().range, diff = overlay().diff } = drawing ?? {};
    const attempting = state._tag === "generating" || state._tag === "failed";
    const dim = state._tag === "stale" || (attempting && !!state.attempt.previous &&
      (state._tag === "generating" || state.attempt.previous._tag === "stale"));
    bar.classList.toggle("stale", dim);
    const tr = editor.state.tr;
    tr.setMeta(overlayKey, range && state._tag !== "idle" ? {
      range, diff: attempting && !state.attempt.previous ? DecorationSet.empty : diff,
      bar, mark: state._tag === "prompting" || state._tag === "generating", dim,
    } : emptyOverlay);
    // Fence subsequent typing out of the accept undo step too.
    editor.view.dispatch(event._tag === "accept" ? closeHistory(tr) : tr);
    render(state);
  }, async (attempt, signal, event) => {
    const { range } = overlay();
    if (!range) return;
    const base = requestBase;
    const { requestId, instruction, history } = attempt;
    // Retry preserves refinement history in the domain. Its old Markdown offsets are not editor positions.
    const target = event._tag === "retry" ? selectionTarget(editor, range)!.target : attempt.target;
    const input = { documentId: base.id, baseRevision: base.revision, markdown: base.markdown, target, instruction, history };
    const source = editor.state.doc;
    const sinceRequest = mapping = new Mapping();
    const result = await Effect.runPromise(Effect.result(postSuggestion(input, signal)));
    if (mapping === sinceRequest) mapping = undefined;
    if (signal.aborted || editor.isDestroyed) return;
    if (Result.isFailure(result)) return session.dispatch({ _tag: "failure", requestId, error: result.failure });
    const raw = result.success;
    try {
      if (raw.target.from !== target.from || raw.target.to !== target.to || raw.original !== base.markdown.slice(target.from, target.to)) {
        return session.dispatch({ _tag: "failure", requestId, error: new InvalidGeneratorOutput() });
      }
      const parsed = parse(raw.replacement);
      const replacement = canonicalMarkdown(parsed, editor.markdown!);
      if (replacement === raw.original) return session.dispatch({ _tag: "failure", requestId, error: new NoChangeSuggested({ rationale: raw.rationale }) });
      const diff = diffDecorations(source, range, parsed.content).map(sinceRequest, editor.state.doc);
      const suggestion = { ...raw, replacement };
      previews.set(suggestion, parsed.content);
      session.dispatch({ _tag: "received", requestId, suggestion, document: documents.current() }, { diff });
    } catch {
      session.dispatch({ _tag: "failure", requestId, error: new InvalidGeneratorOutput() });
    }
  });
  function ask() {
    const selection = selectionTarget(editor);
    if (!selection || session.current()._tag !== "idle") return;
    notice(false);
    askedDoc = editor.state.doc;
    session.dispatch({ _tag: "ask", target: selection.target }, { range: selection.range });
  }
  function close() {
    const tag = session.current()._tag;
    session.dispatch({ _tag: tag === "pending" ? "reject" : tag === "stale" || tag === "failed" ? "dismiss" : "cancel" });
    editor.view.focus();
  }
  function targetGone() {
    // Failed/cancelled refinements return to the old diff. Dismiss that too if its blocks are gone.
    while (session.current()._tag !== "idle") close();
    notice(true);
  }
  async function request(action: "submit" | "refine" | "retry" | "regenerate", instruction = ""): Promise<void> {
    const before = session.current();
    const base = await documents.flush();
    if (!base || editor.isDestroyed || session.current() !== before) return;
    if (base !== documents.current()) return request(action, instruction);
    const { range } = overlay();
    const live = range && selectionTarget(editor, range);
    if (!live) return targetGone();
    if (action === "submit" && askedDoc !== editor.state.doc) {
      session.dispatch({ _tag: "cancel" });
      session.dispatch({ _tag: "ask", target: live.target }, { range: live.range });
    }
    const requestId = crypto.randomUUID();
    requestBase = base;
    session.dispatch({ _tag: action, requestId, target: live.target, instruction });
    editor.view.focus();
  }
  function accept() {
    const state = session.current(), { range } = overlay();
    if (state._tag !== "pending" || !range) return;
    // Reparsing canonical Markdown can join adjacent lists; commit the exact fragment the writer saw.
    const tr = closeHistory(editor.state.tr.replaceWith(range.from, range.to, previews.get(state.suggestion)!));
    // Keep the caret with its words, not at the far boundary of the replaced block.
    const { changes } = ChangeSet.create(editor.state.doc).addSteps(tr.doc, tr.mapping.maps, null);
    const positions = new StepMap(changes.flatMap(c => [c.fromA, c.toA - c.fromA, c.toB - c.fromB]));
    const selection = editor.state.selection;
    let next = selection.map(tr.doc, positions);
    // Large diffs can merge distant edits; anchor a surviving caret by its adjacent prose.
    const c = changes.find(c => c.fromA < selection.head && selection.head < c.toA);
    if (selection instanceof TextSelection && selection.empty && c &&
        selection.$head.sameParent(editor.state.doc.resolve(c.fromA)) && selection.$head.sameParent(editor.state.doc.resolve(c.toA)) &&
        tr.doc.resolve(c.fromB).sameParent(tr.doc.resolve(c.toB)) && tr.doc.resolve(c.fromB).parent.isTextblock) {
      const before = editor.state.doc.textBetween(c.fromA, c.toA, "", "\uFFFC");
      const after = tr.doc.textBetween(c.fromB, c.toB, "", "\uFFFC");
      const offset = selection.head - c.fromA;
      for (const [start, end] of [[offset, offset + 32], [Math.max(0, offset - 32), offset]] as const) {
        const snippet = before.slice(start, end), at = after.indexOf(snippet);
        if (snippet && at >= 0 && at === after.lastIndexOf(snippet)) {
          next = TextSelection.create(tr.doc, c.fromB + at + offset - start);
          break;
        }
      }
    }
    tr.setSelection(next);
    if (documents.accept(state.suggestion, tr.setMeta(acceptedEdit, true))) session.dispatch({ _tag: "accept" });
    else session.dispatch({ _tag: "documentChanged" });
    editor.view.focus();
  }
  editor.on("transaction", ({ transaction, appendedTransactions }) => {
    if (!mapping) return;
    mapping.appendMapping(transaction.mapping);
    for (const tr of appendedTransactions) mapping.appendMapping(tr.mapping);
  });
  editor.on("update", ({ transaction }) => {
    if (transaction.getMeta(acceptedEdit) || session.current()._tag === "idle") return;
    const { range } = overlay();
    if (!range || !selectionTarget(editor, range)) targetGone();
    else session.dispatch({ _tag: "documentChanged" });
  });
  editor.on("destroy", () => session.destroy());
  return { bar, ask, close, request, accept, current: session.current };
}

export type SuggestionFlow = ReturnType<typeof connectSuggestion>;

export function useSuggestionSession() {
  const [session, setSession] = useState<Session>({ _tag: "idle" });
  const [flow, setFlow] = useState<SuggestionFlow | null>(null);
  const [targetGone, setTargetGone] = useState(false);
  function connect(editor: Editor, documents: Documents) {
    setFlow(connectSuggestion(editor, documents, setSession, setTargetGone));
  }
  return { session, flow, targetGone, connect };
}
