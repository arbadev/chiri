import { MarkdownManager } from "@tiptap/markdown";
import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";
import { canonicalMarkdown } from "../../src/adapters/inbound/editor/markdown/blocks";
import { extensions } from "../../src/adapters/inbound/editor/markdown/extensions";
import { documentOpening, documentTitle } from "../../src/domain/title";

const schema = getSchema(extensions);
const manager = new MarkdownManager({ extensions });
const written = (...content: object[]) => canonicalMarkdown(schema.nodeFromJSON({ type: "doc", content }), manager);
const text = (value: string, ...marks: string[]) => ({ type: "text", text: value, marks: marks.map(type => type === "link" ? { type, attrs: { href: "https://example.com/a_(b)" } } : { type }) });
const paragraph = (...content: object[]) => ({ type: "paragraph", content });
const item = (words: string) => ({ type: "listItem", content: [paragraph(text(words))] });

test.each([
  ["", ""],
  ["# A shelf for spare seeds", ""],
  ["# Field notes\n\n", ""],
  ["#", ""],
  ["# A shelf for spare seeds\n\nWe are able to make use of the seed shelf.", "We are able to make use of the seed shelf."],
  ["Notes without a heading.", "Notes without a heading."],
  ["Intro first.\n\n# A later heading", "Intro first."],
  ["\n\nAfter blank lines.", "After blank lines."],
  ["- Painted Lady\n- Pea\n- Bean.", "Painted Lady; Pea; Bean."],
  ["1. First,\n2. then second", "First, then second"],
  ["> A **quoted** line\n> and its _end_", "A quoted line; and its end"],
  ["# Title\n\n## A subheading\n\nIts paragraph.", "A subheading"],
  ["```sh\nnpm run dev\n```", "npm run dev"],
  ["# Title\n\n---\n\nAfter a rule.", "After a rule."],
  ["See [the docs](https://example.com/a_(b)) and `code` and \\*stars\\* &amp; more", "See the docs and code and *stars* & more"],
  ["Café über naïve", "Café über naïve"],
  ["---", "---"],
  ["```\n```", "```"],
])("%j opens with %j", (markdown, opening) => {
  expect(documentOpening(markdown)).toBe(opening);
});

test("an empty document is the only one with no title and no opening", () => {
  for (const markdown of ["", "#", "\n\n", "# \n\n"]) expect([documentTitle(markdown), documentOpening(markdown)], markdown).toEqual([null, ""]);
  for (const markdown of ["# Title", "Words", "---", "- ", "> "]) {
    expect(documentTitle(markdown) !== null || documentOpening(markdown) !== "", markdown).toBe(true);
  }
});

test("the opening reads a block the editor writes as the editor shows its words", () => {
  const blocks = [
    paragraph(text("Mixed "), text("bold", "bold"), text(" "), text("italic", "italic"), text(" "), text("code", "code"), text(" and "), text("a link", "link")),
    paragraph(text("Stars * _under_ `tick` [brackets] <tag> & amp ~tilde~ back\\slash")),
    paragraph(text("x_y snake_case 2*3 café 😀 \"quoted\" 'apos'")),
    paragraph(text("1. not a list, # not a heading, > not a quote")),
  ];
  for (const block of blocks) {
    const markdown = written(block);
    expect(documentOpening(markdown), markdown).toBe(schema.nodeFromJSON(block).textContent);
    expect(documentOpening(written({ type: "heading", attrs: { level: 1 }, content: [text("A title")] }, block)), markdown)
      .toBe(schema.nodeFromJSON(block).textContent);
  }
  expect(documentOpening(written({ type: "bulletList", content: [item("Eggs"), item("Milk")] }, paragraph(text("After."))))).toBe("Eggs; Milk");
  expect(documentOpening(written({ type: "blockquote", content: [paragraph(text("Quoted words."))] }))).toBe("Quoted words.");
});

test("a long opening stops at a whole word near 120 characters, never inside a character", () => {
  const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ");
  const opening = documentOpening(long);
  expect(opening.length).toBeLessThanOrEqual(120);
  expect(opening.length).toBeGreaterThan(100);
  expect(long.startsWith(opening)).toBe(true);
  expect(long[opening.length]).toBe(" ");
  expect(documentOpening("a".repeat(119) + "😀" + "b".repeat(50))).toBe("a".repeat(119));
  expect(documentOpening("x".repeat(500))).toBe("x".repeat(120));
});

test("only the first 1,000 characters after the title are read, so a long run of backticks stays cheap", () => {
  const started = performance.now();
  expect(documentOpening("`".repeat(100_000))).toBe("`".repeat(120));
  expect(documentOpening(`# Title\n\n${"a ".repeat(100_000)}`)).toHaveLength(119);
  expect(performance.now() - started).toBeLessThan(250);
});
