import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { JSONContent, TiptapEditorHTMLElement } from "@tiptap/react";

const record = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!));
const shape = (el: Locator) => el.evaluate(e => (e as TiptapEditorHTMLElement).editor!.getJSON());

async function open(page: Page) {
  await page.goto("/");
  const el = page.getByTestId("editor");
  await expect(el).toHaveAttribute("data-save-state", "saved");
  return el;
}

async function paste(el: Locator, source: string, replaceAll = true) {
  if (replaceAll) await el.press("ControlOrMeta+a");
  await el.evaluate((e, md) => {
    const data = new DataTransfer();
    data.setData("text/plain", md);
    e.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, source);
}

async function unchangedOnReload(page: Page, el: Locator) {
  await expect(el).toHaveAttribute("data-save-state", "saved");
  const before = await record(page), doc = await shape(el);
  await page.reload();
  await expect(el).toHaveAttribute("data-save-state", "saved");
  expect(await shape(el)).toEqual(doc);
  expect(await record(page)).toEqual(before);
  await expect(el).toHaveAttribute("data-revision", String(before.revision));
}

for (const [kind, separator] of [["tight", "\n"], ["loose", "\n\n"], ["nested", "\n  "]] as const) {
  test(`${kind} task items keep their markers and the surrounding Markdown`, async ({ page }) => {
    const el = await open(page);
    await paste(el, `# Trip plan\n\nOur weekend.\n\n- [x] Book the cabin${separator}- [ ] Buy a map\n\n**Ready** to [go](https://example.org).`);
    await expect(el.locator("h1")).toHaveText("Trip plan");
    await expect(el.locator("li > p")).toHaveText(["[x] Book the cabin", "[ ] Buy a map"]);
    await expect(el.locator("ul ul")).toHaveCount(kind === "nested" ? 1 : 0);
    await expect(el.locator("strong")).toHaveText("Ready");
    await expect(el.locator("a")).toHaveAttribute("href", "https://example.org");
    await unchangedOnReload(page, el);
  });
}

test("a loose task item's comment stays a paragraph inside that item", async ({ page }) => {
  const el = await open(page);
  await paste(el, "# Plan\n\n- [x] Start\n\n  <!-- note -->\n\n- [ ] End");
  await expect(el.locator("h1")).toHaveText("Plan");
  await expect(el.locator("li > p")).toHaveText(["[x] Start", "<!-- note -->", "[ ] End"]);
  await unchangedOnReload(page, el);
});

test("an 80-column paragraph flows on paste and typing changes only the typed character", async ({ page }) => {
  const el = await open(page);
  const lines = ["Our field notes record the path along the canal and the bridges we crossed while", "walking back to the cabin. We stopped at the old gate to check the map and mark", "where the trail meets the road."];
  await paste(el, lines.join("\n"));
  const joined = lines.join(" ");
  await expect(el.locator(":scope > p")).toHaveCount(1);
  await expect(el.locator("p")).toHaveJSProperty("textContent", joined);
  await expect.poll(async () => (await record(page)).markdown).toBe(joined);
  await el.evaluate(e => (e as TiptapEditorHTMLElement).editor!.commands.setTextSelection(4));
  await el.press("!");
  await expect.poll(async () => (await record(page)).markdown).toBe("Our!" + joined.slice(3));
  await expect(el.locator("br")).toHaveCount(0);
  await unchangedOnReload(page, el);
});

test("unsupported HTML in Markdown remains visible, inert text after a reload", async ({ page }) => {
  const el = await open(page);
  const paragraphs = [
    'Logo: <img src="https://example.com/logo.png" alt="logo" width="80"> shown above.',
    "Press <kbd>Ctrl</kbd>+<kbd>K</kbd>. Water is H<sub>2</sub>O and E = mc<sup>2</sup>.",
    "Keep this <!-- reviewer note --> sentence.",
  ];
  const details = "<details>\n<summary>Route</summary>\nNorth gate\n</details>";
  await paste(el, [...paragraphs, details].join("\n\n"));
  for (const [i, line] of paragraphs.entries()) await expect(el.locator("p").nth(i)).toHaveJSProperty("textContent", line);
  await expect(el.locator("p").last()).toHaveJSProperty("innerText", details);
  await expect(el.locator("img,kbd,sub,sup,details,a")).toHaveCount(0);
  await unchangedOnReload(page, el);
});

test("literal HTML inside modeled HTML keeps both the tags and the original formatting", async ({ page }) => {
  const el = await open(page);
  await paste(el, '<details>\n<summary>Note</summary>\n\n# Literal title\n</details>\n<p>Press <strong><kbd>K</kbd></strong> to <span style="font-style: italic">continue</span>.</p>');
  await expect(el.locator("h1, details")).toHaveCount(0);
  await expect(el).toContainText("# Literal title");
  await expect(el.locator("p").last()).toHaveText("Press <kbd>K</kbd> to continue.");
  await expect(el.locator("strong")).toHaveText("<kbd>K</kbd>");
  await expect(el.locator("em")).toHaveText("continue");
  await unchangedOnReload(page, el);
});

test("an indented literal table row keeps its original bytes", async ({ page }) => {
  const el = await open(page), table = "| A | B |\n|---|---|\n | one | two |";
  await paste(el, table);
  await expect(el.locator("p")).toHaveJSProperty("textContent", table);
  await expect.poll(async () => (await record(page)).markdown).toBe(table);
  await unchangedOnReload(page, el);
});

test("pasting an escaped heading at a table's start keeps the resulting literal paragraph", async ({ page }) => {
  const el = await open(page), table = "| A | B |\n|---|---|\n | one | two |";
  await paste(el, table);
  await el.evaluate(e => (e as TiptapEditorHTMLElement).editor!.commands.setTextSelection(1));
  await paste(el, "\\# Note", false);
  await expect(el.locator("p")).toHaveJSProperty("textContent", "# Note" + table);
  await unchangedOnReload(page, el);
});

test("a hard break inside a heading remains inside that heading", async ({ page }) => {
  const el = await open(page);
  await paste(el, "North  \nGate\n===\n\nSouth\\\nGate\n---");
  await expect(el.locator("h1 br, h2 br")).toHaveCount(2);
  await expect(el.locator("h1")).toHaveText("NorthGate");
  await expect(el.locator("h2")).toHaveText("SouthGate");
  await unchangedOnReload(page, el);
});

test("the URL in an indented disclosure stays unlinked", async ({ page }) => {
  const el = await open(page);
  await paste(el, "  <details>\n<summary>Note</summary>\nVisit https://example.org/ now.\n</details>");
  await expect(el.locator("p")).toContainText("Visit https://example.org/ now.");
  await expect(el.locator("a")).toHaveCount(0);
  await unchangedOnReload(page, el);
});

test("marking text inside a literal tag does not turn a different attribute into a link", async ({ page }) => {
  const el = await open(page);
  await paste(el, 'Logo: <img src="https://example.org/logo.png" alt="map">');
  await el.evaluate(e => {
    const editor = (e as TiptapEditorHTMLElement).editor!, from = editor.state.doc.textContent.indexOf("map") + 1;
    editor.chain().setTextSelection({ from, to: from + 3 }).toggleBold().run();
  });
  await expect(el.locator("strong")).toHaveText("map");
  await expect(el.locator("a")).toHaveCount(0);
  await unchangedOnReload(page, el);
});

test("literal paragraph prefixes do not become Markdown blocks on reload", async ({ page }) => {
  const el = await open(page);
  const examples = ["- First item", "+ item", "* item", "> quote", "1. item", "1) item", "AA. alpha", "iii) roman", "1234567890. long", "1.\u00a0item", "# heading", "#\u00a0Title", "```ts", "~~~", "---", "***", "- - -", "Title\n===", "Title\n---", "    indented", "\tindented", "[a]: b"];
  const paragraphs = examples.map(example => ({ type: "paragraph", content: example.split("\n").flatMap((text, i): JSONContent[] => [...(i ? [{ type: "hardBreak" }] : []), { type: "text", text }]) }));
  await el.evaluate((e, content) => (e as TiptapEditorHTMLElement).editor!.commands.setContent({ type: "doc", content }), paragraphs);
  expect((await shape(el)).content).toEqual(paragraphs);
  await unchangedOnReload(page, el);
});

for (const [shape, source, code] of [
  ["a numbered step", "# Setup\n\n1. Install:\n\n   ```sh\n   npm ci\n   ```\n\n2. Run it.", "npm ci"],
  ["a step with a ) marker", "# Setup\n\n1) Install:\n\n   ```sh\n   npm ci\n   ```\n\n2) Run it.", "npm ci"],
  ["a nested numbered step", "# Setup\n\n1. Prepare:\n   1. Install:\n\n      ```sh\n      npm ci\n      ```\n\n   2. Build.", "npm ci"],
  ["a step whose code is indented", "# Setup\n\n1. Define:\n\n   ```py\n   def f():\n       return 1\n   ```\n\n2. Call it.", "def f():\n    return 1"],
] as const) {
  test(`code in ${shape} keeps its bytes after the paste and three reloads`, async ({ page }) => {
    const el = await open(page);
    await paste(el, source);
    await expect(el.locator("h1")).toHaveText("Setup");
    await expect(el.locator("ol pre code")).toHaveJSProperty("textContent", code);
    for (let i = 0; i < 3; i++) await unchangedOnReload(page, el);
    await expect(el.locator("ol pre code")).toHaveJSProperty("textContent", code);
  });
}

for (const [shape, source] of [
  ["an image line", "# Docs\n\n![diagram](https://example.com/d.png)"],
  ["an image in a list item", "# Docs\n\n- ![diagram](https://example.com/d.png)\n- Next step"],
  ["an image in a quote", "# Docs\n\n> ![diagram](https://example.com/d.png)"],
  ["two badges on a line", "# Docs\n\n![build](https://img.shields.io/b.svg) ![npm](https://img.shields.io/n.svg)"],
] as const) {
  test(`${shape} stays text without a link after the paste and three reloads`, async ({ page }) => {
    const el = await open(page);
    await paste(el, source);
    await expect(el).toContainText("![");
    await expect(el.locator("a")).toHaveCount(0);
    for (let i = 0; i < 3; i++) await unchangedOnReload(page, el);
    await expect(el.locator("a")).toHaveCount(0);
  });
}

test("this repository's live-check runbook pasted as plain text builds its blocks and reloads unchanged", async ({ page }) => {
  const el = await open(page), source = readFileSync("docs/live-checks.md", "utf8");
  await paste(el, source);
  // Read from the file, so an edit to the runbook's wording does not break this test.
  await expect(el.locator(":scope > h1")).toHaveText(source.split("\n")[0]!.replace(/^# /, ""));
  if (/\*\*[^*\n]*`[^`\n]+`[^*\n]*\*\*/.test(source)) await expect(el.locator("strong code").first()).toBeVisible();
  await expect(el.locator(":scope > p").filter({ hasText: /^(?:#{1,6} |> |```|\d+\. |- )/ })).toHaveCount(0);
  await unchangedOnReload(page, el);
});

async function seedNonCanonical(page: Page, markdown = "Setup\n=====\n\n* one\n* two") {
  const stored = { id: randomUUID(), revision: 3, markdown };
  await page.context().addInitScript(record => {
    if (!localStorage.getItem("chiri:current-document")) {
      localStorage.setItem("chiri:current-document", record.id);
      localStorage.setItem(`chiri:document:${record.id}`, JSON.stringify(record));
    }
    const write = Storage.prototype.setItem, writes = window as unknown as { documentWrites: number };
    writes.documentWrites = 0;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("chiri:document:")) writes.documentWrites++;
      write.call(this, key, value);
    };
  }, stored);
  return stored;
}
const documentWrites = (page: Page) => page.evaluate(() => (window as unknown as { documentWrites: number }).documentWrites);

test("two tabs opening a legacy record add one sync record without rewriting the text or its save time", async ({ page, context }) => {
  const seeded = await seedNonCanonical(page);
  const first = await open(page), other = await context.newPage(), second = await open(other);
  for (const el of [first, second]) await expect(el).toHaveAttribute("data-revision", "3");
  await expect(second.locator("h1")).toHaveText("Setup");
  expect([await documentWrites(page), await documentWrites(other)]).toEqual([1, 0]);
  expect(await record(other)).toEqual({ ...seeded, sync: expect.any(String) });
  await first.locator("li").first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("!");
  await expect(first).toHaveAttribute("data-revision", "4");
  await expect(first).toHaveAttribute("data-save-state", "saved");
  expect(await record(page)).toEqual({ ...seeded, revision: 4, markdown: "# Setup\n\n- one!\n- two", savedAt: expect.any(Number), sync: expect.any(String) });
  expect(await documentWrites(other)).toBe(0);
});

test("leaving a document nobody edited does not save it", async ({ page, context }) => {
  const seeded = await seedNonCanonical(page);
  await open(page);
  const prompts: string[] = [];
  page.on("dialog", dialog => { prompts.push(dialog.type()); void dialog.accept(); });
  const closed = page.waitForEvent("close");
  await page.close({ runBeforeUnload: true });
  await closed;
  expect(prompts).toEqual([]);
  const next = await context.newPage();
  await open(next);
  expect(await record(next)).toEqual({ ...seeded, sync: expect.any(String) });
  expect(await documentWrites(next)).toBe(0);
});

test("a linked badge whose address holds & keeps its text and its link over three reloads", async ({ page }) => {
  const el = await open(page);
  await paste(el, "# Docs\n\n[![build](https://img.shields.io/b.svg?branch=main&event=push)](https://ci.example.com)");
  const badge = el.locator("a");
  await expect(badge).toHaveAttribute("href", "https://ci.example.com");
  await expect(badge).toHaveJSProperty("textContent", "![build](https://img.shields.io/b.svg?branch=main&event=push)");
  for (let i = 0; i < 3; i++) await unchangedOnReload(page, el);
  await expect(badge).toHaveJSProperty("textContent", "![build](https://img.shields.io/b.svg?branch=main&event=push)");
});

test("asking and accepting first on a record that is not in canonical form saves the next revision without a conflict", async ({ page }) => {
  const stored = await seedNonCanonical(page, "Notes\n=====\n\nWe utilize very clear words.");
  const el = await open(page);
  const sent = page.waitForRequest(request => request.url().endsWith("/api/suggestions"));
  await el.getByText("We utilize very clear words.").click();
  await el.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  expect((await sent).postDataJSON()).toMatchObject({ baseRevision: 3, markdown: "# Notes\n\nWe utilize very clear words." });
  await expect(el).toHaveAttribute("data-session-state", "pending");
  expect(await documentWrites(page)).toBe(1);
  await page.getByTestId("accept").click();
  await expect(el).toHaveAttribute("data-revision", "4");
  await expect(el).toHaveAttribute("data-save-state", "saved");
  expect(await record(page)).toEqual({ ...stored, revision: 4, markdown: "# Notes\n\nWe use clear words.", savedAt: expect.any(Number), sync: expect.any(String) });
});
