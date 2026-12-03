import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { TextRange } from "../../../../domain/model";
import { transactionMapping } from "./mapping";

function visibleText(doc: Node, from: number, to: number) {
  return doc.textBetween(from, to, "\n", node => node.type.name === "hardBreak" ? "\n" : "");
}

function clipped(selection: TextRange, block: TextRange) {
  return { from: Math.max(selection.from, block.from), to: Math.min(selection.to, block.to) };
}

export function selectionFocus(doc: Node, selection: TextRange, block: TextRange) {
  if (selection.from === selection.to) return;
  // Selectable block edges include atoms such as a horizontal rule, even though it has no text.
  if (selection.from <= Selection.near(doc.resolve(block.from)).from && selection.to >= Selection.near(doc.resolve(block.to), -1).to) return;
  const { from, to } = clipped(selection, block);
  return visibleText(doc, from, to);
}

// Only the view remembers positions; the request carries the writer’s words, never another range.
export const focusKey = new PluginKey<DecorationSet>("selection-focus");
export const focusPlugin = new Plugin<DecorationSet>({
  key: focusKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, last) {
      const markFocus: { block: TextRange; focus: string } | false | undefined = tr.getMeta(focusKey);
      if (markFocus === false) return DecorationSet.empty;
      if (markFocus) {
        const { from, to } = clipped(tr.selection, markFocus.block);
        return DecorationSet.create(tr.doc, [Decoration.inline(from, to, { "data-selection-focus": "" }, { focus: markFocus.focus })]);
      }
      if (!tr.docChanged || last === DecorationSet.empty) return last;
      const mapped = last.map(transactionMapping(tr), tr.doc), [mark] = mapped.find();
      // Don't underline a different quote if the writer overwrote the selection.
      return mark && visibleText(tr.doc, mark.from, mark.to) === mark.spec.focus ? mapped : DecorationSet.empty;
    },
  },
  props: { decorations: state => focusKey.getState(state) },
});
