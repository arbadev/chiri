import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { selectText } from "./select-text";
import starter from "../tests/fixtures/ai/focus-sentence.json" with { type: "json" };

async function openDraft(page: Page, markdown: string) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }), markdown);
  return editor;
}

const { original, focus } = starter.request;
for (const colorScheme of ["light", "dark"] as const) {
  test(`${colorScheme}: shortening the selected second sentence keeps the rest of the starter paragraph`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    const editor = page.getByTestId("editor"), paragraph = editor.getByText(original, { exact: true });
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await selectText(paragraph, focus);
    await page.getByTestId("ask").click();
    const marked = editor.locator("[data-selection-focus]");
    await expect(marked).toHaveText(focus);
    await expect(marked).toHaveCSS("border-bottom-style", "solid");
    await expect(marked).toHaveCSS("border-bottom-width", "2px");
    const post = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
    await page.getByTestId("quick-shorten").click();
    const request = await post, { markdown, target, focus: sentFocus } = request.postDataJSON();
    expect(sentFocus).toBe(focus);
    expect(markdown.slice(target.from, target.to)).toBe(original);
    const replacement = original.replace(focus, "Several neighbors have left beans and peas.");
    expect((await (await request.response())!.json()).suggestion.replacement).toBe(replacement);
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    expect((await marked.allTextContents()).join("")).toBe(focus);
    await expect(marked.first()).toHaveCSS("border-bottom-style", "solid");
    await page.getByTestId("accept").click();
    await expect(editor.getByText(replacement, { exact: true })).toBeVisible();
    await expect(marked).toHaveCount(0);
  });
}

test("the demo explains why it cannot edit the selected second occurrence", async ({ page }) => {
  const text = "I utilize ink. They utilize chalk.";
  const editor = await openDraft(page, text);
  await editor.evaluate((el, from) => {
    const e = (el as TiptapEditorHTMLElement).editor!;
    e.commands.setTextSelection({ from, to: from + "utilize".length });
    e.view.focus();
  }, text.lastIndexOf("utilize") + 1);
  await page.getByTestId("ask").click();
  await page.getByTestId("quick-improve").click();
  const bar = page.getByRole("status", { name: "No change suggested.", exact: true });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAccessibleDescription("That text appears more than once here. Select a few more words.");
  await expect(editor.locator(":scope > p")).toHaveText(text);
});

test("overwriting a selected occurrence while asking does not send a different one for editing", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!, text = "I utilize ink. They utilize chalk.";
    tiptap.commands.setContent(text, { contentType: "markdown" });
    const from = text.lastIndexOf("utilize") + 1;
    tiptap.commands.setTextSelection({ from, to: from + "utilize".length });
    tiptap.view.focus();
  });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(editor.locator("[data-selection-focus]")).toHaveText("utilize");
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!, at = tiptap.state.selection.from + 5;
    tiptap.view.dispatch(tiptap.state.tr.insertText("s", at, at + 1));
  });
  let posts = 0;
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) posts++; });
  await page.getByTestId("quick-shorten").click();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
  await expect(editor.getByText("I utilize ink. They utilise chalk.", { exact: true })).toBeVisible();
  expect(posts).toBe(0);
});

test("a partial selection containing only a horizontal rule never falls back to a whole-block request", async ({ page }) => {
  const editor = await openDraft(page, "> We utilize ink.\n>\n> ---\n\nEnd.");
  let posts = 0;
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) posts++; });
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    tiptap.state.doc.descendants((node, pos) => { if (node.type.name === "horizontalRule") tiptap.commands.setNodeSelection(pos); });
    tiptap.view.focus();
  });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByText("Nothing to edit here. Put the cursor in some text, or select a few words.")).toBeVisible();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  expect(posts).toBe(0);
});

test("selecting only the break between two paragraphs gives nothing-to-edit guidance", async ({ page }) => {
  const editor = await openDraft(page, "Left.\n\nRight.");
  let posts = 0;
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) posts++; });
  await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!, boundary = e.state.doc.firstChild!.nodeSize;
    e.commands.setTextSelection({ from: boundary - 1, to: boundary + 1 });
    e.view.focus();
  });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByText("Nothing to edit here. Put the cursor in some text, or select a few words.")).toBeVisible();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  expect(posts).toBe(0);
});

test("a selection ending at the next paragraph stays marked and refines after an unrelated edit", async ({ page }) => {
  const editor = await openDraft(page, "We utilize paper.\n\nUnrelated.\n\nThird paragraph.");
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    tiptap.commands.setTextSelection({ from: 4, to: tiptap.state.doc.firstChild!.nodeSize + 1 });
    tiptap.view.focus();
  });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-shorten").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    tiptap.view.dispatch(tiptap.state.tr.insertText("!", tiptap.state.doc.content.size - 1));
  });
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  expect((await editor.locator("[data-selection-focus]").allTextContents()).join("")).toBe("utilize paper.");
  const post = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
  await page.getByTestId("refine").fill("Shorter");
  await page.getByTestId("refine").press("Enter");
  expect((await post).postDataJSON().focus).toBe("utilize paper.");
  await expect(page.getByTestId("failure-message")).toHaveText("No further change. Your earlier suggestion is still here.");
  await expect(page.getByTestId("dismiss")).toHaveText(/^Back to suggestion/);
  await page.getByTestId("dismiss").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
});

test("the phone dock keeps a focus near the end of a tall paragraph visible", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const editor = await openDraft(page, "A long line in this passage. ".repeat(70) + "We utilize the final maps.");
  await selectText(editor.locator("p").first(), "utilize");
  await page.keyboard.press("ControlOrMeta+k");
  const mark = editor.locator("[data-selection-focus]");
  await expect(mark).toHaveText("utilize");
  await expect.poll(() => mark.evaluate(el => {
    const line = el.getClientRects()[0]!;
    return line.top >= document.querySelector("header")!.getBoundingClientRect().bottom && line.bottom <= document.querySelector(".action-bar")!.getBoundingClientRect().top;
  })).toBe(true);
});

test("a whole paragraph or just a cursor sends no focus", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByTestId("editor"), paragraph = editor.getByText(original, { exact: true });
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  for (const whole of [true, false]) {
    if (whole) { await selectText(paragraph, original); await page.getByTestId("ask").click(); }
    else { await paragraph.click(); await editor.press("ArrowRight"); await page.keyboard.press("ControlOrMeta+k"); }
    await expect(editor.locator("[data-selection-focus]")).toHaveCount(0);
    const post = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
    await page.getByTestId("quick-improve").click();
    expect((await post).postDataJSON()).not.toHaveProperty("focus");
    await page.getByTestId("reject").click();
  }
});
