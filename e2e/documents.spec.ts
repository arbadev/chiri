import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";

const starterTitle = "A shelf for spare seeds";
const uuid = /\/d\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const editor = (page: Page) => page.getByTestId("editor");
const saved = (page: Page) => expect(editor(page)).toHaveAttribute("data-save-state", "saved");
const state = (page: Page, name: string) => expect(editor(page)).toHaveAttribute("data-session-state", name);
const seed = (page: Page) => editor(page).getByRole("paragraph").filter({ hasText: "seed shelf by" });
const addressOf = (page: Page) => new URL(page.url()).pathname.slice("/d/".length);
const record = (page: Page, id: string) => page.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`) ?? "null") as
  { id: string; revision: number; markdown: string } | null, id);
const keys = (page: Page) => page.evaluate(() => Object.keys(localStorage).sort());
const tab = (page: Page, name: string) => expect(page).toHaveTitle(copy["tab.title"].replace("{title}", name));
// The polite region outside the manuscript, which lasts from one document to the next.
const announced = (page: Page) => page.getByTestId("announcement");
const opened = (name: string) => copy["announce.opened"].replace("{title}", name);
const savedAs = (name: string) => copy["announce.saved"].replace("{title}", name);
const mark = (page: Page) => page.getByRole("banner").getByRole("link", { name: copy.wordmark, exact: true });
/** A click just past the end of a one-line block: the End key does not move the cursor on every platform. */
async function caretAtEnd(block: Locator) {
  const { width, height } = (await block.boundingBox())!;
  await block.click({ position: { x: width - 3, y: height / 2 } });
}
const selection = (page: Page) => editor(page).evaluate(el => {
  const { anchor, head } = (el as TiptapEditorHTMLElement).editor!.state.selection;
  return { anchor, head };
});

async function open(page: Page, path = "/") {
  await page.goto(path);
  await saved(page);
  await expect(page).toHaveURL(uuid);
  return addressOf(page);
}

/** A new document by the only way this ticket offers: New document on the sheet of an address with no document. */
async function newDocument(page: Page, ...lines: string[]) {
  const missing = `/d/${randomUUID()}`;
  await page.goto(missing);
  await page.getByRole("button", { name: copy["documents.new"], exact: true }).click();
  await expect(page).not.toHaveURL(missing);
  await expect(page).toHaveURL(uuid);
  await saved(page);
  for (const [i, line] of lines.entries()) {
    if (i) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await saved(page);
  return addressOf(page);
}

/** The demo's Improve on a block, from the keyboard: the cursor in it, Ctrl/⌘ K, Improve. */
async function improve(page: Page, block: Locator) {
  await block.click({ position: { x: 4, y: 8 } });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(page, "pending");
}

test("the root opens the document this browser had open last, at its own address, and the tab is named after it", async ({ page, context }) => {
  const id = await open(page);
  expect(await page.evaluate(() => localStorage.getItem("chiri:current-document"))).toBe(id);
  await tab(page, starterTitle);
  const heading = editor(page).getByRole("heading", { level: 1 });
  await caretAtEnd(heading);
  await page.keyboard.type(" and pots");
  await expect(page.getByRole("banner").getByText(`${starterTitle} and pots`, { exact: true })).toBeVisible();
  await tab(page, `${starterTitle} and pots`);
  await saved(page);
  await page.reload();
  await saved(page);
  expect(addressOf(page)).toBe(id);
  await expect(heading).toHaveText(`${starterTitle} and pots`);
  // Another tab: the root goes to the same address; the address itself opens the same document.
  const other = await context.newPage();
  expect(await open(other)).toBe(id);
  await other.goto(`/d/${id}`);
  await saved(other);
  await expect(editor(other).getByRole("heading", { level: 1 })).toHaveText(`${starterTitle} and pots`);
  await tab(other, `${starterTitle} and pots`);
});

test("an address with no document says so, creates nothing, and New document opens an empty one at its own address", async ({ page }) => {
  await open(page);
  const before = await keys(page);
  for (const path of [`/d/${randomUUID()}`, "/d/not-a-document"]) {
    await page.goto(path);
    const malformed = path === "/d/not-a-document", title = copy[malformed ? "missing.short" : "collab.waiting"];
    await expect(page.getByRole("main").getByRole("heading", { name: malformed ? copy["missing.title"] : title })).toBeVisible();
    if (malformed) await expect(page.getByRole("main")).toContainText(copy["missing.why"]);
    else await expect(page.locator('[data-collab="waiting"]')).toBeVisible();
    await expect(page.getByRole("banner").getByText(title, { exact: true })).toBeVisible();
    await tab(page, title);
    await expect(editor(page)).toHaveCount(0);
    expect(await keys(page)).toEqual(before);
  }
  const missing = page.url();
  await page.getByRole("button", { name: copy["documents.new"], exact: true }).click();
  await expect(page).toHaveURL(uuid);
  await saved(page);
  const id = addressOf(page);
  expect(page.url()).not.toBe(missing);
  await expect(editor(page)).toHaveText("");
  await expect(editor(page)).toBeFocused();
  await expect(page.getByRole("banner").getByText(copy["document.untitled"], { exact: true })).toBeVisible();
  await tab(page, copy["document.untitled"]);
  expect(await record(page, id)).toMatchObject({ id, revision: 0, markdown: "" });
  expect(await page.evaluate(() => localStorage.getItem("chiri:current-document"))).toBe(id);
  await expect(announced(page)).toHaveText(opened(copy["document.untitled"]));
  // Back and Forward move between the two addresses without a page load.
  await page.goBack();
  await expect(page.getByRole("main").getByRole("heading", { name: copy["missing.title"] })).toBeVisible();
  await expect(announced(page)).toHaveText(`${savedAs(copy["document.untitled"])} ${copy["missing.title"]}`);
  // Focus lands on the sheet's words, not on New document, so a key meant for the text makes no document.
  await expect(page.getByRole("main").getByRole("heading", { name: copy["missing.title"] })).toBeFocused();
  await page.goForward();
  await saved(page);
  expect(addressOf(page)).toBe(id);
});

test("in one tab, leaving a document closes its suggestion, a suggestion for another document never applies, and coming back finds the caret and scroll", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  const a = await open(page);
  // An edit in A in this tab before leaving: undo must not reach it once A is opened again.
  await caretAtEnd(editor(page).getByRole("listitem").last());
  await page.keyboard.type(" Mine.");
  await saved(page);
  const startA = await record(page, a);
  // Another tab makes document B, so the root now opens B: the mark is a way from A to B in this tab.
  const maker = await context.newPage();
  const b = await newDocument(maker, "# Seed swap", "We utilize very clear words.");
  await maker.close();
  const startB = await record(page, b);
  // Where the writer is in A when leaving: a suggestion waiting, the caret in the last list item and the page scrolled.
  await improve(page, seed(page));
  await editor(page).getByRole("listitem").last().click({ position: { x: 10, y: 8 } });
  await state(page, "pending");
  const place = await selection(page);
  // The reply is revealed once its bar comes to rest; scrolling before that would let the reveal move the page after us.
  await page.locator(".action-bar").evaluate(bar => Promise.allSettled(bar.getAnimations().map(animation => animation.finished)).then(() => undefined));
  await page.evaluate(() => window.scrollTo(0, 120));
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);

  await mark(page).click();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  await expect(announced(page)).toHaveText(`${savedAs(starterTitle)} ${copy["announce.suggestionClosed"].replace("{title}", starterTitle)} ${opened("Seed swap")}`);
  await state(page, "idle");
  await expect(editor(page).locator("ins, del, .action-bar")).toHaveCount(0);
  await tab(page, "Seed swap");
  expect(await record(page, a)).toEqual(startA);
  expect(await record(page, b)).toEqual(startB);

  // A reply that claims document A arrives in B: B refuses it as unreadable, and there is nothing to accept.
  await page.route("**/api/suggestions", async route => {
    const response = await route.fetch(), { suggestion } = await response.json();
    await route.fulfill({ response, json: { suggestion: { ...suggestion, documentId: a } } });
  }, { times: 1 });
  const replied = page.waitForResponse(response => response.url().endsWith("/api/suggestions"));
  await editor(page).getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await replied;
  await state(page, "failed");
  await expect(page.getByTestId("failure-message")).toHaveText(copy["error.invalidOutput"]);
  await expect(page.getByTestId("accept")).toHaveCount(0);
  await page.getByTestId("dismiss").click();
  await state(page, "idle");
  await expect(editor(page).getByText("We utilize very clear words.")).toBeVisible();
  expect(await record(page, b)).toEqual(startB);

  await page.goBack();
  await expect(page).toHaveURL(`/d/${a}`);
  await saved(page);
  await expect(announced(page)).toHaveText(`${savedAs("Seed swap")} ${opened(starterTitle)}`);
  await expect(editor(page)).toBeFocused();
  expect(await selection(page)).toEqual(place);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(seed(page)).toContainText("We are able to make use of the seed shelf");
  // Undo starts fresh in a document opened again: the edit made before leaving stays.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor(page).getByRole("listitem").last()).toContainText("Mine.");
  expect(await record(page, a)).toEqual(startA);
  await expect(seed(page)).toContainText("We are able to make use of the seed shelf");
  // A's own suggestion applies while its passage is unchanged, even after an edit elsewhere in A.
  await improve(page, seed(page));
  await editor(page).getByRole("listitem").first().click({ position: { x: 10, y: 8 } });
  await page.keyboard.type("Hello ");
  await state(page, "pending");
  await page.getByTestId("accept").click();
  await state(page, "idle");
  await saved(page);
  await expect(seed(page)).toHaveText(/^We can use the seed shelf/);
  expect(await record(page, a)).toMatchObject({ revision: startA!.revision + 2 });
  expect(await record(page, b)).toEqual(startB);
});

test("with two tabs, a suggestion pending in A applies only to A, whatever B's tab does", async ({ page, context }) => {
  const a = await open(page);
  const second = await context.newPage();
  const b = await newDocument(second, "# Seed swap", "We utilize very clear words.");
  await improve(page, seed(page));
  await improve(second, editor(second).getByText("We utilize very clear words."));
  const beforeB = await record(second, b);
  await second.getByTestId("accept").click();
  await state(second, "idle");
  await saved(second);
  await expect(editor(second)).toContainText("We use clear words.");
  await page.getByTestId("accept").click();
  await state(page, "idle");
  await saved(page);
  expect((await record(page, a))?.markdown).toMatch(/We can use the seed shelf/);
  expect((await record(page, a))?.markdown).not.toContain("We use clear words.");
  expect(await record(page, b)).toMatchObject({ revision: beforeB!.revision + 1, markdown: "# Seed swap\n\nWe use clear words." });
});

test("leaving waits for a save in flight, and asks first when saving has failed; Esc stays before it reaches a suggestion", async ({ page, context }) => {
  // Exercise the disk/leave path, not delivery through the live relay.
  await context.route("**/api/collaboration/**", route => route.abort());
  const b = await newDocument(page, "# Seed swap", "We utilize very clear words.");
  const words = editor(page).getByText("We utilize very clear words.");
  // A save held behind another tab's lock: Back waits for it with the document on screen, then leaves.
  const holder = await context.newPage();
  await holder.goto("/");
  await saved(holder);
  await holder.evaluate(id => {
    void navigator.locks.request(`chiri:document:${id}`, () => new Promise<void>(resolve => window.addEventListener("release-lock", () => resolve(), { once: true })));
  }, b);
  await expect.poll(() => holder.evaluate(async () => (await navigator.locks.query()).held?.filter(lock => !lock.name?.startsWith("chiri:stream:")).length)).toBe(1); // Stream locks are the transport's, not a save's.
  await caretAtEnd(words);
  await page.keyboard.type(" Bring envelopes.");
  await expect(page.getByRole("banner").getByText(copy["save.saving"], { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(`/d/${b}`);
  await expect(editor(page)).toContainText("Bring envelopes.");
  expect((await record(page, b))?.markdown).not.toContain("Bring envelopes.");
  await holder.evaluate(() => window.dispatchEvent(new Event("release-lock")));
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
  expect((await record(page, b))?.markdown).toContain("Bring envelopes.");

  // Saving fails: another tab saves B first, then this tab's store fills while a suggestion waits.
  await page.goForward();
  await saved(page);
  await improve(page, editor(page).getByText(/We utilize very clear words/));
  await holder.goto(`/d/${b}`);
  await saved(holder);
  await caretAtEnd(editor(holder).getByRole("heading", { level: 1 }));
  await holder.keyboard.type(" day");
  await saved(holder);
  await refuseSaves(page, b);
  await caretAtEnd(editor(page).getByRole("heading", { level: 1 }));
  await page.keyboard.type(" night");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  await state(page, "pending");
  // The other tab then opens a third document last, so the mark leads away from B.
  await newDocument(holder, "Third");
  const guard = page.getByRole("banner").getByRole("group", { name: copy["leave.unsaved"] });
  for (const leave of ["Back", "the mark"]) {
    if (leave === "Back") await page.goBack();
    else await mark(page).click();
    await expect(guard).toBeVisible();
    await expect(guard.getByRole("alert")).toHaveText(copy["leave.unsaved"]);
    await expect(guard.getByRole("button", { name: copy["leave.stay"] })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(guard).toHaveCount(0);
    await expect(page).toHaveURL(`/d/${b}`);
    await state(page, "pending");
    await expect(editor(page)).toContainText("Seed swap night");
  }
  await page.goBack();
  await guard.getByRole("button", { name: copy["leave.leave"] }).click();
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
  const title = "Seed swap night";
  await expect(announced(page)).toHaveText([
    copy["announce.leftUnsaved"].replace("{title}", title), copy["announce.suggestionClosed"].replace("{title}", title), copy["collab.waiting"],
  ].join(" "));
  expect((await record(page, b))?.markdown).toBe("# Seed swap day\n\nWe utilize very clear words. Bring envelopes.");
  // The dropped edits are gone from this tab too: B opens again as saved, with no conflict.
  await page.goForward();
  await saved(page);
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("Seed swap day");
  await state(page, "idle");
});

test("Back and Forward before a document is left end on the document the location shows, with its title, its edits and no question up", async ({ page, context }) => {
  const b = await newDocument(page, "# Seed swap", "We utilize very clear words.");
  const words = editor(page).getByText(/We utilize very clear words/), guard = page.getByRole("banner").getByRole("group", { name: copy["leave.unsaved"] });
  const holder = await context.newPage();
  await holder.goto(`/d/${b}`);
  await saved(holder);
  /** Hold B's lock in the other tab, as a save of its own would; `newer` also writes a newer revision before letting go. */
  const hold = async (newer: boolean) => {
    await holder.evaluate(({ id, newer }) => {
      void navigator.locks.request(`chiri:document:${id}`, () => new Promise<void>(resolve => window.addEventListener("release-lock", () => {
        const key = `chiri:document:${id}`, stored = JSON.parse(localStorage.getItem(key)!);
        if (newer) localStorage.setItem(key, JSON.stringify({ ...stored, revision: stored.revision + 1, markdown: `${stored.markdown} Elsewhere.`, sync: "unreadable" }));
        resolve();
      }, { once: true })));
    }, { id: b, newer });
    await expect.poll(() => holder.evaluate(async () => (await navigator.locks.query()).held?.filter(lock => !lock.name?.startsWith("chiri:stream:")).length)).toBe(1); // Stream locks are the transport's, not a save's.
  };
  const release = () => holder.evaluate(() => window.dispatchEvent(new Event("release-lock")));

  // A save held up: Back, then Forward before it lands. The document stays, and so do its address, title and edits.
  await hold(false);
  await caretAtEnd(words);
  await page.keyboard.type(" Bring envelopes.");
  await expect(page.getByRole("banner").getByText(copy["save.saving"], { exact: true })).toBeVisible();
  await page.goBack();
  await page.goForward();
  await expect(page).toHaveURL(`/d/${b}`);
  await release();
  await saved(page);
  await expect.poll(async () => (await record(page, b))?.markdown).toBe("# Seed swap\n\nWe utilize very clear words. Bring envelopes.");
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toHaveCount(0);
  await tab(page, "Seed swap");

  // The mark, then Back and Forward before its save lands: the writer came back, so the mark's way out is dropped.
  await newDocument(holder, "Third");
  await hold(false);
  await caretAtEnd(words);
  await page.keyboard.type(" More.");
  await mark(page).click();
  await page.goBack();
  await page.goForward();
  await release();
  await expect.poll(async () => (await record(page, b))?.markdown).toContain(" More.");
  await saved(page);
  await expect(page).toHaveURL(`/d/${b}`);
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("Seed swap");
  await tab(page, "Seed swap");

  // The same, but the save then fails: having come back, the writer is not asked about leaving.
  await hold(true);
  await caretAtEnd(words);
  await page.keyboard.type(" Again.");
  await page.goBack();
  await page.goForward();
  await expect(page).toHaveURL(`/d/${b}`);
  await release();
  await expect(editor(page)).toHaveAttribute("data-save-state", "conflict");
  await expect(guard).toHaveCount(0);
  await expect(page).toHaveURL(`/d/${b}`);
  await tab(page, "Seed swap");

  // Saving has failed and the question is up when the location comes back: it goes, and the document keeps its edits.
  await page.goBack();
  await expect(guard).toBeVisible();
  await page.goForward();
  await expect(guard).toHaveCount(0);
  await expect(page).toHaveURL(`/d/${b}`);
  await tab(page, "Seed swap");
  await expect(words).toContainText("Bring envelopes");
  await expect(words).toContainText("Again");
  await expect(editor(page)).toHaveAttribute("data-save-state", "conflict");
});

test("a request still in flight when the writer leaves is stopped, and lands neither here nor in the next document", async ({ page, context }) => {
  const a = await open(page);
  const maker = await context.newPage();
  const b = await newDocument(maker, "# Seed swap", "We utilize very clear words.");
  await maker.close();
  const startA = await record(page, a), startB = await record(page, b);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue().catch(() => undefined); }, { times: 1 });
  await seed(page).click({ position: { x: 4, y: 8 } });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(page, "generating");
  const stopped = page.waitForEvent("requestfailed", request => request.url().endsWith("/api/suggestions"));
  await mark(page).click();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  await stopped;
  release();
  await expect(announced(page)).toHaveText(`${savedAs(starterTitle)} ${opened("Seed swap")}`);
  await state(page, "idle");
  await expect(editor(page).locator("ins, del, .action-bar")).toHaveCount(0);
  expect(await record(page, a)).toEqual(startA);
  expect(await record(page, b)).toEqual(startB);
});

test("Forward and the mark also wait for a save in flight before the next document opens", async ({ page, context }) => {
  const b = await newDocument(page, "# Seed swap", "We utilize very clear words.");
  const holder = await context.newPage();
  const c = await newDocument(holder, "# Third");
  const words = editor(page).getByText(/We utilize very clear words/);
  const hold = async () => {
    await holder.evaluate(id => {
      void navigator.locks.request(`chiri:document:${id}`, () => new Promise<void>(resolve => window.addEventListener("release-lock", () => resolve(), { once: true })));
    }, b);
    await expect.poll(() => holder.evaluate(async () => (await navigator.locks.query()).held?.filter(lock => !lock.name?.startsWith("chiri:stream:")).length)).toBe(1); // Stream locks are the transport's, not a save's.
  };
  const release = () => holder.evaluate(() => window.dispatchEvent(new Event("release-lock")));
  // The mark: B stays on screen, at its own address, until its save lands; then the root opens C, this browser's last.
  await hold();
  await caretAtEnd(words);
  await page.keyboard.type(" One.");
  await mark(page).click();
  await expect(page).toHaveURL(`/d/${b}`);
  await expect(editor(page)).toContainText("One.");
  expect((await record(page, b))?.markdown).not.toContain("One.");
  await release();
  await expect(page).toHaveURL(`/d/${c}`);
  await saved(page);
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("Third");
  expect((await record(page, b))?.markdown).toContain("One.");
  // Forward: the address moves at once, B stays on screen until its save lands, then C opens.
  await page.goBack();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  await hold();
  await caretAtEnd(words);
  await page.keyboard.type(" Two.");
  await page.goForward();
  await expect(page).toHaveURL(`/d/${c}`);
  await expect(editor(page)).toContainText("Two.");
  await release();
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("Third");
  expect((await record(page, b))?.markdown).toContain("Two.");
});

test("with this browser's storage blocked, an address says this browser's documents cannot be read, not that there is none", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } }));
  await page.goto(`/d/${randomUUID()}`);
  await expect(page.getByRole("main").getByRole("heading", { name: copy["documents.unreadable"] })).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { name: copy["missing.title"] })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toHaveCount(0);
  // The header and the tab give the sheet's own reason, and the line about the browser that wrote them is not it.
  await expect(page.getByRole("banner").getByText(copy["documents.unreadable"], { exact: true })).toBeVisible();
  await tab(page, copy["documents.unreadable"]);
  await expect(page.getByRole("main")).not.toContainText(copy["missing.why"]);
  await expect(page.getByRole("banner").getByRole("alert")).toHaveCount(0);
});

test("when the store refuses a new document, New document keeps it in this page's memory at its own address, and says it cannot save", async ({ page }) => {
  const missing = `/d/${randomUUID()}`;
  await page.goto(missing);
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
  const before = await keys(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("chiri:document:")) throw new DOMException("Full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: copy["documents.new"], exact: true }).click();
  await expect(page).not.toHaveURL(missing);
  await expect(page).toHaveURL(uuid);
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.unavailable"]);
  await page.keyboard.type("Kept for this visit.");
  await page.goBack();
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
  // Its header said it cannot save, so leaving it does not say Saved.
  await expect(announced(page)).toHaveText(copy["collab.waiting"]);
  await page.goForward();
  await expect(editor(page)).toHaveText("Kept for this visit.");
  expect(await keys(page)).toEqual(before);
});

/** Saving this document fails from now on in this tab, as a full store would make it; leaving it then asks first. */
const refuseSaves = (page: Page, id: string) => page.evaluate(id => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    if (key === `chiri:document:${id}`) throw new DOMException("Full", "QuotaExceededError");
    return set.call(this, key, value);
  };
}, id);

test("Stay after Forward takes the tab back to the document's own entry: Back then reaches the page before it, and Forward still offers the one after", async ({ page, context }) => {
  await context.route("**/api/collaboration/**", route => route.abort()); // The refused words must exist only in the tab being left.
  const b = await newDocument(page, "# Seed swap", "We utilize very clear words.");
  const maker = await context.newPage();
  const c = await newDocument(maker, "# Third");
  await maker.close();
  // The mark leads from B to C, the document this browser opened last; Back then returns to B with C ahead of it.
  await mark(page).click();
  await expect(page).toHaveURL(`/d/${c}`);
  await saved(page);
  await page.goBack();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  const tabHistory = () => page.evaluate(() => ({ entries: navigation.entries().length, at: navigation.currentEntry!.index }));
  const atB = await tabHistory();
  await refuseSaves(page, b);
  await caretAtEnd(editor(page).getByText("We utilize very clear words."));
  await page.keyboard.type(" Mine.");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  const guard = page.getByRole("banner").getByRole("group", { name: copy["leave.unsaved"] });
  await page.goForward();
  await guard.getByRole("button", { name: copy["leave.stay"] }).click();
  await expect(guard).toHaveCount(0);
  await expect(page).toHaveURL(`/d/${b}`);
  await expect.poll(tabHistory).toEqual(atB);
  await expect(editor(page)).toContainText("We utilize very clear words. Mine.");
  // Stay's own return answers no question raised before it lands. Another tab opens C, so the mark leads there; the
  // page holds Stay's step back until the mark's question is up.
  const other = await context.newPage();
  await other.goto(`/d/${c}`);
  await saved(other);
  await other.close();
  await expect.poll(() => mark(page).getAttribute("aria-current")).toBeNull();
  await page.evaluate(() => {
    const go = window.history.go.bind(window.history);
    window.history.go = delta => { window.history.go = go; addEventListener("release-go", () => go(delta), { once: true }); };
  });
  await page.goForward();
  await guard.getByRole("button", { name: copy["leave.stay"] }).click();
  await expect(guard).toHaveCount(0);
  await mark(page).click();
  await expect(guard).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event("release-go")));
  await expect(page).toHaveURL(`/d/${b}`);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(guard).toHaveCount(1);
  await guard.getByRole("button", { name: copy["leave.stay"] }).click();
  await expect(guard).toHaveCount(0);
  await expect.poll(tabHistory).toEqual(atB);
  // Back asks again, since B still cannot save, and leaving reaches the sheet B was made on, not C.
  await page.goBack();
  await guard.getByRole("button", { name: copy["leave.leave"] }).click();
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  await page.goForward();
  await expect(page).toHaveURL(`/d/${c}`);
  await saved(page);
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("Third");
});

test("while the question about leaving is up after Back or Forward, a long document stays where the writer was", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const b = await newDocument(page, "# Seed swap");
  const notes = Array.from({ length: 62 }, (_, i) => `Note ${i + 1} on the seed swap.`);
  await editor(page).evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }),
    ["# Seed swap", ...notes].join("\n\n"));
  await expect.poll(async () => (await record(page, b))?.markdown).toContain(notes.at(-1)!);
  // Another tab opens C last, so the mark leads from B to C; Back then returns to B with C ahead of it.
  const maker = await context.newPage();
  const c = await newDocument(maker, "# Third");
  await maker.close();
  await mark(page).click();
  await expect(page).toHaveURL(`/d/${c}`);
  await saved(page);
  await page.goBack();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  await refuseSaves(page, b);
  const last = editor(page).getByText(notes.at(-1)!);
  await caretAtEnd(last);
  await page.keyboard.type(" Bring envelopes.");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  // Where the writer's line stands on screen; scrollY itself moves with the masthead's question row (scroll anchoring).
  const top = async () => (await last.boundingBox())!.y, before = await top();
  const guard = page.getByRole("banner").getByRole("group", { name: copy["leave.unsaved"] });
  for (const away of ["Forward", "Back"]) {
    if (away === "Forward") await page.goForward();
    else await page.goBack();
    await expect(guard).toBeVisible();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(Math.abs(await top() - before), away).toBeLessThanOrEqual(2);
    await guard.getByRole("button", { name: copy["leave.stay"] }).click();
    await expect(guard).toHaveCount(0);
    await expect(page).toHaveURL(`/d/${b}`);
    expect(Math.abs(await top() - before), away).toBeLessThanOrEqual(2);
  }
  await expect(last).toHaveText(`${notes.at(-1)} Bring envelopes.`);
});

test("the mark is the current page wherever it leads nowhere, and a plain link wherever it leads to another document", async ({ page, context }) => {
  const current = () => mark(page).getAttribute("aria-current");
  const a = await open(page);
  await expect.poll(current).toBe("page");
  // Another tab opens a document last: from A, the mark now leads there.
  const maker = await context.newPage();
  const b = await newDocument(maker, "# Seed swap");
  await expect.poll(current).toBeNull();
  await mark(page).click();
  await expect(page).toHaveURL(`/d/${b}`);
  await saved(page);
  await expect.poll(current).toBe("page");
  // Back opens A again, which makes it the last document opened.
  await page.goBack();
  await expect(page).toHaveURL(`/d/${a}`);
  await saved(page);
  await expect.poll(current).toBe("page");
  // From an address with no document, the mark leads to the root.
  await page.goto(`/d/${randomUUID()}`);
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
  await expect.poll(current).toBeNull();
  await maker.close();
});

test("the sheet's heading is set like a document's title, not bold", async ({ page }) => {
  await open(page);
  const weight = await editor(page).getByRole("heading", { level: 1 }).evaluate(el => getComputedStyle(el).fontWeight);
  await page.goto(`/d/${randomUUID()}`);
  await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toHaveCSS("font-weight", weight);
});

test("the page's own title, which the tab shows between two documents, reads like theirs, and the page describes itself", async ({ page }) => {
  const html = await (await page.request.get("/")).text();
  expect(/<title>(.*?)<\/title>/.exec(html)?.[1]).toBe("Chiri - Markdown editor");
  expect(/<meta name="description" content="([^"]*)"/.exec(html)?.[1]).toMatch(/^.{40,}$/);
});
