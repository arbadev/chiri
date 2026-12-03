import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";

async function seed(page: Page, markdown: string) {
  await page.goto("/");
  const el = page.getByTestId("editor");
  await expect(el).toHaveAttribute("data-save-state", "saved");
  await el.evaluate((element, md) => {
    const editor = (element as TiptapEditorHTMLElement).editor!;
    editor.commands.setContent(md, { contentType: "markdown" });
    editor.commands.setTextSelection(3);
  }, markdown);
  return el;
}

test("Accept does not autolink the preview behind the writer's back", async ({ page }) => {
  const el = await seed(page, "We utilize maps.\n\nThanks.");
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement: "We use **amy**@example.com\n\nThanks." } } });
  }, { times: 1 });
  await el.evaluate(element => (element as TiptapEditorHTMLElement).editor!.commands.selectAll());
  await el.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await page.getByTestId("accept").click();
  await expect(el).toHaveAttribute("data-save-state", "saved");
  await expect(el.locator("a")).toHaveCount(0);
  const accepted = "We use **amy**@example.com\n\nThanks.";
  const visible = () => el.evaluate(element => (element as TiptapEditorHTMLElement).editor!.getMarkdown());
  expect(await visible()).toBe(accepted);
  await el.press("ControlOrMeta+z");
  await expect(el).toContainText("We utilize maps.");
  await el.press("ControlOrMeta+Shift+z");
  expect(await visible()).toBe(accepted);
  await expect(el).toHaveAttribute("data-save-state", "saved");
  const revision = await el.getAttribute("data-revision");
  await page.reload();
  await expect(el).toHaveAttribute("data-save-state", "saved");
  expect(await visible()).toBe(accepted);
  await expect(el).toHaveAttribute("data-revision", revision!);
  const next = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
  await el.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  expect((await next).postDataJSON().markdown).toBe(accepted);
  await expect(el).toHaveAttribute("data-session-state", "failed");
});

test("a request that settles after delete and undo draws the restored word diff", async ({ page }) => {
  const el = await seed(page, "We utilize maps.");
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); });
  await el.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(el).toHaveAttribute("data-session-state", "generating");
  await el.evaluate(element => {
    const editor = (element as TiptapEditorHTMLElement).editor!, tr = editor.state.tr.delete(4, 11);
    const undo = tr.steps[0]!.invert(editor.state.doc);
    editor.view.dispatch(tr);
    editor.view.dispatch(editor.state.tr.step(undo));
  });
  release();
  await expect(el).toHaveAttribute("data-session-state", "pending");
  await expect(el.locator("del")).toHaveText("utilize");
  await expect(el.locator("ins")).toHaveText("use");
});

test("regenerating after an edit inside a refined target starts from the writer's new words", async ({ page }) => {
  const el = await seed(page, "We utilize maps. Bring a compass.");
  await el.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await page.getByTestId("refine").fill("Shorter");
  await page.getByTestId("refine").press("Enter");
  await expect(el).toHaveAttribute("data-session-state", "pending");
  await el.evaluate(element => {
    const editor = (element as TiptapEditorHTMLElement).editor!;
    editor.view.dispatch(editor.state.tr.insertText("printed ", 12));
  });
  const sent = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
  await page.getByTestId("regenerate").click();
  expect((await sent).postDataJSON().history).toEqual([]);
  await page.getByTestId("accept").click();
  await expect(el).toContainText("printed maps");
});

test("dismissing a failed retry never restores discarded refinement text on regenerate", async ({ page }) => {
  const el = await seed(page, "We utilize maps. Bring a compass.");
  await el.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  for (const instruction of ["Shorter", "fail:GeneratorUnavailable"]) {
    await page.getByTestId("refine").fill(instruction);
    await page.getByTestId("refine").press("Enter");
  }
  await expect(el).toHaveAttribute("data-session-state", "failed");
  await el.evaluate(element => {
    const editor = (element as TiptapEditorHTMLElement).editor!;
    editor.view.dispatch(editor.state.tr.insertText("printed ", 12));
  });
  await page.getByTestId("retry").click();
  await page.getByTestId("dismiss").click();
  const sent = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
  await page.getByTestId("regenerate").click();
  expect((await sent).postDataJSON().history).toEqual([]);
  await page.getByTestId("accept").click();
  await expect(el).toContainText("printed maps");
});

test("leaving warns only for unsaved work; a hidden draft follows this tab's acknowledged write", async ({ page }) => {
  const el = await seed(page, "A");
  await expect(el).toHaveAttribute("data-save-state", "saved");
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await warns()).toBe(false);
  const key = await page.evaluate(() => `chiri:document:${localStorage.getItem("chiri:current-document")}`);
  const hold = (event: string) => page.evaluate(({ key, event }) => {
    // The test may release a queued lock before Chromium delivers its grant.
    const released = new Promise<void>(resolve => window.addEventListener(event, () => resolve(), { once: true }));
    void navigator.locks.request(key, () => released);
  }, { key, event });
  const append = (s: string) => el.evaluate((element, s) => {
    const editor = (element as TiptapEditorHTMLElement).editor!;
    editor.view.dispatch(editor.state.tr.insertText(s, editor.state.doc.content.size - 1));
  }, s);
  await hold("release-first");
  await append("B");
  await expect.poll(() => page.evaluate(async key => (await navigator.locks.query()).pending?.some(l => l.name === key), key)).toBe(true);
  await hold("release-second");
  await append("C");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  expect(await warns()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("release-first")));
  const draft = () => page.evaluate(() => {
    const id = localStorage.getItem("chiri:current-document");
    return { committed: JSON.parse(localStorage.getItem(`chiri:document:${id}`)!), pending: JSON.parse(sessionStorage.getItem(`chiri:pending:${id}`)!) };
  });
  await expect.poll(async () => { const { committed, pending } = await draft(); return [committed.markdown, pending?.markdown, committed.revision === pending?.revision]; }).toEqual(["AB", "ABC", true]);
  await page.evaluate(() => window.dispatchEvent(new Event("release-second")));
  await expect(el).toHaveAttribute("data-save-state", "saved");
  expect(await warns()).toBe(false);
  expect((await draft()).committed.markdown).toBe("ABC");
});

test("typing with an open target does not serialize unrelated blocks; clearing its last word closes Ask", async ({ page }) => {
  await page.goto("/");
  const el = page.getByTestId("editor");
  await expect(el).toHaveAttribute("data-save-state", "saved");
  await el.evaluate(element => {
    const editor = (element as TiptapEditorHTMLElement).editor!;
    editor.commands.setContent(Array(1996).fill("A".repeat(48)).join("\n\n"), { contentType: "markdown" });
    editor.commands.setTextSelection(4);
  });
  await el.press("ControlOrMeta+k");
  await expect(el).toHaveAttribute("data-session-state", "prompting");
  const calls = await el.evaluate(element => {
    const editor = (element as TiptapEditorHTMLElement).editor!, manager = editor.markdown!;
    const serialize = manager.serialize;
    let calls = 0;
    manager.serialize = function (...args) { calls++; return serialize.apply(this, args); };
    try { editor.view.dispatch(editor.state.tr.insertText("x", 4)); } finally { manager.serialize = serialize; }
    return calls;
  });
  expect(calls).toBeLessThanOrEqual(1);
  await el.evaluate(element => {
    const editor = (element as TiptapEditorHTMLElement).editor!;
    editor.view.dispatch(editor.state.tr.delete(1, editor.state.doc.firstChild!.nodeSize - 1));
  });
  await expect(el).toHaveAttribute("data-session-state", "idle");
  await expect(page.getByTestId("stale-notice")).toBeVisible();
});
