import { readFileSync } from "node:fs";
import { MarkdownManager } from "@tiptap/markdown";
import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";

import { blockRange, canonicalMarkdown, markdownBlocks } from "../../../src/adapters/inbound/editor/markdown/blocks";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { documentTitle } from "../../../src/domain/title";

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

const reload = (markdown: string) => canonicalMarkdown(schema.nodeFromJSON(manager.parse(markdown)), manager);
const codeBlocks = (markdown: string) => {
  const code: string[] = [];
  schema.nodeFromJSON(manager.parse(markdown)).descendants(node => { if (node.type.name === "codeBlock") code.push(node.textContent); });
  return code;
};

test.each([
  ["a numbered step", "# Setup\n\n1. Install:\n\n   ```sh\n   npm ci\n   ```\n\n2. Run it.", "npm ci"],
  ["a step with a ) marker", "1) Install:\n\n   ```sh\n   npm ci\n   ```\n\n2) Run it.", "npm ci"],
  ["a lettered step", "a. Install:\n\n   ```sh\n   npm ci\n   ```\n\nb. Run it.", "npm ci"],
  ["a two-digit step", "10. Install:\n\n    ```sh\n    npm ci\n    ```", "npm ci"],
  ["a nested numbered step", "1. Outer\n   1. Install:\n\n      ```sh\n      npm ci\n      ```\n\n   2. Run", "npm ci"],
  ["a step whose code is indented", "1. Define:\n\n   ```py\n   def f():\n       return 1\n   ```", "def f():\n    return 1"],
  ["a step whose first code line is deeper than its fence", "1. Define:\n\n   ```py\n       first\n   second\n   ```", "    first\nsecond"],
  ["a step whose code holds tabs", "1. Build:\n\n   ```make\n   all:\n   \techo hi\n   ```", "all:\n\techo hi"],
  ["a step indented with tabs", "1.\tInstall:\n\n\t```sh\n\tnpm ci\n\t```", "npm ci"],
  ["a step indented four spaces", "1. Install:\n\n    ```sh\n    npm ci\n    ```", "npm ci"],
  ["a step with two spaces after its marker", "1.  Install:\n\n    ```sh\n    npm ci\n    ```", "npm ci"],
  ["a tab-indented step whose code is indented", "1. Define:\n\n\t```py\n\tdef f():\n\t\treturn 1\n\t```", "def f():\n\treturn 1"],
  ["a tab-indented Makefile step", "1. Build:\n\n\t```make\n\tall:\n\t\techo hi\n\t```", "all:\n\techo hi"],
  ["a step whose closing fence sits further in", "1. Define:\n\n   Then:\n\n   ```py\n   def f():\n       return 1\n    ```", "def f():\n    return 1"],
  ["a step whose fence opens further in than it closes", "1. Define:\n\n    ```py\n    def f():\n   ```", "def f():"],
  ["a step whose code keeps its own indentation past a deeper closing fence", "1. Step:\n\n   ```\n     x\n     ```", "  x"],
  ["a step whose fence follows its text directly", "1. Install:\n   ```sh\n   npm ci\n   ```\n2. Run it.", "npm ci"],
  ["a step with code after a paragraph", "1. Define:\n\n   Then:\n\n   ```py\n   def f():\n       return 1\n   ```", "def f():\n    return 1"],
  ["a numbered step in a bullet", "- Parent\n\n  1. Install:\n\n     ```sh\n     npm ci\n     ```", "npm ci"],
  ["a numbered step in a quote", "> 1. Install:\n>\n>    ```sh\n>    npm ci\n>    ```", "npm ci"],
] as const)("code in %s keeps its bytes over three reloads", (_shape, source, code) => {
  expect(codeBlocks(source)).toEqual([code]);
  const stored = reload(source);
  let markdown = stored;
  for (let i = 0; i < 3; i++) markdown = reload(markdown);
  expect(markdown).toBe(stored);
  expect(codeBlocks(stored)).toEqual([code]);
});

test.each([
  ["a table", "1. Step:\n\n   | a | b |\n   |---|---|\n   | 1 | 2 |"],
  ["a table after a paragraph", "1. Step:\n\n   Before:\n\n   | a | b |\n   |---|---|\n   | 1 | 2 |"],
  ["literal HTML after a paragraph", "1. Step:\n\n   Before:\n\n   <div>\n   line two\n   </div>"],
] as const)("%s in a numbered step reloads unchanged and never turns into code", (_shape, source) => {
  const stored = reload(source);
  let markdown = stored;
  for (let i = 0; i < 4; i++) markdown = reload(markdown);
  expect(markdown).toBe(stored);
  expect(codeBlocks(markdown)).toEqual([]);
});

test.each([
  ["a bullet", "- Install:\n\n  ```sh\n  npm ci\n  ```", "npm ci"],
  ["a quote", "> ```sh\n> npm ci\n> ```", "npm ci"],
  ["indented code", "    indented code\n      more", "indented code\n  more"],
  ["a fence closed further in", "```\n  code\n  ```", "  code"],
] as const)("code in %s outside a numbered list is read as before", (_shape, source, code) => {
  expect(codeBlocks(source)).toEqual([code]);
  expect(codeBlocks(reload(source))).toEqual([code]);
});

test.each([
  "1. outer\n\n   1.\n      foo", "1. outer\n\n   - a\n\n   2.\n      foo",
])("a nested numbered item with an empty first line still parses and reloads unchanged: %j", source => {
  const doc = schema.nodeFromJSON(manager.parse(source));
  expect(() => doc.check()).not.toThrow();
  expect(doc.textContent).toContain("foo");
  const stored = canonicalMarkdown(doc, manager);
  expect(reload(stored)).toBe(stored);
});

test("a target holding a numbered step with a code block maps to exactly its stored bytes", () => {
  const doc = schema.nodeFromJSON(manager.parse("# Setup\n\n1. Install:\n\n   ```sh\n   npm ci\n   ```\n\n2. Run it.\n\nDone."));
  const blocks = markdownBlocks(doc, manager), markdown = canonicalMarkdown(doc, manager);
  let inCode = 0;
  doc.descendants((node, pos) => { if (node.type.name === "codeBlock") inCode = pos + 2; });
  const target = blockRange(blocks, { from: inCode, to: inCode });
  expect(target).toEqual({ from: blocks[1]!.from, to: blocks[1]!.to });
  const original = markdown.slice(target!.from, target!.to);
  expect(original).toBe("1. Install:\n   ```sh\n   npm ci\n   ```\n2. Run it.");
  expect(schema.nodeFromJSON(manager.parse(original)).firstChild!.eq(doc.child(1))).toBe(true);
});

test.each([
  "Run **`npm run dev`** first.", "Set *`strict`* on.", "Drop ~~`flag`~~ now.", "Run **npm `run` dev** first.",
  "See [`useEditor`](https://example.com/api) for details.", "Read [**`setup`**](https://example.com/setup) first.",
  "Keep **where the owner keeps `.env.local`** private.", "Call [`api`](https://example.com/api)`()` now.",
  "Use `npm`**`ci`** here.", "Type `Vec<`*`T`*`>` here.", "## Run `npm`**`ci`** now",
] as const)("code inside another mark passes the paste check, innermost, with the same bytes: %s", source => {
  const doc = schema.nodeFromJSON(manager.parse(source));
  expect(() => doc.check()).not.toThrow();
  doc.descendants(node => { if (node.marks.some(mark => mark.type.name === "code")) expect(node.marks.at(-1)!.type.name).toBe("code"); });
  expect(canonicalMarkdown(doc, manager)).toBe(source);
  expect(reload(source)).toBe(source);
});

test.each([
  ["bold over part of a code span", [["npm ", []], ["run", ["bold"]], [" dev", []]], "Run `npm` **`run`** `dev` now.", ["npm", "run", "dev"]],
  ["a link over part of a code span", [["Element", ["link"]], [".querySelector()", []]], "Run [`Element`](https://example.com/x)`.querySelector()` now.", ["Element", ".querySelector()"]],
  ["code over bold and plain words", [["npm", ["bold"]], [" run", []]], "Run **`npm`** `run` now.", ["npm", "run"]],
  ["bold between backticks in code", [["`", []], ["npm", ["bold"]], ["`", []]], "Run `` ` ``**`npm`**`` ` `` now.", ["`", "npm", "`"]],
  ["bold after a backtick in code", [["a`", []], ["b", ["bold"]]], "Run `` a` ``**`b`** now.", ["a`", "b"]],
] as const)("%s is written outside the code and reads back the same", (_shape, pieces, stored, code) => {
  const marks = (names: readonly string[]) => [...names.map(type => type === "link" ? { type, attrs: { href: "https://example.com/x" } } : { type }), { type: "code" }];
  const content = [{ type: "text", text: "Run " }, ...pieces.map(([text, names]) => ({ type: "text", text, marks: marks(names) })), { type: "text", text: " now." }];
  expect(canonicalMarkdown(schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph", content }] }), manager)).toBe(stored);
  const reloaded = schema.nodeFromJSON(manager.parse(stored)), spans: string[] = [];
  reloaded.descendants(node => { if (node.marks.some(mark => mark.type.name === "code")) spans.push(node.text!); });
  expect(spans).toEqual(code);
  expect(canonicalMarkdown(reloaded, manager)).toBe(stored);
});

test("a reference link whose text is code keeps its address", () => {
  const doc = schema.nodeFromJSON(manager.parse("Call [`createEditor`][api] once.\n\n[api]: https://example.com/api"));
  expect(() => doc.check()).not.toThrow();
  expect(canonicalMarkdown(doc, manager)).toBe("Call [`createEditor`](https://example.com/api) once.");
});

test("this repository's live-check runbook parses into blocks and reloads unchanged", () => {
  const doc = schema.nodeFromJSON(manager.parse(readFileSync("docs/live-checks.md", "utf8")));
  expect(() => doc.check()).not.toThrow();
  expect(doc.firstChild!.type.name).toBe("heading");
  const stored = canonicalMarkdown(doc, manager);
  expect(reload(stored)).toBe(stored);
});

test.each([
  ["an image line", "![diagram](https://example.com/d.png)", "!\\[diagram\\](https://example.com/d.png)"],
  ["an image in a list item", "- ![diagram](https://example.com/d.png)", "- !\\[diagram\\](https://example.com/d.png)"],
  ["an image in a quote", "> ![diagram](https://example.com/d.png)", "> !\\[diagram\\](https://example.com/d.png)"],
  ["two badges on a line", "![build](https://img.shields.io/b.svg) ![npm](https://img.shields.io/n.svg)", "!\\[build\\](https://img.shields.io/b.svg) !\\[npm\\](https://img.shields.io/n.svg)"],
  ["an image with a title in a sentence", "See ![d](https://example.com/d.png \"Diagram\") here.", "See !\\[d\\](https://example.com/d.png \"Diagram\") here."],
] as const)("%s stays visible text without a link over reloads", (_shape, source, stored) => {
  const doc = schema.nodeFromJSON(manager.parse(source));
  doc.descendants(node => { expect(node.marks).toHaveLength(0); });
  expect(canonicalMarkdown(doc, manager)).toBe(stored);
  expect(schema.nodeFromJSON(manager.parse(stored)).eq(doc)).toBe(true);
  expect(reload(stored)).toBe(stored);
});

test("a linked badge whose address holds & keeps its text and its link over reloads", () => {
  const source = "[![build](https://img.shields.io/b.svg?branch=main&event=push)](https://ci.example.com)";
  const stored = reload(source);
  expect(stored).toBe("[!\\[build\\](https://img.shields.io/b.svg?branch=main&amp;event=push)](https://ci.example.com)");
  expect(reload(stored)).toBe(stored);
  const doc = schema.nodeFromJSON(manager.parse(stored));
  expect(doc.textContent).toBe("![build](https://img.shields.io/b.svg?branch=main&event=push)");
  expect(doc.firstChild!.firstChild!.marks.map(mark => mark.attrs.href)).toEqual(["https://ci.example.com"]);
});

test("an image line outside a link keeps its source text exactly, escapes and entities included", () => {
  for (const source of ["![a\\*b](d.png)", "![Tom &amp; Jerry](d.png)"]) {
    const doc = schema.nodeFromJSON(manager.parse(source));
    expect(doc.textContent).toBe(source);
    expect(schema.nodeFromJSON(manager.parse(reload(source))).textContent).toBe(source);
  }
});

test("a written link beside a literal image keeps its address", () => {
  const stored = reload("![d](https://example.com/d.png) and [the docs](https://example.com/docs)");
  expect(stored).toBe("!\\[d\\](https://example.com/d.png) and [the docs](https://example.com/docs)");
  const links: string[] = [];
  schema.nodeFromJSON(manager.parse(stored)).descendants(node => { for (const mark of node.marks) links.push(`${node.text}->${mark.attrs.href}`); });
  expect(links).toEqual(["the docs->https://example.com/docs"]);
});

const heading = (level: number, ...content: object[]) => ({ type: "heading", attrs: { level }, content });
const plain = (text: string, ...marks: object[]) => ({ type: "text", text, marks });

test.each([
  ["C# ##", "# C# \\##"], ["Issue #", "# Issue \\#"], ["##", "# \\##"], ["Plan\t#", "# Plan\t\\#"],
] as const)("a heading ending in a space and number signs keeps them, its run escaped as CommonMark asks: %j", (text, stored) => {
  const doc = schema.nodeFromJSON({ type: "doc", content: [heading(1, plain(text))] });
  expect(canonicalMarkdown(doc, manager)).toBe(stored);
  expect(schema.nodeFromJSON(manager.parse(stored)).eq(doc)).toBe(true);
  expect(reload(stored)).toBe(stored);
  expect(documentTitle(stored)).toBe(text);
});

test.each([
  ["after bold text", [heading(2, plain("C#", { type: "bold" }), plain(" ##"))], "## **C#** \\##"],
  ["in a quote", [{ type: "blockquote", content: [heading(3, plain("Release #"))] }], "> ### Release \\#"],
] as const)("a heading's trailing number signs are escaped %s too", (_shape, content, stored) => {
  const doc = schema.nodeFromJSON({ type: "doc", content });
  expect(canonicalMarkdown(doc, manager)).toBe(stored);
  expect(schema.nodeFromJSON(manager.parse(stored)).eq(doc)).toBe(true);
});

test.each([
  ["# C# \\##", "C# ##", "# C# \\##"], ["## Issue \\#", "Issue #", "## Issue \\#"],
  ["# Title ##", "Title", "# Title"], ["## C# ##", "C#", "## C#"], ["# Issue #", "Issue", "# Issue"],
] as const)("pasted Markdown %j reads as the heading %j, a real closing sequence as before", (source, text, stored) => {
  const doc = schema.nodeFromJSON(manager.parse(source));
  expect(doc.firstChild!.textContent).toBe(text);
  expect(canonicalMarkdown(doc, manager)).toBe(stored);
});

const linked = (href: string, title: string | null = null) => ({ type: "doc", content: [{ type: "paragraph", content: [
  plain("Read "), plain("the plan", { type: "link", attrs: { href, title } }), plain(" first."),
] }] });

test.each([
  ["a space", "https://example.com/team plan.pdf", null, "Read [the plan](<https://example.com/team plan.pdf>) first."],
  ["a space and a title", "https://example.com/team plan.pdf", "Q3 plan", "Read [the plan](<https://example.com/team plan.pdf> \"Q3 plan\") first."],
  ["a space and angle brackets", "https://example.com/a b<c>", null, "Read [the plan](<https://example.com/a b\\<c\\>>) first."],
  ["a space and backslashes", "https://example.com/a\\b c\\", null, "Read [the plan](<https://example.com/a\\\\b c\\\\>) first."],
  ["a tab", "https://example.com/a\tb", null, "Read [the plan](<https://example.com/a\tb>) first."],
] as const)("a link whose address holds %s is stored between angle brackets and reloads as the same link", (_shape, href, title, stored) => {
  const doc = schema.nodeFromJSON(linked(href, title));
  expect(canonicalMarkdown(doc, manager)).toBe(stored);
  expect(schema.nodeFromJSON(manager.parse(stored)).eq(doc)).toBe(true);
  expect(reload(stored)).toBe(stored);
});

test("a link pasted as Markdown with a spaced address between angle brackets keeps that address and those bytes", () => {
  const source = "Read [the plan](<https://example.com/team plan.pdf>) first.";
  const doc = schema.nodeFromJSON(manager.parse(source));
  expect(doc.eq(schema.nodeFromJSON(linked("https://example.com/team plan.pdf")))).toBe(true);
  expect(canonicalMarkdown(doc, manager)).toBe(source);
});

test("an address without a space keeps its bare form, an encoded space included", () => {
  const source = "Read [the plan](https://example.com/team%20plan.pdf) first.";
  expect(reload(source)).toBe(source);
  expect(canonicalMarkdown(schema.nodeFromJSON(linked("https://example.com/team%20plan.pdf")), manager)).toBe(source);
});
