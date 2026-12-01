import { readFileSync } from "node:fs";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { expect, test } from "vitest";

const manager = new MarkdownManager({ extensions: [StarterKit] });
const fixtures = [
  ["headings", ["heading", "heading", "heading"]],
  ["nested-lists", ["bulletList", "orderedList"]],
  ["emphasis", ["paragraph"]],
  ["links", ["paragraph"]],
  ["code-blocks", ["codeBlock"]],
  ["blockquotes", ["blockquote"]],
  ["rule", ["paragraph", "horizontalRule", "paragraph"]],
  ["mixed", ["heading", "paragraph", "blockquote", "bulletList", "paragraph"]],
] as const;

test.each(fixtures)("%s: Markdown survives one normalization pass", (name, types) => {
  const source = readFileSync(`tests/fixtures/markdown/${name}.md`, "utf8");
  const parsed = manager.parse(source);
  const normalized = manager.serialize(parsed);
  const again = manager.parse(normalized);
  expect(parsed.content?.map(node => node.type)).toEqual(types);
  expect(again).toEqual(parsed);
  expect(manager.serialize(again)).toBe(normalized);
});
