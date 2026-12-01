import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { selectionFocus } from "../../../src/adapters/inbound/editor/suggestion/focus";

const schema = getSchema(extensions);
const node = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("Use "), schema.text("maps", [schema.mark("bold")]),
  schema.node("hardBreak"), schema.text("now.")])]);
const block = { from: 0, to: node.content.size };

test("reads visible selected words and hard breaks, not Markdown markup or the entire block", () => {
  expect(selectionFocus(node, { from: 5, to: 12 }, block)).toBe("maps\nno");
  expect(selectionFocus(node, { from: 1, to: block.to - 1 }, block)).toBeUndefined();
  expect(selectionFocus(node, { from: 5, to: 5 }, block)).toBeUndefined();
});
