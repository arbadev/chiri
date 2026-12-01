"use client";

import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import { Effect, type Layer, Result } from "effect";
import { useState } from "react";
import { recordEdit } from "../../../application/documents";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import type { Document } from "../../../domain/model";
import { copy } from "./copy";
import styles from "./editor-surface.module.css";
import { canonicalMarkdown } from "./markdown/blocks";
import { extensions } from "./markdown/extensions";

const saveDelay = 300;

type OpenDocument = (starter: string) => Effect.Effect<{
  document: Document; recovered: boolean; repository: Layer.Layer<DocumentRepository>;
  draft: Document | null; checkpoint: (draft: Document | null) => Effect.Effect<void, { readonly _tag: string }>;
}, { readonly _tag: string }>;
type SaveState = "saved" | "saving" | "unavailable" | "conflict";

export function EditorSurface({ starterMarkdown, openDocument }: { starterMarkdown: string; openDocument: OpenDocument }) {
  const [saveState, setSaveState] = useState<SaveState>("saving");
  const [revision, setRevision] = useState<number | null>(null);
  const [title, setTitle] = useState<string>(copy["document.untitled"]);
  const [recovered, setRecovered] = useState(false);
  const editor = useEditor({
    immediatelyRender: false, editable: false, extensions, content: starterMarkdown, contentType: "markdown",
    onCreate: ({ editor }) => connect(editor),
    editorProps: { attributes: {
      class: styles.writing!, role: "textbox", "aria-multiline": "true", "aria-label": copy["document.label"],
      "data-testid": "editor", "data-revision": revision?.toString() ?? "", "data-save-state": saveState,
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
    if (Result.isFailure(loaded)) {
      setSaveState("unavailable");
      updateTitle();
      editor.on("update", updateTitle);
      return;
    }
    const { repository, document: initial, draft, checkpoint } = loaded.success;
    const unsaved = draft && draft.markdown !== initial.markdown ? draft : null;
    let conflict = unsaved !== null && unsaved.revision !== initial.revision;
    let saved = conflict && unsaved ? unsaved : initial;
    editor.chain().setMeta("addToHistory", false).setContent(unsaved?.markdown ?? saved.markdown, { contentType: "markdown", emitUpdate: false }).run();
    updateTitle();
    setRevision(saved.revision);
    setSaveState(conflict ? "conflict" : unsaved ? "saving" : "saved");
    setRecovered(loaded.success.recovered);
    const stash = (draft: Document | null) => {
      if (Result.isFailure(Effect.runSync(Effect.result(checkpoint(draft)))) && !conflict) setSaveState("unavailable");
    };
    const stashDraft = () => stash({ ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) });
    if (draft && !unsaved) stash(null);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let dirty = unsaved !== null;
    let pending: string | null = null;
    let writing = false;
    async function flush() {
      clearTimeout(timer);
      if (!dirty || conflict) return;
      pending = canonicalMarkdown(editor.state.doc, manager);
      dirty = false;
      if (writing) return;
      writing = true;
      while (pending !== null) {
        const markdown = pending;
        pending = null;
        const result = await Effect.runPromise(recordEdit(saved, markdown).pipe(Effect.provide(repository), Effect.result));
        if (Result.isFailure(result)) {
          conflict = result.failure._tag === "RevisionConflict";
          dirty = true;
          setSaveState(conflict ? "conflict" : "unavailable");
          stashDraft();
          break;
        }
        saved = result.success;
        setRevision(saved.revision);
        if (!dirty && pending === null) {
          setSaveState("saved");
          stash(null);
        }
      }
      writing = false;
    }
    const changed = () => {
      updateTitle();
      dirty = true;
      if (conflict) return;
      setSaveState("saving");
      clearTimeout(timer);
      timer = setTimeout(flush, saveDelay);
    };
    const leaving = () => {
      if (dirty || writing) stashDraft();
      void flush();
    };
    if (dirty && !conflict) void flush();
    const onVisibility = () => { if (document.visibilityState === "hidden") leaving(); };
    editor.on("update", changed);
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
      <h1>{copy.wordmark}</h1>
      <span className={`caption ${styles.title}`}>{title}</span>
      <span className="state-name" role="status">{copy[`save.${saveState}`]}</span>
    </header>
    <main>
      {recovered && <p className={`caption ${styles.notice}`} role="status">{copy["save.recovered"]}</p>}
      <EditorContent editor={editor} />
    </main>
  </>;
}
