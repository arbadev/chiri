import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";

const starterTitle = "A shelf for spare seeds";
const editor = (page: Page) => page.getByTestId("editor");
const saved = (page: Page) => expect(editor(page)).toHaveAttribute("data-save-state", "saved");
const state = (page: Page, name: string) => expect(editor(page)).toHaveAttribute("data-session-state", name);
const seed = (page: Page) => editor(page).getByRole("paragraph").filter({ hasText: "seed shelf by" });
const control = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Document, / });
const slip = (page: Page) => page.getByRole("dialog", { name: copy["documents.label"], exact: true });
const field = (page: Page) => slip(page).getByRole("combobox", { name: copy["documents.find"] });
const list = (page: Page) => slip(page).getByRole("listbox", { name: copy["documents.others"] });
const options = (page: Page) => list(page).getByRole("option");
const marked = (page: Page) => list(page).getByRole("option", { selected: true });
const row = (page: Page, words: string) => options(page).filter({ hasText: words });
const announced = (page: Page) => page.getByTestId("announcement");
const address = (page: Page) => new URL(page.url()).pathname;
const guard = (page: Page) => page.getByRole("banner").getByRole("group", { name: copy["leave.unsaved"] });
const caretAt = (page: Page) => editor(page).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.from);
const documentsKept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(key => /^chiri:document:[^:]+$/.test(key)).length);
const entries = (page: Page) => page.evaluate(() => [window.navigation.entries().length, window.navigation.currentEntry!.index]);

async function open(page: Page, path = "/") {
  await page.goto(path);
  await saved(page);
}
/** A click just past the end of a one-line block: the End key does not move the cursor on every platform. */
async function caretAtEnd(block: Locator) {
  const { width, height } = (await block.boundingBox())!;
  await block.click({ position: { x: width - 3, y: height / 2 } });
}
/** Documents as this browser keeps them, then a reload so the page lists them. */
async function keep(page: Page, documents: ReadonlyArray<{ markdown: string; savedAt?: number | null }>) {
  const ids = documents.map(() => randomUUID());
  await page.evaluate(({ documents, ids }) => documents.forEach(({ markdown, savedAt }, i) => localStorage.setItem(`chiri:document:${ids[i]}`,
    JSON.stringify({ id: ids[i], revision: 0, markdown, ...savedAt === null ? {} : { savedAt: savedAt ?? Date.now() - (i + 1) * 60_000 } }))), { documents, ids });
  await page.reload();
  await saved(page);
  return ids;
}
/** Saving this document fails from now on in this tab, as a full store would make it; leaving it then asks first. */
const refuseSaves = (page: Page, id: string) => page.evaluate(id => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    if (key === `chiri:document:${id}`) throw new DOMException("Full", "QuotaExceededError");
    return set.call(this, key, value);
  };
}, id);
/** Two frames for a control that should stay away to turn up, before asserting it did not. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
/** The demo's Improve on the seed-shelf paragraph, from the keyboard. */
async function improve(page: Page) {
  await seed(page).click({ position: { x: 4, y: 8 } });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(page, "pending");
}

test("the title is the documents control: Ctrl/⌘ O, Enter and Space open and close its slip, and both carry the names a screen reader needs", async ({ page }) => {
  await open(page);
  const button = control(page);
  await expect(button).toHaveAccessibleName(copy["documents.control"].replace("{title}", starterTitle));
  await expect(button).toHaveText(starterTitle);
  await expect(button).toHaveAttribute("aria-haspopup", "dialog");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toHaveAttribute("aria-keyshortcuts", "Control+O Meta+O");
  await caretAtEnd(seed(page));
  const caret = await caretAt(page), scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press("ControlOrMeta+o");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(button).toHaveAttribute("aria-controls", (await slip(page).getAttribute("id"))!);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute("aria-expanded", "true");
  await expect(field(page)).toHaveAttribute("aria-autocomplete", "list");
  await expect(field(page)).toHaveAttribute("aria-controls", (await list(page).getAttribute("id"))!);
  await expect(field(page)).toHaveAttribute("aria-activedescendant", (await marked(page).getAttribute("id"))!);
  // The words "This document" at the row's end are for the eye; a screen reader hears them first.
  await expect(field(page)).toHaveAccessibleDescription(`${copy["documents.current"]}: ${starterTitle} ${copy["documents.noOthers"]}`);
  await expect(slip(page).getByRole("status")).toHaveText(copy["documents.noOthers"]);
  await expect(marked(page)).toHaveAccessibleName(copy["documents.new"]);
  // The same key closes it, and the writing has its caret back, with the page where it was.
  await page.keyboard.press("ControlOrMeta+o");
  await expect(slip(page)).toHaveCount(0);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(editor(page)).toBeFocused();
  expect([await caretAt(page), await page.evaluate(() => scrollY)]).toEqual([caret, scroll]);
  // From the keyboard on the control: Enter opens, Esc gives focus back to the control, Space opens.
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(slip(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press("Space");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("arrows move the mark through the documents and New document, wrapping; Enter or a click opens the marked one; Enter while composing waits", async ({ page }) => {
  await open(page);
  const starter = address(page);
  await keep(page, [{ markdown: "# Seed swap" }, { markdown: "# Hedge rota" }, { markdown: "# Bean list" }]);
  await page.keyboard.press("ControlOrMeta+o");
  await expect(options(page)).toHaveText([/^Seed swap/, /^Hedge rota/, /^Bean list/, copy["documents.new"]]);
  await expect(marked(page)).toHaveText(/^Seed swap/);
  for (const expected of [/^Hedge rota/, /^Bean list/, new RegExp(`^${copy["documents.new"]}$`), /^Seed swap/]) {
    await page.keyboard.press("ArrowDown");
    await expect(marked(page)).toHaveText(expected);
    await expect(field(page)).toHaveAttribute("aria-activedescendant", (await marked(page).getAttribute("id"))!);
  }
  await page.keyboard.press("ArrowUp");
  await expect(marked(page)).toHaveText(copy["documents.new"]);
  await page.keyboard.press("ArrowUp");
  await expect(marked(page)).toHaveText(/^Bean list/);
  // An input method still composing keeps its Enter.
  await field(page).evaluate(input => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
  // Safari ends the composition before the Enter that confirms it, which then carries key code 229.
  await field(page).evaluate(input => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true })));
  await frames(page);
  await expect(slip(page)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(slip(page)).toHaveCount(0);
  await saved(page);
  await expect(control(page)).toHaveText("Bean list");
  await expect(editor(page)).toBeFocused();
  await expect(announced(page)).toHaveText(`${copy["announce.saved"].replace("{title}", starterTitle)} ${copy["announce.opened"].replace("{title}", "Bean list")}`);
  await control(page).click();
  await expect(field(page)).toBeFocused();
  await expect(marked(page)).toHaveText(new RegExp(`^${starterTitle}`));
  await row(page, "Hedge rota").click();
  await saved(page);
  await expect(control(page)).toHaveText("Hedge rota");
  await page.goBack();
  await saved(page);
  await page.goBack();
  await saved(page);
  expect(address(page)).toBe(starter);
});

test("Esc closes the slip before a pending suggestion, and Ctrl/⌘ Enter typed in the slip accepts nothing", async ({ page }) => {
  await open(page);
  await improve(page);
  await page.keyboard.press("ControlOrMeta+o");
  await expect(slip(page).getByRole("status").filter({ hasText: copy["leave.drops"] })).toBeVisible();
  await page.keyboard.type("x");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(slip(page)).toBeVisible();
  await state(page, "pending");
  await page.keyboard.press("Escape");
  await expect(slip(page)).toHaveCount(0);
  await state(page, "pending");
  await page.keyboard.press("Escape");
  await state(page, "idle");
});

test("every way to another document leaves through the document: a save in flight is waited for, and when saving fails the question comes first and Esc answers it", async ({ page, context }) => {
  await open(page);
  const starter = address(page), id = starter.slice("/d/".length);
  const [other] = await keep(page, [{ markdown: "# Seed swap\n\nWe utilize very clear words." }]);
  // A save held behind another tab's lock: the document stays on screen until it lands.
  const holder = await context.newPage();
  await holder.goto("/d/00000000-0000-4000-8000-000000000000");
  await holder.evaluate(id => { void navigator.locks.request(`chiri:document:${id}`, () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); }, id);
  await caretAtEnd(seed(page));
  await page.keyboard.type(" Held.");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(/^Seed swap/);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  expect(address(page)).toBe(starter);
  await expect(seed(page)).toContainText("Held.");
  await holder.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(page).toHaveURL(`/d/${other}`);
  await saved(page);
  await holder.close();
  expect(await page.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).markdown as string, id)).toContain("Held.");
  // Saving fails here: choosing a document, New document and a new name each ask first, and none of them leaves on Stay.
  await refuseSaves(page, other!);
  await caretAtEnd(editor(page).getByRole("paragraph"));
  await page.keyboard.type(" Unsaved.");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  const before = await entries(page), kept = await documentsKept(page);
  for (const choose of [
    async () => { await expect(marked(page)).toHaveText(new RegExp(`^${starterTitle}`)); await page.keyboard.press("Enter"); },
    async () => { await expect(marked(page)).toHaveCount(1); await page.keyboard.press("ArrowUp"); await page.keyboard.press("Enter"); },
    async () => {
      await page.keyboard.type("Hedge rota");
      await expect(slip(page).getByText(copy["documents.none"])).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
    },
  ]) {
    await page.keyboard.press("ControlOrMeta+o");
    await choose();
    await expect(guard(page)).toBeVisible();
    await expect(slip(page)).toHaveCount(0);
    await expect(guard(page).getByRole("button", { name: copy["leave.stay"] })).toBeFocused();
    // The question answers first: neither the key nor a press on the title opens the slip over it, and Esc stays.
    await page.keyboard.press("ControlOrMeta+o");
    await frames(page);
    await expect(slip(page)).toHaveCount(0);
    await control(page).click();
    await frames(page);
    await expect(slip(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(guard(page)).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    expect(address(page)).toBe(`/d/${other}`);
    expect(await entries(page)).toEqual(before);
    expect(await documentsKept(page)).toBe(kept);
  }
  // Leave without saving goes on, and says so.
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveCount(1);
  await page.keyboard.press("Enter");
  await guard(page).getByRole("button", { name: copy["leave.leave"] }).click();
  await expect(page).toHaveURL(starter);
  await saved(page);
  await expect(announced(page)).toHaveText(`${copy["announce.leftUnsaved"].replace("{title}", "Seed swap")} ${copy["announce.opened"].replace("{title}", starterTitle)}`);
});

test("the leave question owns the keys while a refused save and proposal wait behind it", async ({ page }) => {
  await page.route("**/api/collaboration/**", route => route.abort()); // Keep the refused edits in this tab only.
  await open(page);
  const starter = address(page), [other] = await keep(page, [{ markdown: "# Seed swap" }]);
  await improve(page);
  await refuseSaves(page, starter.slice("/d/".length));
  const note = editor(page).getByRole("paragraph").filter({ hasText: "Try the draft below" });
  await caretAtEnd(note);
  await page.keyboard.type(" Unsaved.");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  const caret = await caretAt(page), paragraphs = await editor(page).locator("p").count();
  const stay = guard(page).getByRole("button", { name: copy["leave.stay"] });
  const leave = guard(page).getByRole("button", { name: copy["leave.leave"] });
  const askToLeave = async () => {
    await page.keyboard.press("ControlOrMeta+o");
    await expect(marked(page)).toHaveText(/^Seed swap/);
    await page.keyboard.press("Enter");
    await expect(stay).toBeFocused();
  };
  await askToLeave();
  for (const modifier of ["Control", "Meta"]) {
    for (const key of ["k", "Enter", "o"]) {
      await page.keyboard.press(`${modifier}+${key}`);
      await expect(stay).toBeFocused();
      await expect(slip(page)).toHaveCount(0);
      await state(page, "pending");
    }
  }
  for (const [key, answer] of [["Shift+Tab", leave], ["Shift+Tab", stay], ["Tab", leave], ["Tab", stay]] as const) {
    await page.keyboard.press(key);
    await expect(answer).toBeFocused();
  }
  for (const answer of ["Escape", "Enter", "Space"]) {
    if (answer === "Enter") {
      await page.keyboard.down("Enter");
      await expect(editor(page)).toBeFocused();
      await page.keyboard.down("Enter"); // A held answer must not type in the newly focused manuscript.
      await page.keyboard.up("Enter");
    } else await page.keyboard.press(answer);
    await expect(guard(page)).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    expect(address(page)).toBe(starter);
    expect(await caretAt(page)).toBe(caret);
    await expect(editor(page).locator("p")).toHaveCount(paragraphs);
    await expect(note).toContainText(" Unsaved.");
    await state(page, "pending");
    await askToLeave(); // The next key really starts from the new question's Stay.
  }
  await page.keyboard.press("Tab");
  await expect(leave).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/d/${other}`);
  await saved(page);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(new RegExp(`^${starterTitle}`));
  await page.keyboard.press("Enter");
  await saved(page);
  await expect(note).not.toContainText(" Unsaved.");
  await state(page, "idle");
});

test("a second choice made while the first still waits for its save is the one that happens", async ({ page, context }) => {
  await open(page);
  const id = address(page).slice("/d/".length);
  const [, hedge] = await keep(page, [{ markdown: "# Seed swap" }, { markdown: "# Hedge rota" }]);
  const holder = await context.newPage();
  await holder.goto("/d/00000000-0000-4000-8000-000000000000");
  await holder.evaluate(id => { void navigator.locks.request(`chiri:document:${id}`, () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); }, id);
  await caretAtEnd(seed(page));
  await page.keyboard.type(" Held.");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(/^Seed swap/);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+o");
  await page.keyboard.type("Hedge");
  await expect(marked(page)).toHaveText(/^Hedge rota/);
  await page.keyboard.press("Enter");
  await holder.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(page).toHaveURL(`/d/${hedge}`);
  await saved(page);
  await expect(control(page)).toHaveText("Hedge rota");
  // The same for two new documents: a blank one asked for first, then one named, while the save waits.
  await holder.evaluate(id => { void navigator.locks.request(`chiri:document:${id}`, () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); }, hedge);
  await caretAtEnd(editor(page).getByRole("heading", { level: 1 }));
  await page.keyboard.type(" weekly");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(marked(page)).toHaveText(copy["documents.new"]);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+o");
  await page.keyboard.type("Letter");
  await expect(slip(page).getByText(copy["documents.none"])).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await holder.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(page).not.toHaveURL(`/d/${hedge}`);
  await saved(page);
  await expect(control(page)).toHaveText("Letter");
  // A name asked for, then another document, then the same name again: the name is the latest choice and wins.
  const letter = address(page).slice("/d/".length);
  await holder.evaluate(id => { void navigator.locks.request(`chiri:document:${id}`, () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); }, letter);
  await page.keyboard.type(" Dear neighbours,");
  for (const pick of ["Rota for May", "Seed swap", "Rota for May"]) {
    await page.keyboard.press("ControlOrMeta+o");
    await page.keyboard.type(pick);
    await expect(pick === "Seed swap" ? marked(page) : slip(page).getByText(copy["documents.none"])).toBeVisible();
    if (pick !== "Seed swap") await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
  }
  await holder.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(control(page)).toHaveText("Rota for May");
  await saved(page);
  await holder.close();
});

test("leaving through the slip closes a pending suggestion and says so; it never follows the writer", async ({ page }) => {
  await open(page);
  const starter = address(page);
  await keep(page, [{ markdown: "# Seed swap\n\nWe utilize very clear words." }]);
  await improve(page);
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(/^Seed swap/);
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(starter);
  await saved(page);
  await expect(announced(page)).toHaveText([copy["announce.saved"], copy["announce.suggestionClosed"]]
    .map(text => text.replace("{title}", starterTitle)).join(" ") + ` ${copy["announce.opened"].replace("{title}", "Seed swap")}`);
  await state(page, "idle");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(new RegExp(`^${starterTitle}`));
  await expect(slip(page).getByText(copy["leave.drops"])).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(starter);
  await saved(page);
  await state(page, "idle");
  await expect(editor(page).locator("ins, del, .action-bar")).toHaveCount(0);
});

test("an untitled document is listed as Untitled document then its own first words and found by them; a name is found whatever its case and accents", async ({ page }) => {
  await open(page);
  await keep(page, [{ markdown: "Bring envelopes and a pen that works in the cold." }, { markdown: "# Café list\n\nBeans and peas." }]);
  await page.keyboard.press("ControlOrMeta+o");
  const untitled = row(page, "Bring envelopes");
  await expect(untitled).toHaveAccessibleName(/^Untitled document ?: Bring envelopes and a pen that works in the cold\./);
  await expect(untitled.getByText(copy["document.untitled"], { exact: true })).toHaveCSS("font-style", "italic");
  await page.keyboard.type("ENVELOPES");
  await expect(options(page)).toHaveText([/Bring envelopes/, copy["documents.newNamed"].replace("{title}", "ENVELOPES")]);
  await expect(marked(page)).toHaveText(/Bring envelopes/);
  // A titled document is found by its name only: its words are not what its row shows. The line that says so was there,
  // empty, before its words came, so a screen reader hears them.
  const line = slip(page).getByRole("status");
  await expect(line).toHaveText("");
  await line.evaluate(element => { (window as { line?: Element }).line = element; });
  await field(page).fill("beans");
  await expect(slip(page).getByText(copy["documents.none"])).toBeVisible();
  expect(await page.evaluate(() => { const element = (window as { line?: Element }).line!; return [element.isConnected, element.textContent]; }))
    .toEqual([true, copy["documents.none"]]);
  await expect(marked(page)).toHaveCount(0);
  await field(page).fill("CAFE");
  await expect(options(page)).toHaveText([/^Café list/, copy["documents.newNamed"].replace("{title}", "CAFE")]);
  // A name some document already has starts no new one.
  await field(page).fill("café LIST");
  await expect(options(page)).toHaveText([/^Café list/, copy["documents.new"]]);
});

for (const width of [1280, 360]) {
  test(`at ${width}px a long title is cut on one line in the masthead and in the slip, and the masthead keeps its height`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await open(page);
    const short = await page.getByRole("banner").evaluate(banner => banner.getBoundingClientRect().height);
    const title = "A very long title for the notes about the seed swap at the community garden on the first Saturday of every month";
    // The heading wraps on a phone: put the cursor after its last word by script, not by a click at its edge, and focus the
    // editor at once (Tiptap's focus command waits for the next frame, and keys typed before it would go nowhere).
    await editor(page).evaluate(el => {
      const tiptap = (el as TiptapEditorHTMLElement).editor!;
      tiptap.commands.setTextSelection(tiptap.state.doc.firstChild!.nodeSize - 1);
      tiptap.view.focus();
    });
    await page.keyboard.type(` ${title}`);
    await saved(page);
    const name = control(page).locator("span");
    expect(await name.evaluate(el => [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow])).toEqual([true, "ellipsis"]);
    expect(await page.getByRole("banner").evaluate(banner => banner.getBoundingClientRect().height)).toBe(short);
    expect(await control(page).evaluate(button => button.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true);
    await page.keyboard.press("ControlOrMeta+o");
    const here = slip(page).getByText(`${starterTitle} ${title}`, { exact: true });
    expect(await here.evaluate(el => [el.scrollWidth > el.clientWidth, el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) + 1]))
      .toEqual([true, true]);
  });
}

test("twenty documents: ten and a half rows show, the list scrolls, and the marked row is kept in view", async ({ page }) => {
  await open(page);
  await keep(page, Array.from({ length: 19 }, (_, i) => ({ markdown: `# Notes ${String(i + 1).padStart(2, "0")}` })));
  await page.keyboard.press("ControlOrMeta+o");
  await expect(options(page)).toHaveCount(20);
  const rows = list(page).locator("> div").first();
  const { visible, total } = await rows.evaluate(el => ({ visible: el.clientHeight / el.firstElementChild!.getBoundingClientRect().height, total: el.scrollHeight > el.clientHeight }));
  expect(total).toBe(true);
  expect(visible).toBeGreaterThan(10.25);
  expect(visible).toBeLessThan(10.75);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(marked(page)).toHaveText(/^Notes 19/);
  expect(await marked(page).evaluate(el => {
    const box = el.getBoundingClientRect(), frame = el.parentElement!.getBoundingClientRect();
    return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
  })).toBe(true);
  await expect(options(page).last()).toBeInViewport();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  test("a tap opens the slip docked over the page with nothing marked and no keyboard; the first key goes to the field, Tab stays inside, and a tap on the page closes it", async ({ page }) => {
    await open(page);
    await keep(page, [{ markdown: "# Seed swap" }]);
    const masthead = await page.getByRole("banner").evaluate(banner => banner.getBoundingClientRect().height);
    await control(page).tap();
    await expect(slip(page)).toBeFocused();
    // Not aria-modal: a screen reader can still reach the expanded title, which closes the dock.
    await expect(slip(page)).not.toHaveAttribute("aria-modal");
    await expect(control(page)).toHaveAttribute("aria-expanded", "true");
    await expect(marked(page)).toHaveCount(0);
    // Measured once the dock has arrived.
    expect(await slip(page).evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
      const box = el.getBoundingClientRect();
      return [box.left, box.width, Math.round(box.bottom)];
    })).toEqual([0, 360, 740]);
    await expect(slip(page).getByText(copy["key.documents"])).toBeHidden();
    expect(await page.getByRole("banner").evaluate(banner => banner.getBoundingClientRect().height)).toBe(masthead);
    await page.keyboard.press("s");
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue("s");
    await expect(marked(page)).toHaveText(/^Seed swap/);
    await page.keyboard.press("Tab");
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(field(page)).toBeFocused();
    await page.touchscreen.tap(180, 120);
    await expect(slip(page)).toHaveCount(0);
    await control(page).tap();
    await row(page, "Seed swap").tap();
    await saved(page);
    await expect(control(page)).toHaveText("Seed swap");
  });
});

test("a held shortcut opens one slip; Tab follows the slip's current width, not the width where it opened", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await page.keyboard.down("Control");
  await page.keyboard.down("o");
  await expect(field(page)).toBeFocused();
  await page.keyboard.down("o");
  await page.keyboard.up("o");
  await page.keyboard.up("Control");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.keyboard.press("Tab");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Meta+o");
  await expect(slip(page)).toHaveCount(0);
  await page.keyboard.press("Meta+o");
  await expect(field(page)).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.keyboard.press("Tab");
  await expect(slip(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy["theme.label"], exact: true })).toBeFocused();
});

test("the slip closes where things stand when the writer clicks elsewhere, tabs on, goes Back, or Ctrl/⌘ K takes focus to a bar", async ({ page }) => {
  await open(page);
  await page.keyboard.press("ControlOrMeta+o");
  await seed(page).click({ position: { x: 40, y: 8 } });
  await expect(slip(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await page.keyboard.press("Tab");
  await expect(slip(page)).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("button", { name: copy["theme.label"], exact: true })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await page.keyboard.press("Shift+Tab");
  await expect(slip(page)).toHaveCount(0);
  await expect(control(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(slip(page)).toHaveCount(0);
  await state(page, "prompting");
  await page.keyboard.press("Escape");
  await state(page, "idle");
  // The Theme menu and the slip close each other.
  const theme = page.getByRole("banner").getByRole("button", { name: copy["theme.label"], exact: true });
  await theme.click();
  await expect(page.getByRole("radio", { name: copy["theme.system"] })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await expect(field(page)).toBeFocused();
  await expect(page.getByRole("radio", { name: copy["theme.system"] })).toBeHidden();
  await theme.click();
  await expect(slip(page)).toHaveCount(0);
  await expect(page.getByRole("radio", { name: copy["theme.system"] })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(slip(page)).toBeVisible();
  await page.goBack();
  await expect(slip(page)).toHaveCount(0);
});

test("past 150 ms a slow list shows three still rows and says it is loading; a list that cannot be read says so and New document still opens one", async ({ page, context }) => {
  await open(page);
  const starter = address(page);
  const holder = await context.newPage();
  await holder.goto(starter);
  await saved(holder);
  await holder.evaluate(() => { void navigator.locks.request("chiri:documents", () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); });
  await page.reload();
  // The page is still opening its documents: once it has mounted, the key opens the slip.
  await expect(editor(page)).toHaveAttribute("data-save-state", "opening");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(field(page)).toBeFocused();
  await expect(slip(page).getByRole("status")).toHaveText(copy["documents.loading"]);
  await expect(slip(page).getByText(copy["documents.loading"])).toHaveCSS("clip-path", "inset(50%)");
  await expect(list(page).locator("[aria-busy=true] > [aria-hidden=true]")).toHaveCount(3);
  // Nothing is marked and keys wait until the list is in: Ctrl/⌘ O and a quick Enter never start a document.
  await expect(marked(page)).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await frames(page);
  await expect(slip(page)).toBeVisible();
  await expect(marked(page)).toHaveCount(0);
  await holder.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(slip(page).getByText(copy["documents.noOthers"])).toBeVisible();
  await expect(list(page).locator("[aria-busy=true]")).toHaveCount(0);
  await holder.close();
  await page.keyboard.press("Escape");
  await saved(page);
  await page.evaluate(() => { Storage.prototype.key = () => { throw new DOMException("Denied", "SecurityError"); }; });
  await page.keyboard.press("ControlOrMeta+o");
  await expect(slip(page).getByRole("status")).toHaveText(copy["documents.unreadable"]);
  await expect(slip(page).getByText(starterTitle, { exact: true })).toBeVisible();
  await expect(marked(page)).toHaveText(copy["documents.new"]);
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(starter);
  await saved(page);
  await expect(control(page)).toHaveText(copy["document.untitled"]);
});

test("a slip opened while the page is still opening its document shows no rows until it is in, so the document on screen is never offered", async ({ page, context }) => {
  await open(page);
  await keep(page, [{ markdown: "# Seed swap" }]);
  // The document waits behind another tab's lock on the pointer to the last document; the list does not.
  const holder = await context.newPage();
  await holder.goto("/d/00000000-0000-4000-8000-000000000000");
  await holder.evaluate(() => { void navigator.locks.request("chiri:current-document", () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); });
  await page.reload();
  await expect(editor(page)).toHaveAttribute("data-save-state", "opening");
  await page.keyboard.press("ControlOrMeta+o");
  await expect(field(page)).toBeFocused();
  // The list from this browser's storage is in within milliseconds; the document still is not, and so no row is offered.
  await page.waitForTimeout(500);
  await expect(editor(page)).toHaveAttribute("data-save-state", "opening");
  await expect(slip(page).getByRole("status")).toHaveText(copy["documents.loading"]);
  await expect(list(page).locator("[aria-busy=true] > [aria-hidden=true]")).toHaveCount(3);
  await expect(row(page, starterTitle)).toHaveCount(0);
  await expect(marked(page)).toHaveCount(0);
  await holder.evaluate(() => (window as unknown as { release: () => void }).release());
  await saved(page);
  await expect(row(page, "Seed swap")).toBeVisible();
  await expect(row(page, starterTitle)).toHaveCount(0);
  await expect(slip(page).getByText(starterTitle, { exact: true })).toBeVisible();
  await holder.close();
});

test("there is one blank sheet: New document returns to it from the slip and from an address with no document, and its title line writes nothing", async ({ page }) => {
  await open(page);
  const starter = address(page);
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(copy["documents.new"]);
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(starter);
  await saved(page);
  const blank = address(page), id = blank.slice("/d/".length);
  const stored = () => page.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!) as { markdown: string; revision: number }, id);
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("");
  await page.reload();
  await saved(page);
  expect(await stored()).toMatchObject({ markdown: "", revision: 0 });
  // On the blank sheet New document is where you are already.
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(new RegExp(`^${starterTitle}`));
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(slip(page)).toHaveCount(0);
  expect(address(page)).toBe(blank);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await expect(marked(page)).toHaveText(new RegExp(`^${starterTitle}`));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(starter);
  await saved(page);
  await page.goto(`/d/${randomUUID()}`);
  await page.getByRole("main").getByRole("button", { name: copy["documents.new"], exact: true }).click();
  await expect(page).toHaveURL(blank);
  await saved(page);
  expect(await documentsKept(page)).toBe(2);
  // A name opens on the line below its title and keeps every character it was given.
  await page.keyboard.press("ControlOrMeta+o");
  await page.keyboard.type("Issue #");
  await expect(slip(page).getByText(copy["documents.none"])).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(blank);
  await saved(page);
  await expect(control(page)).toHaveText("Issue #");
  await expect(page).toHaveTitle(copy["tab.title"].replace("{title}", "Issue #"));
  await page.keyboard.type("First line.");
  await saved(page);
  await page.reload();
  await saved(page);
  await expect(editor(page).getByRole("heading", { level: 1 })).toHaveText("Issue #");
  await expect(editor(page).getByRole("paragraph")).toHaveText("First line.");
});
