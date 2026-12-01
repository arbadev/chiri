import { EditorState, TextSelection } from "@tiptap/pm/state";
import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { focusKey, focusPlugin, selectionFocus } from "../../../src/adapters/inbound/editor/suggestion/focus";

const schema = getSchema(extensions);
const node = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("Use "), schema.text("maps", [schema.mark("bold")]),
  schema.node("hardBreak"), schema.text("now.")])]);
const block = { from: 0, to: node.content.size };

test("reads visible selected words and hard breaks, not Markdown markup or the entire block", () => {
  expect(selectionFocus(node, { from: 5, to: 12 }, block)).toBe("maps\nno");
  expect(selectionFocus(node, { from: 1, to: block.to - 1 }, block)).toBeUndefined();
  expect(selectionFocus(node, { from: 5, to: 5 }, block)).toBeUndefined();
});

test("all the words are still a partial selection if a horizontal rule is outside it", () => {
  const doc = schema.node("doc", null, [schema.node("blockquote", null, [schema.node("paragraph", null, [schema.text("ink")]), schema.node("horizontalRule")])]);
  const target = { from: 0, to: doc.content.size };
  expect(selectionFocus(doc, { from: 2, to: 5 }, target)).toBe("ink");
  expect(selectionFocus(doc, target, target)).toBeUndefined();
});

test("the underline follows the selected quote but never marks words that replaced it", () => {
  let state = EditorState.create({ doc: node, plugins: [focusPlugin] });
  state = state.apply(state.tr.setSelection(TextSelection.create(node, 5, 9)).setMeta(focusKey, { block, focus: "maps" }));
  state = state.apply(state.tr.insertText("Please ", 1));
  expect(focusKey.getState(state)!.find()).toMatchObject([{ from: 12, to: 16 }]);
  state = state.apply(state.tr.insertText("pens", 12, 16));
  expect(focusKey.getState(state)!.find()).toEqual([]);
});
