import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";

async function open(page: Page) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

async function noAsk(page: Page) {
  const editor = page.getByTestId("editor");
  await editor.locator("p").first().dblclick();
  await expect(page.getByTestId("ask")).not.toBeVisible();
  await editor.press("ControlOrMeta+k");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
}

async function expectPhoneWarning(page: Page) {
  await page.setViewportSize({ width: 360, height: 740 });
  const header = page.getByRole("banner");
  await expect(header.getByText("Demo mode", { exact: true })).toBeVisible();
  const { width, height, headerHeight, lines } = await header.getByRole("alert").evaluate(warning => {
    const banner = warning.closest("header")!, range = document.createRange();
    const badge = [...banner.children].find(el => el.textContent === "Demo mode")!;
    range.selectNodeContents(warning);
    const { width, height } = badge.getBoundingClientRect();
    return { width, height, headerHeight: banner.getBoundingClientRect().height, lines: [...range.getClientRects()].map(({ left, right }) => ({ left, right })) };
  });
  expect(width).toBeGreaterThan(height);
  expect(headerHeight).toBeLessThanOrEqual(120);
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) {
    expect(line.left).toBeGreaterThanOrEqual(0);
    expect(line.right).toBeLessThanOrEqual(360);
  }
}

test("closing immediately after typing keeps the last characters in a newly opened tab", async ({ page, context }) => {
  const editor = await open(page);
  await editor.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" kept on close");
  page.once("dialog", dialog => dialog.accept());
  const closed = page.waitForEvent("close");
  await page.close({ runBeforeUnload: true });
  await closed;
  const reopened = await open(await context.newPage());
  await expect(reopened).toContainText(" kept on close");
});

test("a successful exit save never reopens as a conflict after the next writer saves", async ({ page: a, context }) => {
  const first = await open(a);
  await first.locator("p").first().click();
  await a.keyboard.insertText("saved before leaving");
  await a.goto("about:blank");
  const b = await context.newPage(), next = await open(b);
  await expect(next).toContainText("saved before leaving");
  await next.locator("p").first().click();
  await b.keyboard.insertText("next writer");
  await expect(next).toHaveAttribute("data-save-state", "saved");
  const reopened = await open(a);
  await expect(reopened).toContainText("next writer");
});

test("a queued save committed on navigation never conflicts with a later writer", async ({ page: a, context }) => {
  const first = await open(a), b = await context.newPage(), second = await open(b);
  await b.evaluate(() => {
    const key = `chiri:document:${localStorage.getItem("chiri:current-document")}`;
    void navigator.locks.request(key, () => new Promise<void>(resolve => window.addEventListener("release-test-lock", () => resolve(), { once: true })));
  });
  await first.locator("p").first().click();
  await a.keyboard.insertText("queued until exit");
  await expect.poll(() => b.evaluate(async () => (await navigator.locks.query()).pending?.length)).toBe(1);
  a.once("dialog", dialog => dialog.accept());
  await a.goto("about:blank");
  await b.evaluate(() => window.dispatchEvent(new Event("release-test-lock")));
  await b.reload();
  await expect(second).toContainText("queued until exit");
  await second.locator("p").first().click();
  await b.keyboard.insertText("subsequent edit");
  await expect(second).toHaveAttribute("data-save-state", "saved");
  await a.goto("/");
  await expect(first).toHaveAttribute("data-save-state", "saved");
  await expect(first).toContainText("subsequent edit");
});

for (const denied of ["locks", "localStorage"]) {
  test(`a tab-only draft warns on leaving even without another edit when ${denied} is denied`, async ({ page }) => {
    const editor = await open(page);
    await page.evaluate(() => {
      const id = localStorage.getItem("chiri:current-document"), doc = JSON.parse(localStorage.getItem(`chiri:document:${id}`)!);
      sessionStorage.setItem(`chiri:pending:${id}`, JSON.stringify({ ...doc, markdown: "only in this tab" }));
    });
    await page.addInitScript(denied => {
      if (denied === "locks") Object.defineProperty(navigator, "locks", { value: undefined });
      else Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
    }, denied);
    await page.reload();
    await expect(editor).toContainText("only in this tab");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    await editor.click();
    expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  });
}

test("a losing tab preserves its text, cannot Ask, and never replaces the winning revision", async ({ page: a, context }) => {
  const first = await open(a), b = await context.newPage(), second = await open(b);
  await first.locator("p").first().click();
  await a.keyboard.insertText("winning words");
  await expect(first).toHaveAttribute("data-save-state", "saved");
  await second.locator("p").first().click();
  await b.keyboard.insertText("losing words");
  await expect(second).toHaveAttribute("data-save-state", "conflict");
  await expect(b.getByText("Another tab saved a newer version. Copy your edits before closing this tab.")).toBeVisible();
  await expectPhoneWarning(b);
  await noAsk(b);
  b.once("dialog", dialog => dialog.accept());
  await b.reload();
  await expect(second).toHaveAttribute("data-save-state", "conflict");
  await expect(second).toContainText("losing words");
  await expect(second).not.toContainText("winning words");
  await noAsk(b);
  await a.reload();
  await expect(first).toContainText("winning words");
  await expect(first).not.toContainText("losing words");
});

test("a failed save closes the prompt without a request and leaves the writer's words copyable", async ({ page }) => {
  const editor = await open(page);
  await editor.locator("p").first().click();
  await editor.press("ControlOrMeta+k");
  await expect(page.getByTestId("quick-improve")).toBeVisible();
  const sent: string[] = [];
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) sent.push(req.url()); });
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
    tiptap.view.dispatch(tiptap.state.tr.insertText("copy me", 2));
  });
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-save-state", "unavailable");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(editor).toContainText("copy me");
  await expect(page.getByText("Can't save in this browser. Copy your text before leaving.")).toBeVisible();
  await expectPhoneWarning(page);
  await noAsk(page);
  expect(sent).toEqual([]);
});

for (const mode of ["blocked storage", "plain HTTP"]) {
  test(`${mode} at launch keeps an editable, unsaved session with working suggestions`, async ({ page }) => {
    await page.addInitScript(mode => {
      if (mode === "blocked storage") Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
      else {
        Object.defineProperty(navigator, "locks", { value: undefined });
        Object.defineProperty(crypto, "randomUUID", { value: undefined });
      }
    }, mode);
    await page.goto("/");
    const editor = page.getByTestId("editor");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    const warning = page.getByRole("banner").getByText("Can't save in this browser. Copy your text before leaving.");
    await expect(warning).toBeVisible();
    await editor.fill("We utilize very clear words.");
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await page.getByTestId("accept").click();
    await expect(editor).toHaveText("We use clear words.");
    await expect(editor).toHaveAttribute("data-revision", "2");
    await expect(warning).toBeVisible();
    expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
    if (mode === "plain HTTP") expect(await page.evaluate(() => localStorage.length)).toBe(0);
  });
}

test("the failed request explains an overlong document even when the selected paragraph is short", async ({ page }) => {
  const editor = await open(page);
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    tiptap.commands.setContent(`Small paragraph.\n\n${"a".repeat(100000)}`, { contentType: "markdown" });
    tiptap.commands.setTextSelection(3);
  });
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(page.getByTestId("failure-message")).toHaveText("This document is too long for suggestions. The limit is 100,000 characters.");
  await expect(page.getByTestId("retry")).toHaveCount(0);
});
