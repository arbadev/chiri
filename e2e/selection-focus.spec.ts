import { expect, test } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { selectText } from "./select-text";
import starter from "../tests/fixtures/ai/focus-sentence.json" with { type: "json" };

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
    const replacement = original.replace("A number of", "Several");
    expect((await (await request.response())!.json()).suggestion.replacement).toBe(replacement);
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    expect((await marked.allTextContents()).join("")).toBe(focus);
    await expect(marked.first()).toHaveCSS("border-bottom-style", "solid");
    await page.getByTestId("accept").click();
    await expect(editor.getByText(replacement, { exact: true })).toBeVisible();
    await expect(marked).toHaveCount(0);
  });
}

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
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await expect(editor.getByText("I utilize ink. They utilise chalk.", { exact: true })).toBeVisible();
  expect(posts).toBe(0);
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
