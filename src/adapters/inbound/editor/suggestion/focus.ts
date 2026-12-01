import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { TextRange } from "../../../../domain/model";

export function selectionFocus(doc: Node, selection: TextRange, block: TextRange) {
  if (selection.from === selection.to) return;
  const text = (from: number, to: number) => doc.textBetween(from, to, "\n", node => node.type.name === "hardBreak" ? "\n" : "");
  const focus = text(Math.max(selection.from, block.from), Math.min(selection.to, block.to));
  if (focus && focus !== text(block.from, block.to)) return focus;
}

// Only the view remembers positions; the request carries the writer’s words, never another range.
export const focusKey = new PluginKey<DecorationSet>("selection-focus");
export const focusPlugin = new Plugin<DecorationSet>({
  key: focusKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, last) {
      const remember: boolean | undefined = tr.getMeta(focusKey);
      if (remember === undefined) return last.map(tr.mapping, tr.doc);
      const { from, to } = tr.selection;
      return remember ? DecorationSet.create(tr.doc, [Decoration.inline(from, to, { "data-selection-focus": "" })]) : DecorationSet.empty;
    },
  },
  props: { decorations: state => focusKey.getState(state) },
});
