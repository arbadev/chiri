"use client";

import { type Editor, type EditorEvents, EditorContent, useEditor } from "@tiptap/react";
import { Effect, type Layer, Result } from "effect";
import { useState } from "react";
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

const saveDelay = 300;

type OpenDocument = (starter: string) => Effect.Effect<{
  document: Document; recovered: boolean; unavailable: boolean; repository: Layer.Layer<DocumentRepository>;
  saveOnLeave?: (next: Document, expected: Document["revision"]) => Effect.Effect<Document, { readonly _tag: string }>;
  draft: Document | null; checkpoint: (draft: Document | null) => Effect.Effect<void, { readonly _tag: string }>;
}, { readonly _tag: string }>;
type SaveState = "saved" | "saving" | "unavailable" | "conflict";

export function EditorSurface({ starterMarkdown, openDocument, provider }: { starterMarkdown: string; openDocument: OpenDocument; provider: string | null }) {
  const suggestions = useSuggestionSession();
  const { session } = suggestions;
  const [saveState, setSaveState] = useState<SaveState>("saving");
  const flow = session._tag === "idle" && (saveState === "conflict" || saveState === "unavailable") ? null : suggestions.flow;
  const [revision, setRevision] = useState<number | null>(null);
  const [title, setTitle] = useState<string>(copy["document.untitled"]);
  const [recovered, setRecovered] = useState(false);
  const editor = useEditor({
    immediatelyRender: false, editable: false, extensions, content: starterMarkdown, contentType: "markdown",
    onCreate: ({ editor }) => connect(editor),
    editorProps: { attributes: {
      class: styles.writing!, role: "textbox", "aria-multiline": "true", "aria-label": copy["document.label"],
      "data-testid": "editor", "data-revision": revision?.toString() ?? "", "data-save-state": saveState,
      "data-session-state": session._tag,
    } },
  });

  async function connect(editor: Editor) {
    const manager = editor.markdown!;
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
    if (Result.isFailure(loaded) || loaded.success.unavailable) {
      if (Result.isSuccess(loaded)) {
        editor.chain().setMeta("addToHistory", false).setContent(loaded.success.document.markdown, { contentType: "markdown", emitUpdate: false }).run();
        setRevision(loaded.success.document.revision);
        if (loaded.success.draft) protect();
      }
      setSaveState("unavailable");
      updateTitle();
      editor.on("update", () => { updateTitle(); protect(); });
      return;
    }
    const { repository, document: initial, draft, checkpoint, saveOnLeave } = loaded.success;
    const unsaved = draft && draft.markdown !== initial.markdown ? draft : null;
    let conflict = unsaved !== null && unsaved.revision !== initial.revision;
    let saved = conflict && unsaved ? unsaved : initial;
    editor.chain().setMeta("addToHistory", false).setContent(unsaved?.markdown ?? saved.markdown, { contentType: "markdown", emitUpdate: false }).run();
    updateTitle();
    // Reopening adjacent Markdown lists can join them; requests must use these bytes at a committed revision.
    let dirty = unsaved !== null || canonicalMarkdown(editor.state.doc, manager) !== saved.markdown;
    setRevision(saved.revision);
    setSaveState(conflict ? "conflict" : dirty ? "saving" : "saved");
    setRecovered(loaded.success.recovered);
    if (dirty) protect();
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
          release();
          setSaveState("saved");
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
      setSaveState("saving");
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
      setSaveState("saving");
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

  return <>
    <header className={styles.header}>
      <span className="wordmark">{copy.wordmark}</span>
      <span className={`caption ${styles.title}`}>{title}</span>
      <span className={`caption ${styles.provider}`}>{provider === "fake" ? copy["demo.badge"] : provider ?? copy["error.misconfigured"]}</span>
      <span className={`state-name ${styles.save}`} data-save={saveState} role={saveState === "conflict" || saveState === "unavailable" ? "alert" : "status"}>{copy[`save.${saveState}`]}</span>
    </header>
    <main className={styles.sheet} onKeyDownCapture={event => shortcut(event, flow)}>
      {recovered && <p className={`caption ${styles.notice}`} role="status">{copy["save.recovered"]}</p>}
      {suggestions.targetGone && <p className={`caption ${styles.notice}`} data-testid="stale-notice" role="status">{copy["stale.notice"]}</p>}
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {session._tag === "pending" && copy["announce.ready"].replace("{rationale}", () => session.suggestion.rationale)}
      </span>
      <EditorContent editor={editor} />
      {editor && flow && <SuggestionControls editor={editor} flow={flow} session={session} />}
    </main>
  </>;
}
