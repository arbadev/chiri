import { readFileSync } from "node:fs";
import { MarkdownManager } from "@tiptap/markdown";
import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";

import { blockRange, canonicalMarkdown, markdownBlocks } from "../../../src/adapters/inbound/editor/markdown/blocks";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";

const schema = getSchema(extensions);
const manager = new MarkdownManager({ extensions });
const fixtures = [
  ["starter", ["heading", "paragraph", "paragraph", "bulletList"]],
  ["headings", ["heading", "heading", "heading"]],
  ["nested-lists", ["bulletList", "orderedList"]],
  ["emphasis", ["paragraph"]],
  ["links", ["paragraph"]],
  ["code-blocks", ["codeBlock"]],
  ["nested-fence", ["codeBlock"]],
  ["indented-fence", ["codeBlock", "paragraph", "codeBlock", "paragraph"]],
  ["literal-heading", ["paragraph", "blockquote"]],
  ["blockquotes", ["blockquote"]],
  ["rule", ["paragraph", "horizontalRule", "paragraph"]],
  ["mixed", ["heading", "paragraph", "blockquote", "bulletList", "paragraph"]],
] as const;

const readFixture = (name: string) => readFileSync(name === "starter" ? "src/content/starter.md" : `tests/fixtures/markdown/${name}.md`, "utf8");

test.each(fixtures)("%s: Markdown survives one normalization pass", (name, types) => {
  const parsed = manager.parse(readFixture(name));
  const normalized = manager.serialize(parsed);
  const again = manager.parse(normalized);
  expect(parsed.content?.map(node => node.type)).toEqual(types);
  expect(again).toEqual(parsed);
  expect(manager.serialize(again)).toBe(normalized);
});

test.each(fixtures)("%s: every contiguous block range addresses its exact canonical Markdown", (name) => {
  const parsed = manager.parse(readFixture(name));
  const doc = schema.nodeFromJSON(parsed);
  const markdown = canonicalMarkdown(doc, manager);
  const blocks = markdownBlocks(doc, manager);
  const strings = (parsed.content ?? []).map(node => manager.serialize(node));
  expect(markdown).toBe(strings.join("\n\n"));
  expect(manager.parse(markdown)).toEqual(parsed);
  doc.forEach((start, pos, i) => {
    const cursor = pos + Math.floor(start.nodeSize / 2);
    const target = blockRange(blocks, { from: cursor, to: cursor });
    expect(target && markdown.slice(target.from, target.to)).toBe(strings[i]);
    doc.forEach((end, endPos, j) => {
      if (j < i) return;
      const range = blockRange(blocks, { from: cursor, to: endPos + end.nodeSize });
      expect(range && markdown.slice(range.from, range.to)).toBe(strings.slice(i, j + 1).join("\n\n"));
    });
  });
});

test.each([
  ["a\nb", "a b"], ["a\nb\n===", "# a b"], ["> a\n> b", "> a b"], ["- a\n  b", "- a b"],
  ["a  \nb", "a  \nb"], ["a\\\nb", "a  \nb"], ["```md\na\nb\n```", "```md\na\nb\n```"],
  ["- 1. first\n  continued", "- 1\\. first continued"], ["1. first  \n   continued", "1. first  \ncontinued"],
  ["North  \nGate\n===", "# North<br>Gate"],
] as const)("prose wraps join, explicit breaks and code do not: %j", (source, expected) => {
  const doc = schema.nodeFromJSON(manager.parse(source));
  const stored = canonicalMarkdown(doc, manager);
  expect(stored).toBe(expected);
  expect(schema.nodeFromJSON(manager.parse(stored)).eq(doc)).toBe(true);
});

test.each([
  ["- <img src=\"https://example.org/image.png\">", "<img src=\"https://example.org/image.png\">"],
  ["<!-- first\n\nlast -->", "<!-- firstlast -->"],
  ["<!-- note\n\nhttps://example.org/\n-->", "<!-- notehttps://example.org/-->"],
  ["<details>\nVisit https://example.org/ for directions.\n</details>", "<details>Visit https://example.org/ for directions.</details>"],
  ["Use <kbd\ntitle=\"hint\">K</kbd>.", "Use <kbd title=\"hint\">K</kbd>."],
] as const)("literal HTML in a list, block or wrapped attribute is stable: %j", (source, text) => {
  const doc = schema.nodeFromJSON(manager.parse(source));
  doc.check();
  expect(doc.textContent).toBe(text);
  doc.descendants(node => { expect(node.marks).toHaveLength(0); });
  const stored = canonicalMarkdown(doc, manager), reloaded = schema.nodeFromJSON(manager.parse(stored));
  expect(reloaded.eq(doc)).toBe(true);
  expect(canonicalMarkdown(reloaded, manager)).toBe(stored);
});

test("formatting inside escaped tag-shaped text is still Markdown", () => {
  const source = 'Use &lt;kbd title="**Esc**"&gt;';
  const doc = schema.nodeFromJSON(manager.parse(source));
  expect(doc.firstChild!.child(1).marks[0]?.type.name).toBe("bold");
  expect(canonicalMarkdown(doc, manager)).toBe(source);
});

test("an indented paragraph after a list stays a sibling rather than another item", () => {
  const list = manager.parse("- First").content![0]!;
  const doc = schema.nodeFromJSON({ type: "doc", content: [list, { type: "paragraph", content: [{ type: "text", text: "  - still literal" }] }] });
  const stored = canonicalMarkdown(doc, manager);
  expect(schema.nodeFromJSON(manager.parse(stored)).eq(doc)).toBe(true);
});

test("a target with an escaped marker, joined wrap and literal tag maps to exactly its stored bytes", () => {
  const doc = schema.nodeFromJSON(manager.parse("# Before\n\n\\- A wrapped\nline with <kbd>K</kbd>.\n\nAfter"));
  const blocks = markdownBlocks(doc, manager);
  const range = blockRange(blocks, { from: blocks[1]!.editorFrom + 2, to: blocks[1]!.editorTo - 1 });
  expect(doc.child(1).textContent).toBe("- A wrapped line with <kbd>K</kbd>.");
  const markdown = canonicalMarkdown(doc, manager);
  expect(range && markdown.slice(range.from, range.to)).toBe("\\- A wrapped line with &lt;kbd&gt;K&lt;/kbd&gt;.");
  expect(schema.nodeFromJSON(manager.parse(markdown)).eq(doc)).toBe(true);
});

test("unsupported link protocols leave their label, not a destination in saved Markdown", () => {
  const doc = schema.nodeFromJSON(manager.parse("[Keep **this**](unlisted:note) and [our site](https://example.org)"));
  expect(canonicalMarkdown(doc, manager)).toBe("Keep **this** and [our site](https://example.org)");
});

test("a text selection touching only the edge of a neighbouring paragraph does not target it", () => {
  const blocks = markdownBlocks(schema.nodeFromJSON(manager.parse("# Notes\n\nShort first paragraph.\n\nSecond paragraph.")), manager);
  const [heading, first, second] = blocks as [typeof blocks[number], typeof blocks[number], typeof blocks[number]];
  const expected = { from: first.from, to: first.to };
  expect(blockRange(blocks, { from: first.editorFrom + 1, to: second.editorFrom + 1 })).toEqual(expected);
  expect(blockRange(blocks, { from: heading.editorTo - 1, to: first.editorTo - 1 })).toEqual(expected);
});

test("cursor at the end, empty paragraph, and nested list boundaries", () => {
  const doc = schema.nodeFromJSON(manager.parse("- One\n  - Two\n\nAfter"));
  const blocks = markdownBlocks(doc, manager);
  const end = doc.content.size;
  const after = blocks[1]!;
  expect(blockRange(blocks, { from: end, to: end })).toEqual({ from: after.from, to: after.to });
  expect(blockRange(blocks, { from: after.editorFrom, to: after.editorFrom })).toEqual({ from: after.from, to: after.to });
  const empty = schema.topNodeType.createAndFill()!;
  expect(blockRange(markdownBlocks(empty, manager), { from: 1, to: 1 })).toBeNull();
});
