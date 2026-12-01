import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";

const sample = "# Field notes\n\nBring **two** bottles and [a map](https://example.org/map).\n\n- Paper\n  - Pencil\n\n1. Walk\n2. Rest\n\n> Watch the sky.\n\n```ts\nconst n = 2\n```\n\n---";

async function start(page: Page, markdown: string) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }), markdown);
  return editor;
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!));
const shape = (editor: Locator) => editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.getJSON());
const paste = (editor: Locator, plain: string, html?: string) => editor.evaluate((el, { plain, html }) => {
  const data = new DataTransfer();
  data.setData("text/plain", plain);
  if (html) data.setData("text/html", html);
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, { plain, html });

async function unchangedOnReload(page: Page, editor: Locator, markdown: string) {
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const record = await stored(page), doc = await shape(editor);
  expect(record.markdown).toBe(markdown);
  await page.reload();
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  expect(await shape(editor)).toEqual(doc);
  expect(await stored(page)).toEqual(record);
  await expect(editor).toHaveAttribute("data-revision", String(record.revision));
}

test("plain-text paste builds Markdown blocks and reloads without rewriting them", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, sample);
  for (const [selector, text] of [["h1", "Field notes"], ["strong", "two"], ["a", "a map"], ["ul ul li", "Pencil"], ["ol li:last-child", "Rest"], ["blockquote", "Watch the sky."], ["pre code.language-ts", "const n = 2"]] as const) {
    await expect(editor.locator(selector)).toHaveText(text);
  }
  await expect(editor.locator("hr")).toHaveCount(1);
  await unchangedOnReload(page, editor, sample);
});

test("different nested list markers keep separate lists after pasting and reloading", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "- Parent\n  - A\n  * B\n  - C");
  await expect(editor.locator("li > ul")).toHaveCount(3);
  await unchangedOnReload(page, editor, "- Parent\n  - A\n  + B\n  * C");
});

test("pasting soft-wrapped Markdown alone keeps a single paragraph", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  const paragraph = "line one\nline two\nline three";
  await paste(editor, paragraph);
  await expect(editor.locator(":scope > p")).toHaveCount(1);
  await unchangedOnReload(page, editor, paragraph);
});

test("inline Markdown stays in its line, unsafe destinations stay out, and rich paste uses HTML", async ({ page }) => {
  const editor = await start(page, "Before after");
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.setTextSelection(7));
  await paste(editor, " and **inline** [paste](unlisted:note)");
  await expect(editor.locator(":scope > p")).toHaveText("Before and inline paste after");
  await expect(editor.locator("strong")).toHaveText("inline");
  await expect(editor.locator("a")).toHaveCount(0);
  await paste(editor, "# Plain flavour", "<em> rich</em>");
  await expect(editor.locator("em")).toHaveText("rich");
  await expect(editor.locator("h1")).toHaveCount(0);
});

test("standalone blocks keep their structure and pasted Markdown is interpreted only once", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "# Title");
  await expect(editor.locator(":scope > h1")).toHaveText("Title");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "3. **One**\n4. \\*\\*literal\\*\\*");
  await expect(editor.locator(":scope > ol")).toHaveAttribute("start", "3");
  await expect(editor.locator("li strong")).toHaveText("One");
  await expect(editor.locator("li").last()).toHaveText("**literal**");
  await unchangedOnReload(page, editor, "3. **One**\n4. \\*\\*literal\\*\\*");
});

test("copy supplies canonical Markdown and rich HTML for whole and partial selections", async ({ page }) => {
  const editor = await start(page, sample);
  const copy = () => editor.evaluate(el => {
    const data = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return { plain: data.getData("text/plain"), html: data.getData("text/html") };
  });
  await editor.press("ControlOrMeta+a");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const all = await copy();
  expect(all.plain).toBe((await stored(page)).markdown);
  expect(all.html).toContain("<strong>two</strong>");
  await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!, from = e.state.doc.firstChild!.nodeSize + 1;
    e.commands.setTextSelection({ from, to: from + "Bring two bottles a".length });
  });
  const part = await copy();
  expect(part.plain).toBe("Bring **two** bottles a");
  expect(part.html).toContain("<strong>two</strong>");
});

async function propose(page: Page, editor: Locator, replacement: string) {
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement } } });
  }, { times: 1 });
  await editor.getByText("We utilize maps.").click();
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
}

for (const [caseName, source, replacement, accepted] of [
  ["empty replacement", "Before\n\nWe utilize maps.\n\nAfter", "", "Before\n\nAfter"],
  ["joining both list edges", "3. Start\n\nWe utilize maps.\n\n1. End", "1. Middle", "3. Start\n4. Middle\n5. End"],
  ["intentionally separate lists", "We utilize maps.", "- Paper\n\n* Pencil", "- Paper\n\n* Pencil"],
  ["editing one already separate list", "- We utilize maps.\n\n* Pencil", "- Paper", "- Paper\n\n* Pencil"],
] as const) test(`${caseName}: accept has the stored shape before and after reload`, async ({ page }) => {
  const editor = await start(page, source);
  await propose(page, editor, replacement);
  const revision = Number(await editor.getAttribute("data-revision"));
  await page.getByTestId("accept").click();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(editor).toHaveAttribute("data-revision", String(revision + 1));
  if (!replacement) await expect(editor.locator(":scope > p")).toHaveText(["Before", "After"]);
  if (replacement.startsWith("1.")) await expect(editor.locator(":scope > ol")).toHaveCount(1);
  if (replacement.startsWith("-")) await expect(editor.locator(":scope > ul")).toHaveText(["Paper", "Pencil"]);
  await unchangedOnReload(page, editor, accepted);
});

test("removing the paragraph between two lists joins them in the same undo step", async ({ page }) => {
  const editor = await start(page, "- Left\n\nWe utilize maps.\n\n- Right");
  const original = await shape(editor);
  await propose(page, editor, "");
  await page.getByTestId("accept").click();
  await expect(editor.locator(":scope > ul")).toHaveCount(1);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  expect((await stored(page)).markdown).toBe("- Left\n- Right");
  await editor.press("ControlOrMeta+z");
  expect(await shape(editor)).toEqual(original);
});

test("pending inserted links are inert but keep their destination on accept", async ({ page, context }) => {
  const editor = await start(page, "We utilize maps.");
  await propose(page, editor, "Read [the map](https://example.org/map).");
  const link = editor.locator("ins a");
  await expect(link).toHaveText("the map");
  await expect(link).not.toHaveAttribute("href", /.+/);
  await link.click();
  expect(context.pages()).toHaveLength(1);
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.getByTestId("accept").click();
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.org/map");
});
