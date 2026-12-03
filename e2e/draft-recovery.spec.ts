import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { editor, enter, seed } from "./collaboration-helpers";

const saved = (page: Page) => expect(editor(page)).toHaveAttribute("data-save-state", "saved");

async function tabTo(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await expect(button).toBeVisible();
  for (let i = 0; i < 12 && !await button.evaluate(el => document.activeElement === el); i++) await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
}

async function quotaSwitch(page: Page) {
  const key = `chiri:document:${new URL(page.url()).pathname.split("/").pop()}`;
  const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!) as { revision: number; markdown: string }, key);
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      if (name === key && sessionStorage.getItem("full")) throw new DOMException("Full", "QuotaExceededError");
      set.call(this, name, value);
    };
  }, key);
  return stored;
}

test("a refused browser save reaches storage without another edit, or immediately from Retry save", async ({ page }) => {
  await page.clock.install(); await page.goto("/"); await saved(page);
  const stored = await quotaSwitch(page);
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

test("the leave question owns a refused save until the writer chooses Stay or Leave without saving", async ({ page }) => {
  // Only this tab holds the refused words: leaving cannot retract edits that were already sent to a room.
  await page.route("**/api/collaboration/**", route => route.abort());
  await page.clock.install();
  for (const stay of [true, false]) {
    // Each choice starts on a fresh document with its own refused store, regardless of native history restoration.
    await page.goto("/"); await saved(page); const first = page.url(), name = stay ? "Stay decision" : "Discard decision";
    await page.keyboard.press("ControlOrMeta+o"); await page.keyboard.type(name);
    await expect(page.getByRole("option", { name: new RegExp(`New document.*${name}`) })).toBeVisible();
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await expect(page).not.toHaveURL(first);
    await expect(editor(page).getByRole("heading", { name })).toBeVisible(); await saved(page); await expect(editor(page)).toBeFocused();
    const note = page.url(), read = await quotaSwitch(page), stored = async () => (await read()).markdown;
    const before = await stored(), words = stay ? "Keep this sentence." : "Discard these words.";
    await page.evaluate(() => sessionStorage.setItem("full", "1")); await page.keyboard.type(words); await expect(editor(page)).toContainText(words);
    await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
    await page.goBack(); const question = page.getByRole("group", { name: "This draft has edits that are not saved." });
    await expect(question.getByRole("button", { name: "Stay" })).toBeFocused();
    await page.keyboard.press("Tab"); await expect(question.getByRole("button", { name: "Leave without saving" })).toBeFocused();
    await page.evaluate(() => sessionStorage.removeItem("full")); await page.clock.fastForward(10_000);
    expect(await stored()).toBe(before);
    await page.keyboard.press(stay ? "Escape" : "Enter"); await expect(question).toHaveCount(0);
    await expect(page).toHaveURL(stay ? note : first); await saved(page);
    if (stay) expect(await stored()).toContain(words);
    else {
      expect(await stored()).toBe(before); await page.goForward();
      await expect(editor(page).getByRole("heading", { name })).toBeVisible(); await saved(page);
      await expect(editor(page)).not.toContainText(words); expect(await stored()).toBe(before);
    }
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
      await seed(page.context(), id, initial);
      await page.goto(url); await saved(page); await enter(page);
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

test("an unreadable tab-only checkpoint still offers its own words read-only", async ({ page, context }) => {
  const id = randomUUID(), key = `chiri:pending:${id}`, words = "My **only** words.";
  const raw = JSON.stringify({ id, revision: -1, markdown: words });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/d/bad-address"); await page.evaluate(({ key, raw }) => sessionStorage.setItem(key, raw), { key, raw });
  await page.goto(`/d/${id}`); await expect(page.getByRole("heading", { name: "Can't read documents in this browser." })).toBeVisible();
  const field = page.locator("textarea[readonly]"); await expect(field).toHaveValue(words);
  await page.keyboard.press("Tab"); await expect(field).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("ControlOrMeta+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(words);
  await expect(editor(page)).toHaveCount(0); expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBe(raw);
  await page.evaluate(({ key, other }) => sessionStorage.setItem(key, JSON.stringify({ id: other, revision: -1, markdown: "Not my words." })), { key, other: randomUUID() });
  await page.reload(); await expect(page.getByRole("heading", { name: "Can't read documents in this browser." })).toBeVisible();
  await page.keyboard.type("no edit"); await expect(field).toHaveCount(0); await expect(editor(page)).toHaveCount(0);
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
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable"); // Restored, not the read-only opening sheet.
  await page.keyboard.type(" Still here."); await expect(editor(page)).toContainText("My precious words. Still here.");
  await page.goBack(); await saved(page);
  await page.evaluate(() => { Storage.prototype.key = () => { throw new DOMException("Denied", "SecurityError"); }; });
  await page.keyboard.press("ControlOrMeta+o"); await page.keyboard.type("My temporary notes");
  await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Can't read documents in this browser.");
  await expect(found).toHaveCount(1); await page.keyboard.press("Enter"); await expect(page).toHaveURL(note);
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  await page.keyboard.type(" Found again."); await expect(editor(page)).toContainText("Still here. Found again.");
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
