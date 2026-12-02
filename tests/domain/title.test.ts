import { readdirSync, readFileSync } from "node:fs";
import { MarkdownManager } from "@tiptap/markdown";
import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";
import { canonicalMarkdown } from "../../src/adapters/inbound/editor/markdown/blocks";
import { extensions } from "../../src/adapters/inbound/editor/markdown/extensions";
import { documentTitle } from "../../src/domain/title";

const schema = getSchema(extensions);
const manager = new MarkdownManager({ extensions });
// The header's rule today: the text of the first block when it is a heading.
const headerTitle = (markdown: string) => {
  const first = schema.nodeFromJSON(manager.parse(markdown)).firstChild;
  return first?.type.name === "heading" && first.textContent || null;
};

test.each([
  ["# 📝 Notes\n\nDeadlines are very important.", "📝 Notes"],
  ["## Second level", "Second level"],
  ["###### Sixth level", "Sixth level"],
  ["   # Three spaces in", "Three spaces in"],
  ["#\tAfter a tab", "After a tab"],
  ["# Closing marks ##", "Closing marks"],
  ["# C# and ## and trailing ##", "C# and ## and trailing"],
  ["# Escaped closing \\#", "Escaped closing #"],
  ["# A **bold** and *it* and `code` and ***both***", "A bold and it and code and both"],
  ["# Strike ~~gone~~ under <u>u</u>", "Strike gone under u"],
  ["# See [the docs](https://example.com/a_(b)) and [**bold link**](https://x.y/z \"title\")", "See the docs and bold link"],
  ["# Stars \\* and \\_under\\_ and \\`tick\\` and \\[brackets\\] and &lt;tag&gt; &amp; amp", "Stars * and _under_ and `tick` and [brackets] and <tag> & amp"],
  ["# ``code with `ticks` inside`` and `` `starts with a tick ``", "code with `ticks` inside and `starts with a tick"],
  ["# ends with backslash\\\\", "ends with backslash\\"],
  ["# a<br>b", "ab"],
  ["# &amp;amp; stays one entity", "&amp; stays one entity"],
  ["#", null],
  ["# ", null],
  ["# ##", null],
  ["####### Seven marks", null],
  ["#Hashtag", null],
  ["\\# Escaped", null],
  ["    # Indented code", null],
  ["\n\n# After blank lines", null],
  ["> # Quoted", null],
  ["- # Listed", null],
  ["```\n# Inside code\n```", null],
  ["Intro first.\n\n# A later heading", null],
  ["", null],
])("%j has the title %j, as the editor shows it", (markdown, title) => {
  expect(documentTitle(markdown)).toBe(title);
  expect(headerTitle(markdown)).toBe(title);
});

test("every Markdown fixture, once the editor has written it, has the title the header shows", () => {
  const files = ["src/content/starter.md", ...readdirSync("tests/fixtures/markdown").map(name => `tests/fixtures/markdown/${name}`)];
  for (const file of files) {
    const markdown = canonicalMarkdown(schema.nodeFromJSON(manager.parse(readFileSync(file, "utf8"))), manager);
    expect(documentTitle(markdown), file).toBe(headerTitle(markdown));
  }
  expect(documentTitle(readFileSync("src/content/starter.md", "utf8"))).toBe("A shelf for spare seeds");
});

test("a heading the editor writes keeps its text through the title, whatever marks and symbols it holds", () => {
  const text = (value: string, ...marks: string[]) => ({ type: "text", text: value, marks: marks.map(type => type === "link" ? { type, attrs: { href: "https://example.com/a_(b)" } } : { type }) });
  const headings = [
    [text("Plain title")],
    [text("Mixed "), text("bold", "bold"), text(" "), text("italic", "italic"), text(" "), text("code", "code"), text(" "), text("gone", "strike"), text(" "), text("under", "underline")],
    [text("See "), text("the docs", "link"), text(" and "), text("bold link", "bold", "link")],
    [text("Stars * _under_ `tick` [brackets] <tag> & amp ~tilde~ back\\slash |pipe| > gt")],
    [text("code with `ticks` inside", "code")],
    [text("`starts with a tick", "code")],
    [text("bold with * star", "bold")],
    [text("C# and ## and trailing ##")],
    [text("  spaces around  ")],
    [text("x_y snake_case 2*3 café 😀  nbsp \"quoted\" 'apos'")],
    [text("a"), { type: "hardBreak" }, text("b")],
  ];
  for (const content of headings) {
    const doc = schema.nodeFromJSON({ type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content }, { type: "paragraph", content: [text("Body.")] }] });
    const markdown = canonicalMarkdown(doc, manager);
    expect(documentTitle(markdown), markdown).toBe(headerTitle(markdown));
  }
});

test("a heading is read up to its first 1,000 characters, so a long run of backticks stays cheap", () => {
  expect(documentTitle(`# ${"a".repeat(5000)}`)).toBe("a".repeat(1000));
  expect(documentTitle(`# ${"a".repeat(999)}😀`)).toBe("a".repeat(999));
  const started = performance.now();
  expect(documentTitle(`# ${"`".repeat(100_000)}`)).toBe("`".repeat(1000));
  expect(performance.now() - started).toBeLessThan(250);
});
