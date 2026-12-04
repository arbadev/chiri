import { Extension, type Editor } from "@tiptap/core";
import { Collaboration, isChangeOrigin } from "@tiptap/extension-collaboration";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { Plugin, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { getRelativeSelection, yCursorPluginKey, ySyncPluginKey, yUndoPluginKey } from "@tiptap/y-tiptap";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { fromDisk, Manuscript, received } from "./manuscript";
import { cleanName, guest, inkName, inks, nameKey, toneOf, tones } from "./writers";

const flagTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
export function showFlag(caret: HTMLElement) {
  clearTimeout(flagTimers.get(caret));
  caret.dataset.active = "";
  flagTimers.set(caret, setTimeout(() => { delete caret.dataset.active; }, 1600));
}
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
  // The relay says who is connected (`left` when a stream closes, the snapshot on rejoin). A hidden window renews its
  // presence late, so y-protocols' 30 s timeout must not remove a peer: every remote state stays until the relay says otherwise.
  // shortcut: a writer whose network dies without closing the connection stays listed until the relay notices the dead stream.
  awareness.on("update", () => { for (const [id, meta] of awareness.meta) if (id !== awareness.clientID) meta.lastUpdated = Infinity; });
  let tone = tones[copy.doc.clientID % 2]!, preferred = "";
  try {
    const saved = localStorage.getItem("chiri:writer");
    tone = tones.find(key => inkName(key) === saved) ?? tone;
    preferred = cleanName(localStorage.getItem(nameKey));
  } catch { /* Storage may be denied. */ }
  let confirming = false, peerPresence = false;
  awareness.on("change", (_change: unknown, origin: unknown) => { if (origin !== "local") peerPresence = true; });
  // A writer with no name publishes none: every browser then prints the guest placeholder, and the ink tells guests apart.
  const identity = () => ({ name: preferred, color: inks[tone] });
  const user = identity();
  const publish = () => {
    const next = identity(), current = awareness.getLocalState()?.user;
    if (current?.name !== next.name || current?.color !== next.color) awareness.setLocalStateField("user", next);
    Object.assign(user, next);
  };
  const rememberTone = () => {
    try { if (remember && localStorage.getItem("chiri:writer") !== inkName(tone)) localStorage.setItem("chiri:writer", inkName(tone)); } catch { /* Memory-only browser. */ }
  };
  rememberTone();
  return {
    copy, awareness,
    get preferredName() { return preferred; },
    rename(value: string) {
      preferred = cleanName(value);
      try { if (preferred) localStorage.setItem(nameKey, preferred); else localStorage.removeItem(nameKey); } catch { /* This visit only. */ }
      publish();
    },
    chooseName(joining: boolean) {
      const used = new Set<string>();
      for (const [id, state] of awareness.getStates()) {
        if (id !== awareness.clientID && (joining || id < awareness.clientID)) used.add(state.user?.color);
      }
      if (used.has(inks[tone])) tone = tones.find(key => !used.has(inks[key])) ?? tone;
      publish();
      rememberTone();
    },
    extensions: [
      Collaboration.configure({ document: copy.doc, yUndoOptions: { trackedOrigins: [accepted] } }),
      CollaborationCaret.configure({ provider: { awareness }, user,
        render(writer) {
          const caret = document.createElement("span"), flag = document.createElement("span"), tone = toneOf(writer.color);
          caret.className = "writer-caret";
          caret.setAttribute("aria-hidden", "true");
          caret.contentEditable = "false";
          caret.dataset.tone = tone;
          // Generated text, not manuscript DOM text: no flag in selection, copied HTML or the accessibility tree.
          flag.className = "writer-flag";
          // An out-of-flow child in the last noneditable widget makes Chromium insert a real <br> on replacement.
          flag.style.cssText = "position:relative;display:inline-block;inset:auto auto auto -1px;vertical-align:text-top;transform:translateY(-100%)";
          flag.dataset.writer = caret.dataset.writer = cleanName(writer.name) || guest;
          caret.append(flag);
          showFlag(caret);
          return caret;
        },
        // An element of its own: merged onto a suggestion's del or mark, its tint would replace their wash.
        selectionRender: writer => ({ nodeName: "span", class: "writer-selection", "data-writer": cleanName(writer.name) || guest, "data-tone": toneOf(writer.color) }),
      }),
      Extension.create({ name: "peerSelection",
        addProseMirrorPlugins() {
          return [new Plugin({ view(view) {
            const before = ({ origin }: Y.Transaction) => {
              // A stored merge enters a transaction only when it brings unseen changes.
              if (origin !== received && origin !== fromDisk) return;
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
