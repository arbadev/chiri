"use client";

import { Markdown } from "@tiptap/markdown";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Effect, type Layer, Result } from "effect";
import { useState } from "react";
import { recordEdit } from "../../../application/documents";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import type { Document } from "../../../domain/model";
import { copy } from "./copy";
import styles from "./editor-surface.module.css";
import { canonicalMarkdown } from "./markdown/blocks";

const extensions = [StarterKit.configure({ trailingNode: false, link: { markdownLinks: true, openOnClick: false } }), Markdown];
const saveDelay = 300;

type OpenDocument = (starter: string) => Effect.Effect<{
  document: Document; recovered: boolean; repository: Layer.Layer<DocumentRepository>;
}, { readonly _tag: string }>;
type SaveState = "saved" | "saving" | "unavailable" | "conflict";

export function EditorSurface({ starterMarkdown, openDocument }: { starterMarkdown: string; openDocument: OpenDocument }) {
  const [saveState, setSaveState] = useState<SaveState>("saving");
  const [revision, setRevision] = useState<number | null>(null);
  const [title, setTitle] = useState<string>(copy["document.untitled"]);
  const [recovered, setRecovered] = useState(false);
  const editor = useEditor({
    immediatelyRender: false, extensions, content: starterMarkdown, contentType: "markdown",
    onCreate: ({ editor }) => connect(editor),
    editorProps: { attributes: {
      class: styles.writing!, role: "textbox", "aria-multiline": "true", "aria-label": copy["document.label"],
      "data-testid": "editor", "data-revision": revision?.toString() ?? "", "data-save-state": saveState,
    } },
  });

  function connect(editor: Editor) {
    const manager = editor.markdown!;
    const updateTitle = () => {
      const first = editor.state.doc.firstChild;
      setTitle((first?.type.name === "heading" && first.textContent) || copy["document.untitled"]);
    };
    const loaded = Effect.runSync(Effect.result(openDocument(canonicalMarkdown(editor.state.doc, manager))));
    if (Result.isFailure(loaded)) {
      setSaveState("unavailable");
      updateTitle();
      editor.on("update", updateTitle);
      return;
    }
    const { repository, document: initial } = loaded.success;
    let saved = initial;
    editor.chain().setMeta("addToHistory", false).setContent(initial.markdown, { contentType: "markdown", emitUpdate: false }).run();
    updateTitle();
    setRevision(saved.revision);
    setSaveState("saved");
    setRecovered(loaded.success.recovered);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let dirty = false;
    let conflict = false;
    function flush() {
      clearTimeout(timer);
      if (!dirty || conflict) return;
      const markdown = canonicalMarkdown(editor.state.doc, manager);
      const result = Effect.runSync(recordEdit(saved, markdown).pipe(Effect.provide(repository), Effect.result));
      if (Result.isFailure(result)) {
        conflict = result.failure._tag === "RevisionConflict";
        setSaveState(conflict ? "conflict" : "unavailable");
        return;
      }
      dirty = false;
      saved = result.success;
      setRevision(saved.revision);
      setSaveState("saved");
    }
    const changed = () => {
      updateTitle();
      if (conflict) return;
      dirty = true;
      setSaveState("saving");
      clearTimeout(timer);
      timer = setTimeout(flush, saveDelay);
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    editor.on("update", changed);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    editor.on("destroy", () => {
      flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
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
