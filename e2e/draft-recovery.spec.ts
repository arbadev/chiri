import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) => page.getByTestId("editor");
const saved = (page: Page) => expect(editor(page)).toHaveAttribute("data-save-state", "saved");

async function tabTo(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await expect(button).toBeVisible();
  for (let i = 0; i < 12 && !await button.evaluate(el => document.activeElement === el); i++) await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
}

test("a refused browser save reaches storage without another edit, or immediately from Retry save", async ({ page }) => {
  await page.clock.install();
  await page.goto("/"); await saved(page);
  const key = `chiri:document:${new URL(page.url()).pathname.split("/").pop()}`;
  const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!) as { revision: number; markdown: string }, key);
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      if (name === key && sessionStorage.getItem("full")) throw new DOMException("Full", "QuotaExceededError");
      set.call(this, name, value);
    };
  }, key);
  for (const manual of [false, true]) {
    const before = await stored(), words = manual ? "Manual recovery." : "Automatic recovery.";
    await page.evaluate(() => sessionStorage.setItem("full", "1"));
    await editor(page).locator("p").last().click(); await page.keyboard.press("Meta+ArrowRight"); await page.keyboard.type(words);
    await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
    expect(await stored()).toEqual(before);
    const retry = page.getByRole("button", { name: "Retry save", exact: true });
    expect.soft(await retry.isVisible()).toBe(true);
    if (manual) {
      await tabTo(page, "Retry save");
      // While timers are paused only the writer's Enter can complete this save.
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 60_000)));
    }
    await page.evaluate(() => sessionStorage.removeItem("full"));
    if (manual) await page.keyboard.press("Enter");
    // No focus change, edit, reload or reconnect is needed to finish the interrupted save.
    await saved(page);
    const after = await stored(); expect(after.revision).toBe(before.revision + 1); expect(after.markdown.split(words)).toHaveLength(2);
    await expect(retry).toHaveCount(0);
    if (manual) { await page.keyboard.press("ArrowLeft"); await expect(editor(page)).toBeFocused(); }
  }
});

test("a writer can copy their previous draft after two independently typed histories join", async ({ page: a, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`;
  const guest = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const resume = Promise.withResolvers<void>();
  try {
    const b = await guest.newPage();
    await b.route(`**/api/collaboration/${id}?*`, async route => { await resume.promise; await route.continue(); }, { times: 1 });
    for (const [page, initial, typed] of [[a, "Room draft", " stays here."], [b, "Previous draft", " with my final words."]] as const) {
      await page.addInitScript(({ id, initial }) => localStorage.setItem(`chiri:document:${id}`, JSON.stringify({ id, revision: 0, markdown: initial })), { id, initial });
      await page.goto(url); await saved(page); await page.keyboard.press("Tab"); await expect(editor(page)).toBeFocused();
      await page.keyboard.press("Meta+ArrowRight"); await page.keyboard.type(typed); await saved(page);
    }
    resume.resolve(); await expect(editor(b)).toHaveAttribute("data-collab", "separate");
    await b.keyboard.press("ArrowRight"); await expect(editor(b)).toHaveText("Room draft stays here.");
    const copy = "Copy my previous draft", previous = "Previous draft with my final words.";
    await expect(b.getByRole("status").filter({ hasText: "Your copy was kept as a backup" })).toContainText(previous);
    await tabTo(b, copy); await b.keyboard.press("Enter");
    await expect.poll(() => b.evaluate(() => navigator.clipboard.readText())).toBe(previous);
    // Clipboard permission is optional: the same control still lets the writer select and copy the exact Markdown.
    await b.evaluate(async () => {
      await navigator.clipboard.writeText("before manual copy");
      navigator.clipboard.writeText = async () => { throw new DOMException("Denied", "NotAllowedError"); };
    });
    await b.keyboard.press("Enter"); const rescue = b.locator("textarea[readonly]");
    await expect(rescue).toBeFocused(); await b.keyboard.press("ControlOrMeta+c"); await expect(rescue).toHaveValue(previous);
    await expect.poll(() => b.evaluate(() => navigator.clipboard.readText())).toBe(previous);
    await expect(editor(a)).toHaveText("Room draft stays here.");
  } finally { resume.resolve(); await guest.close(); }
});

async function memoryNote(page: Page) {
  await page.goto("/"); await saved(page);
  const start = page.url();
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (this === localStorage && key.startsWith("chiri:document:") && this.getItem(key) === null) throw new DOMException("Full", "QuotaExceededError");
      set.call(this, key, value);
    };
  });
  await page.keyboard.press("ControlOrMeta+o"); await page.keyboard.type("My temporary notes");
  await expect(page.getByRole("option", { name: /New document.*My temporary notes/ })).toBeVisible();
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  return start;
}

test("a memory-only note is listed as unsaved and found by name without creating a duplicate", async ({ page }) => {
  const start = await memoryNote(page), note = page.url();
  await page.keyboard.type("My precious words.");
  await page.goBack(); await saved(page); await expect(page).toHaveURL(start);
  await page.keyboard.press("ControlOrMeta+o"); await page.keyboard.type("My temporary notes");
  const found = page.getByRole("option", { name: /My temporary notes.*Not saved/i });
  await expect(found).toHaveCount(1); await expect(found).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter"); await expect(page).toHaveURL(note); await expect(editor(page)).toContainText("My precious words.");
  await page.keyboard.type(" Still here."); await expect(editor(page)).toContainText("My precious words. Still here.");
});

test("a memory-only note retains just one unload warning across repeated visits", async ({ page }) => {
  await memoryNote(page);
  const warnings = () => page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true }); let warnings = 0;
    event.preventDefault = () => { warnings++; Event.prototype.preventDefault.call(event); };
    window.dispatchEvent(event); return warnings;
  });
  expect.soft(await warnings(), "the typed title is already at risk").toBe(1);
  for (let visit = 1; visit <= 4; visit++) {
    await page.keyboard.type(`Visit ${visit}.`); await page.goBack(); await saved(page);
    expect(await warnings()).toBe(1);
    await page.goForward(); await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
    await expect(editor(page)).toContainText(`Visit ${visit}.`);
  }
});
