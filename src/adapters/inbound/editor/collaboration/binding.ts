import { Extension, type Editor } from "@tiptap/core";
import { Collaboration, isChangeOrigin } from "@tiptap/extension-collaboration";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { Plugin, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { getRelativeSelection, yCursorPluginKey, ySyncPluginKey, yUndoPluginKey } from "@tiptap/y-tiptap";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { copy as words } from "../copy";
import { Manuscript, received } from "./manuscript";

export const writers = [
  [words["collab.writer.blue"], "#28669d"], [words["collab.writer.green"], "#386b49"],
] as const;
const identity = (index: number) => ({ name: writers[index]![0], color: writers[index]![1] });
// Which token a writer wears (--writer-blue, --writer-green): the hex colours above travel to the other browser, CSS never paints them.
export const tone = (name: unknown) => (["blue", "green"] as const).find(key => words[`collab.writer.${key}`] === name) ?? "";
const accepted = Symbol("confirmed local accept");
export const remoteTransaction = (tr: Transaction) => isChangeOrigin(tr) && !tr.getMeta(ySyncPluginKey)?.isUndoRedoOperation;
// Every transaction the binding applies: other writers' updates and this writer's own undo and redo.
export const bindingTransaction = isChangeOrigin;

// A native move can precede selectionchange; only read text endpoints owned by the focused writer.
function pendingSelection(view: EditorView) {
  const { doc, selection } = view.state;
  if (!(selection instanceof TextSelection) || !view.hasFocus() || view.composing) return;
  const native = view.dom.ownerDocument.getSelection();
  if (!native || native.rangeCount !== 1 || !native.anchorNode || !native.focusNode || !view.dom.contains(native.anchorNode) || !view.dom.contains(native.focusNode)) return;
  const anchor = view.posAtDOM(native.anchorNode, native.anchorOffset), head = view.posAtDOM(native.focusNode, native.focusOffset);
  if (anchor === selection.anchor && head === selection.head) return;
  const $anchor = doc.resolve(anchor), $head = doc.resolve(head);
  if ($anchor.parent.inlineContent && $head.parent.inlineContent) return new TextSelection($anchor, $head);
}

export function bindManuscript(copy: Manuscript, remember = true) {
  const awareness = new Awareness(copy.doc);
  let index = copy.doc.clientID % writers.length;
  try { const saved = localStorage.getItem("chiri:writer"); const i = writers.findIndex(([name]) => name === saved); if (i >= 0) index = i; } catch { /* Storage may be denied. */ }
  let confirming = false, peerPresence = false;
  awareness.on("change", (_change: unknown, origin: unknown) => { if (origin !== "local") peerPresence = true; });
  const user = identity(index);
  const rememberName = () => {
    try { if (remember && localStorage.getItem("chiri:writer") !== user.name) localStorage.setItem("chiri:writer", user.name); } catch { /* Memory-only browser. */ }
  };
  rememberName();
  return {
    copy, awareness,
    chooseName(joining: boolean) {
      const used = new Set<string>();
      for (const [id, state] of awareness.getStates()) {
        if (id !== awareness.clientID && (joining || id < awareness.clientID)) used.add(state.user?.name);
      }
      if (used.has(writers[index]![0])) {
        const next = writers.findIndex(([name]) => !used.has(name));
        if (next >= 0) index = next;
      }
      const current = identity(index);
      if (awareness.getLocalState()?.user?.name !== current.name) awareness.setLocalStateField("user", current);
      Object.assign(user, current);
      rememberName();
    },
    extensions: [
      Collaboration.configure({ document: copy.doc, yUndoOptions: { trackedOrigins: [accepted] } }),
      CollaborationCaret.configure({ provider: { awareness }, user,
        render(writer) {
          const caret = document.createElement("span"), label = writers.find(([name]) => name === writer.name)?.[0] ?? "";
          caret.className = "writer-caret";
          caret.setAttribute("aria-hidden", "true");
          caret.contentEditable = "false";
          // The label is not a text node in the manuscript: selection and clipboard contain only the writer's words.
          // CSS draws it from these attributes in the writer's token colour (base.css); a narrow sheet's margin holds the initial.
          caret.dataset.writer = label;
          caret.dataset.initial = label.slice(0, 1);
          caret.dataset.tone = tone(label);
          return caret;
        },
        // An element of its own: merged onto a suggestion's del or mark, its tint would replace their wash.
        selectionRender: writer => ({ nodeName: "span", class: "writer-selection", "data-writer": writers.find(([name]) => name === writer.name)?.[0] ?? "", "data-tone": tone(writer.name) }),
      }),
      Extension.create({ name: "peerSelection",
        addProseMirrorPlugins() {
          return [new Plugin({ view(view) {
            const before = ({ origin }: Y.Transaction) => {
              // Adopt before Yjs integrates room changes; a local save acknowledgement isn't a peer edit.
              if (origin !== received) return;
              const selection = pendingSelection(view);
              if (selection) view.dispatch(view.state.tr.setSelection(selection));
            };
            copy.doc.on("beforeTransaction", before);
            return { destroy: () => copy.doc.off("beforeTransaction", before) };
          } })];
        },
        dispatchTransaction({ transaction, next }) {
          if (peerPresence && transaction.getMeta(yCursorPluginKey)) {
            peerPresence = false;
            const selection = pendingSelection(this.editor.view);
            if (selection) transaction.setSelection(selection);
          }
          next(transaction);
        },
      }),
      Extension.create({ name: "confirmedEdit", dispatchTransaction({ transaction, next }) {
        if (confirming) transaction.setMeta("chiri-accept", true).setMeta("preventAutolink", true);
        next(transaction);
      } }),
    ],
    confirm(editor: Editor, update: Uint8Array, transaction: Transaction) {
      const history = yUndoPluginKey.getState(editor.state)!.undoManager, binding = ySyncPluginKey.getState(editor.state)!.binding;
      const selection = getRelativeSelection(binding, editor.state), depth = history.undoStack.length;
      history.stopCapturing();
      confirming = true;
      try {
        Y.applyUpdate(copy.doc, update, accepted);
        // Applying an acknowledged delta bypasses the usual local transaction: capture the selection before its mapping changes.
        if (history.undoStack.length > depth) history.undoStack.at(-1)!.meta.set(binding, selection);
        if (editor.state.doc.eq(transaction.doc)) {
          editor.view.dispatch(editor.state.tr.setSelection(transaction.selection.map(editor.state.doc, editor.state.tr.mapping)));
        }
      } finally { confirming = false; history.stopCapturing(); }
    },
    destroy() { awareness.destroy(); copy.doc.destroy(); },
  };
}
export type Binding = ReturnType<typeof bindManuscript>;
