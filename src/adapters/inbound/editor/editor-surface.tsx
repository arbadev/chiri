"use client";

import { Slice, type Node } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import { Transform } from "@tiptap/pm/transform";
import { type Editor, type EditorEvents, EditorContent, useEditor } from "@tiptap/react";
import { Effect, type Layer, Result } from "effect";
import { useEffect, useState } from "react";
import { acceptSuggestion, recordEdit } from "../../../application/documents";
import { applySuggestion, editDocument } from "../../../domain/document";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import type { Document } from "../../../domain/model";
import { copy } from "./copy";
import styles from "./editor-surface.module.css";
import { canonicalMarkdown } from "./markdown/blocks";
import { extensions } from "./markdown/extensions";
import { SuggestionControls, shortcut } from "./suggestion/controls";
import { acceptedEdit, useSuggestionSession } from "./suggestion/flow";
import { ThemeMenu } from "./theme-menu";

const saveDelay = 300;

type OpenDocument = (starter: string) => Effect.Effect<{
  document: Document; recovered: boolean; unavailable: boolean; repository: Layer.Layer<DocumentRepository>;
  saveOnLeave?: (next: Document, expected: Document["revision"]) => Effect.Effect<Document, { readonly _tag: string }>;
  draft: Document | null; checkpoint: (draft: Document | null) => Effect.Effect<void, { readonly _tag: string }>;
}, { readonly _tag: string }>;
type SaveState = "opening" | "saved" | "saving" | "memory" | "unavailable" | "conflict";

export function EditorSurface({ starterMarkdown, openDocument, provider }: { starterMarkdown: string; openDocument: OpenDocument; provider: string | null }) {
  const suggestions = useSuggestionSession();
  const { session } = suggestions;
  const [saveState, setSaveState] = useState<SaveState>("opening");
  const displaySaveState = saveState === "memory" ? "unavailable" : saveState;
  const blocked = saveState === "conflict" || saveState === "unavailable";
  const flow = session._tag === "idle" && blocked ? null : suggestions.flow;
  const [revision, setRevision] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [recovered, setRecovered] = useState(false);
  const editor = useEditor({
    immediatelyRender: false, editable: false, extensions, content: starterMarkdown, contentType: "markdown",
    onCreate: ({ editor }) => connect(editor),
    editorProps: { attributes: {
      class: styles.writing!, role: "textbox", "aria-multiline": "true", "aria-label": copy["document.label"],
      "data-testid": "editor", "data-revision": revision?.toString() ?? "", "data-save-state": displaySaveState,
      "data-session-state": session._tag,
    } },
  });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (flow) shortcut(event, flow);
      // Nothing to ask while saving is blocked, but on a Mac an unhandled Control K deletes to the end of the paragraph.
      else if (!event.isComposing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") event.preventDefault();
    };
    document.addEventListener("keydown", keydown, true);
    return () => document.removeEventListener("keydown", keydown, true);
  }, [flow]);

  async function connect(editor: Editor) {
    const manager = editor.markdown!;
    editor.view.setProps({
      handlePaste(view, event) {
        const data = event.clipboardData, text = data?.getData("text/plain");
        const fence = editor.isActive("codeBlock"), { empty, $from } = view.state.selection;
        // At a code span's edge, or on the line after one, code is only the mark that typing would continue.
        const coded = (node: Node | null) => !!node && !!editor.schema.marks.code!.isInSet(node.marks);
        if (text && (fence || (empty ? coded($from.nodeBefore) && coded($from.nodeAfter) : editor.isActive("code")))) {
          view.dispatch(view.state.tr.insertText(text.replace(/\r\n?|\n/g, fence ? "\n" : " ")).setMeta("preventAutolink", true).scrollIntoView());
          return true;
        }
        const html = data?.getData("text/html"), vscode = data?.getData("vscode-editor-data");
        let mode: unknown;
        if (vscode) {
          try { mode = JSON.parse(vscode)?.mode; } catch { /* Treat malformed metadata like a missing mode. */ }
        }
        const invalidMode = !!vscode && typeof mode !== "string", prose = mode === "markdown" || mode === "plaintext";
        if (typeof mode === "string" && mode && !prose) return false; // CodeBlock needs only the source text and language.
        if (html && !prose) {
          const doc = document.implementation.createHTMLDocument();
          doc.documentElement.innerHTML = html;
          // Only styling wrappers? Use the source text. Never pass malformed metadata to CodeBlock.
          if (!text || doc.body.querySelector(":not(div, span, br)")) return invalidMode ? view.pasteHTML(html) : false;
        }
        if (!text) return invalidMode;
        const plainFallback = () => html || invalidMode || prose ? view.pasteText(text) : false;
        let parsed: Node;
        try { parsed = editor.schema.nodeFromJSON(manager.parse(text)); parsed.check(); }
        catch { return plainFallback(); }
        const inline = parsed.childCount === 1 && parsed.firstChild!.type === editor.schema.nodes.paragraph;
        const only = inline && parsed.firstChild!.childCount === 1 ? parsed.firstChild!.firstChild : null;
        if (!view.state.selection.empty && only?.text === text && only.marks.some(mark => mark.type.name === "link")) return plainFallback();
        const slice = inline ? Slice.maxOpen(parsed.content) : new Slice(parsed.content, 0, 0);
        // Already parsed: Tiptap's external paste rules would interpret escaped markup a second time.
        view.dispatch(view.state.tr.replaceSelection(slice).setMeta("paste", true).setMeta("preventAutolink", true).scrollIntoView());
        return true;
      },
      clipboardTextSerializer(slice, view) {
        const { $from, $to, to, empty } = view.state.selection;
        if (!empty && $from.sameParent($to) && $from.parent.isTextblock) {
          const block = $from.parent, start = $from.parentOffset, end = $to.parentOffset;
          if (block.type.spec.code) return block.textBetween(start, end);
          if (start > 0 || end < block.content.size) {
            const content = block.content.cut(start, end), only = content.childCount === 1 ? content.firstChild! : null;
            // Part of a table kept as text copies as that text, with its line ends.
            if (only?.isText && !only.marks.length && only.text!.includes("\n")) return only.text!;
            return manager.renderNodeToMarkdown({ type: "paragraph", content: content.toJSON() });
          }
        }
        // Set numbering on the intact tree: an open slice may omit a list item's required first paragraph.
        const copy = new Transform(view.state.doc);
        let root = 0;
        for (let depth = 1; depth <= slice.openStart; depth++) {
          const node = $from.node(depth), index = $from.index(depth);
          if (node.type.name === "orderedList" && index) copy.setNodeAttribute($from.before(depth), "start", node.attrs.start + index);
          if (node.type.name === "listItem" && index && to <= $from.end(depth)) root = depth;
        }
        const pos = copy.doc.resolve($from.pos), offset = pos.start(root);
        const content = root || copy.docChanged ? pos.node(root).content.cut(pos.pos - offset, to - offset) : slice.content;
        return canonicalMarkdown(editor.schema.topNodeType.create(null, content), manager);
      },
    });
    const updateTitle = () => {
      const first = editor.state.doc.firstChild;
      setTitle((first?.type.name === "heading" && first.textContent) || copy["document.untitled"]);
    };
    const loaded = await Effect.runPromise(Effect.result(openDocument(canonicalMarkdown(editor.state.doc, manager))));
    if (editor.isDestroyed) return;
    editor.setEditable(true, false);
    let finishBeforeClose = () => false;
    const warn = (event: BeforeUnloadEvent) => { if (!finishBeforeClose()) { event.preventDefault(); event.returnValue = true; } };
    const protect = () => window.addEventListener("beforeunload", warn);
    const release = () => window.removeEventListener("beforeunload", warn);
    editor.on("destroy", release);
    if (Result.isFailure(loaded)) {
      setSaveState("unavailable");
      updateTitle();
      editor.on("update", () => { updateTitle(); protect(); });
      return;
    }
    const { repository, document: initial, draft, checkpoint, saveOnLeave, unavailable: memory } = loaded.success;
    const unsaved = draft && draft.markdown !== initial.markdown ? draft : null;
    let conflict = unsaved !== null && unsaved.revision !== initial.revision;
    let saved = conflict && unsaved ? unsaved : initial;
    editor.chain().setMeta("addToHistory", false).setContent(unsaved?.markdown ?? saved.markdown, { contentType: "markdown", emitUpdate: false })
      .command(({ tr }) => { tr.setSelection(Selection.atStart(tr.doc)); return true; }).run();
    updateTitle();
    let dirty = unsaved !== null;
    // Opening never writes: what the editor would save is the stored revision's baseline until the first edit saves it.
    if (!dirty) saved = { ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) };
    setRevision(saved.revision);
    setSaveState(memory ? "memory" : conflict ? "conflict" : dirty ? "saving" : "saved");
    setRecovered(loaded.success.recovered);
    if (dirty || (memory && draft)) protect();
    let checkpointed = !!draft;
    const stash = (draft: Document | null) => {
      checkpointed = draft !== null;
      if (Result.isFailure(Effect.runSync(Effect.result(checkpoint(draft)))) && !conflict) setSaveState("unavailable");
    };
    const stashDraft = () => stash({ ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) });
    if (draft && !unsaved) stash(null);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let writing: Promise<boolean> | null = null, exited = false;
    function commit(operation: ReturnType<typeof recordEdit> | ReturnType<typeof acceptSuggestion>) {
      protect();
      writing = Effect.runPromise(operation.pipe(Effect.provide(repository), Effect.result)).then(result => {
        if (exited) return true;
        if (Result.isFailure(result)) {
          conflict = result.failure._tag === "RevisionConflict";
          dirty = true;
          setSaveState(conflict ? "conflict" : "unavailable");
          stashDraft();
          return false;
        }
        saved = result.success;
        setRevision(saved.revision);
        if (!dirty) {
          if (!memory) { release(); setSaveState("saved"); }
          if (checkpointed) stash(null);
        } else if (checkpointed) stashDraft();
        return true;
      }).finally(() => { writing = null; });
    }
    async function flush(): Promise<Document | null> {
      clearTimeout(timer);
      for (;;) {
        if (writing) { if (!await writing) return null; continue; }
        if (conflict) return null;
        if (!dirty) return saved;
        dirty = false;
        commit(recordEdit(saved, canonicalMarkdown(editor.state.doc, manager)));
      }
    }
    const current = () => editDocument(saved, canonicalMarkdown(editor.state.doc, manager));
    const changed = ({ transaction }: EditorEvents["update"]) => {
      updateTitle();
      if (transaction.getMeta(acceptedEdit)) return;
      protect();
      dirty = true;
      if (conflict) return;
      // A refused save stays refused until one succeeds, so typing on does not flash the blocked bar back.
      if (!memory) setSaveState(state => state === "unavailable" ? state : "saving");
      clearTimeout(timer);
      timer = setTimeout(flush, saveDelay);
    };
    function finish() {
      if (conflict || !saveOnLeave) return false;
      const next = current();
      stash({ ...saved, markdown: next.markdown });
      if (next !== saved) {
        // A closing page cannot wait for a Web Lock. Never replace a different committed revision.
        const result = Effect.runSync(Effect.result(saveOnLeave(next, saved.revision)));
        if (Result.isFailure(result)) {
          conflict = result.failure._tag === "RevisionConflict";
          setSaveState(conflict ? "conflict" : "unavailable");
          return false;
        }
      } else if (writing) return false; // No confirmed write superseded the queued one.
      saved = next; dirty = false; release();
      setRevision(saved.revision); setSaveState("saved");
      stash(null); // These bytes were committed even if an obsolete lock request is still queued.
      return true;
    }
    finishBeforeClose = () => !writing && finish();
    const leaving = (event?: PageTransitionEvent) => {
      if (exited || (!dirty && !writing)) return;
      if (event?.persisted === false && finish()) { exited = true; return; }
      stashDraft();
      void flush();
    };
    if (dirty && !conflict) void flush();
    const onVisibility = () => { if (document.visibilityState === "hidden") leaving(); };
    editor.on("update", changed);
    suggestions.connect(editor, { current, flush, accept(suggestion, tr) {
      if (dirty || writing || conflict) return false;
      const applied = Effect.runSync(Effect.result(applySuggestion(saved, suggestion)));
      if (Result.isFailure(applied) || canonicalMarkdown(tr.doc, manager) !== applied.success.markdown) return false;
      if (!memory) setSaveState("saving");
      commit(acceptSuggestion(saved, suggestion));
      editor.view.dispatch(tr);
      return true;
    } });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leaving);
    editor.on("destroy", () => {
      leaving();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leaving);
    });
  }

  // The sheet precedes the masthead in the page so that the first Tab reaches the manuscript; CSS draws the masthead on top.
  return <>
    <main className={styles.sheet}>
      {recovered && <p className={`caption ${styles.notice}`} role="status">{copy["save.recovered"]}</p>}
      {suggestions.notice === "stale.gone" && <p className={`caption ${styles.notice}`} data-testid="stale-notice" role="status">{copy["stale.gone"]}</p>}
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {session._tag === "pending" && copy["announce.ready"].replace("{rationale}", () => session.suggestion.rationale)}
      </span>
      <EditorContent editor={editor} />
      {editor && flow && <SuggestionControls editor={editor} flow={flow} session={session} blocked={blocked} />}
    </main>
    <header className={styles.header}>
      <span className="wordmark">{copy.wordmark}</span>
      <span className={`caption ${styles.title}`}>{title}</span>
      <span className={`caption ${styles.provider}`}>{provider === "fake" ? copy["demo.badge"] : provider === "claude" || provider === "openrouter" ? copy[`provider.${provider}`] : copy["provider.unconfigured"]}</span>
      <span className={`state-name ${styles.save}`} data-save={displaySaveState} role={displaySaveState === "conflict" || displaySaveState === "unavailable" ? "alert" : "status"}>{displaySaveState !== "opening" && copy[`save.${displaySaveState}`]}</span>
      <div className={styles.tools}><ThemeMenu /></div>
      {suggestions.notice === "ask.nothingToEdit" && <span className="caption" style={{ gridColumn: "1 / -1", contain: "inline-size" }} role="status">{copy["ask.nothingToEdit"]}</span>}
    </header>
  </>;
}
