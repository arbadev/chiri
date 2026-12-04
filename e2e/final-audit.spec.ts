import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { themeKey, themes } from "../src/design/themes";
import { connected, mine, more, pens, roster } from "./collaboration-helpers";
import { selectText } from "./select-text";

// DSN-9: the interface improvements the final audit proposed, by its finding numbers (4, 5, 8, 13).
const starter = readFileSync(new URL("../src/content/starter.md", import.meta.url), "utf8");
const editorOf = (page: Page) => page.getByTestId("editor");
const state = (page: Page, name: string) => expect(editorOf(page)).toHaveAttribute("data-session-state", name);
const seed = (editor: Locator) => editor.getByRole("paragraph").filter({ hasText: "seed shelf by" });
const improved = "We can use the seed shelf by the kitchen door this spring. Several neighbors have left beans and peas in small paper bags. Take a handful to start a row of your own.";
const noFurther = "No further change. Your earlier suggestion is still here.";
const proof = (editor: Locator) => editor.locator("del, ins").evaluateAll(marks => marks.map(mark => `${mark.tagName}:${mark.textContent}`));

async function open(page: Page, url = "/") {
  await page.goto(url);
  const editor = editorOf(page);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

/** Ask from the keyboard: Ctrl/⌘ K at the caret, then the words and Enter as soon as the field has focus. */
async function ask(page: Page, instruction: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type(instruction);
  await page.keyboard.press("Enter");
}

test.describe("4: a refinement that brings no further change", () => {
  for (const input of ["pointer", "keys"] as const) for (const action of ["accept", "reject", "refine"] as const) {
    test(`says the earlier suggestion is still here; ${input === "keys" ? "Esc" : "a click"} goes back to it, then ${action} works at once`, async ({ page }) => {
      const editor = await open(page), paragraph = seed(editor), original = await paragraph.innerText();
      await paragraph.click({ position: { x: 4, y: 8 } });
      await ask(page, "Improve");
      await state(page, "pending");
      const earlier = await proof(editor);
      expect(earlier).toEqual(["DEL:are able to make use of", "INS:can use", "DEL:A number of", "INS:Several", "DEL: in order"]);
      const refine = page.getByTestId("refine");
      await expect(refine).toBeFocused();
      await page.keyboard.type("Improve");
      await page.keyboard.press("Enter");
      await state(page, "failed");
      await expect(page.getByTestId("failure-message")).toHaveText(noFurther);
      // Heard once: the bar's status is named by the sentence, nothing else says it, and the page's polite region is quiet.
      await expect(page.getByRole("status", { name: noFurther, exact: true })).toHaveCount(1);
      await expect(page.getByText(noFurther, { exact: true })).toHaveCount(1);
      await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
      await expect(page.getByRole("main").locator('[role="status"][aria-live="polite"]')).toHaveText("");
      expect(await proof(editor)).toEqual(earlier);
      await expect(page.getByTestId("accept")).toHaveCount(0);
      const back = page.getByRole("button", { name: "Back to suggestion", exact: true });
      await expect(back).toHaveAttribute("aria-keyshortcuts", "Escape");
      await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
      await expect(refine).toBeFocused();
      if (input === "keys") await page.keyboard.press("Escape");
      else await back.click();
      await state(page, "pending");
      await expect(editor).toBeFocused();
      expect(await proof(editor)).toEqual(earlier);
      await expect(page.getByTestId("accept")).toBeEnabled();
      await expect(page.getByRole("main").locator('[role="status"][aria-live="polite"]')).toHaveText("Suggestion ready: Demo mode: tightened the wording.");
      if (action === "accept") {
        if (input === "keys") await page.keyboard.press("ControlOrMeta+Enter");
        else await page.getByTestId("accept").click();
        await state(page, "idle");
        await expect(paragraph).toHaveText(improved);
      } else if (action === "reject") {
        if (input === "keys") await page.keyboard.press("Escape");
        else await page.getByTestId("reject").click();
        await state(page, "idle");
        await expect(paragraph).toHaveText(original);
        await expect(editor.locator("del, ins")).toHaveCount(0);
      } else {
        if (input === "keys") await page.keyboard.press("Tab");
        else await refine.click();
        await expect(refine).toBeFocused();
        const sent = page.waitForRequest(request => request.url().endsWith("/api/suggestions"));
        await page.keyboard.type("shorter");
        await page.keyboard.press("Enter");
        expect((await sent).postDataJSON()).toMatchObject({ instruction: "shorter", history: [{ instruction: "Improve", replacement: improved }] });
        await state(page, "pending");
        await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: kept the first sentence of each paragraph.");
        expect(await proof(editor)).not.toEqual(earlier);
      }
    });
  }

  test("a first request with no change keeps its words, and Dismiss still closes the bar", async ({ page }) => {
    const editor = await open(page);
    await editor.getByText("Write the variety on the bag.").click();
    await ask(page, "Improve");
    await state(page, "failed");
    await expect(page.getByTestId("failure-message")).toHaveText("No change suggested.");
    await expect(page.getByRole("button", { name: "Dismiss", exact: true })).toHaveAttribute("aria-keyshortcuts", "Escape");
    await expect(page.getByText(noFurther)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await state(page, "idle");
    await expect(editor.locator("del, ins")).toHaveCount(0);
  });
});

test("5: Ask AI says the passage is edited, focused on the selection, as the refinement then shows", async ({ page }) => {
  const editor = await open(page), promise = "Suggest an edit to this passage, focused on your selection (Ctrl/⌘ K)";
  await selectText(seed(editor), "A number of");
  const askAI = page.getByTestId("ask");
  await expect(askAI).toBeVisible();
  await expect(askAI).toHaveAttribute("title", promise);
  await page.keyboard.press("Tab");
  await expect(askAI).toBeFocused();
  await expect(askAI).toHaveAccessibleDescription(promise);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  await page.keyboard.press("Enter");
  await state(page, "pending");
  await expect(editor.getByRole("deletion")).toHaveText("A number of");
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.keyboard.type("shorter");
  await page.keyboard.press("Enter");
  // The edit reaches past the selected words, within their passage: here to the sentence's closing phrase.
  await expect(editor.getByRole("deletion")).toHaveText(["A number of", "in small paper bags"]);
});

for (const width of [1280, 360]) for (const theme of themes) {
  test(`8: paper parts a deletion from the insertion that replaces it at ${width}px in ${theme}; the copy stays clean and the controls are the Suggestion group`, async ({ browser }) => {
    const phone = width === 360;
    const context = await browser.newContext({ viewport: { width, height: phone ? 740 : 720 }, isMobile: phone, hasTouch: phone, colorScheme: theme === "system" ? "dark" : "light" });
    try {
      await context.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [themeKey, theme]);
      const page = await context.newPage(), editor = await open(page);
      const copied = () => editor.evaluate(el => {
        (el as TiptapEditorHTMLElement).editor!.commands.selectAll();
        const data = new DataTransfer();
        el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
        return data.getData("text/plain");
      });
      const before = await copied();
      expect(before).toContain("A number of neighbors");
      await selectText(seed(editor), "A number of");
      await page.getByTestId("ask").click();
      await page.getByTestId("quick-improve").click();
      await state(page, "pending");
      await expect(editor.getByRole("deletion")).toHaveText("A number of");
      await expect(editor.getByRole("insertion")).toHaveText("Several");
      const seam = await editor.evaluate(el => {
        const old = [...el.querySelectorAll("del")].find(mark => mark.textContent === "A number of")!, next = old.nextElementSibling!, range = document.createRange();
        range.selectNodeContents(old);
        const last = [...range.getClientRects()].at(-1)!;
        range.selectNodeContents(next);
        const first = range.getClientRects()[0]!, between = document.elementFromPoint((last.right + first.left) / 2, (first.top + first.bottom) / 2);
        return { next: next.tagName, sameLine: Math.abs(last.top - first.top) < 1, gap: first.left - last.right, paper: between?.tagName };
      });
      // A sliver of the paragraph's own paper, neither wash, between the old words and the new.
      expect(seam).toMatchObject({ next: "INS", sameLine: true, paper: "P" });
      expect(seam.gap).toBeCloseTo(4, 0);
      const group = page.getByRole("group", { name: "Suggestion", exact: true });
      await expect(group.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
      await expect(group.getByRole("button", { name: "Reject", exact: true })).toBeVisible();
      // The keyboard order is the bar's own: Refine, then Accept, then Reject.
      await expect(page.getByTestId("refine")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("accept")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("reject")).toBeFocused();
      expect(await copied()).toBe(before);
    } finally { await context.close(); }
  });
}

for (const width of [1280, 360]) {
  test(`13: a long name is cut as it is entered, and two writers at one letter read as one flag and +1 at ${width}px`, async ({ browser, baseURL }) => {
    const id = randomUUID(), url = `${baseURL}/d/${id}`, phone = width === 360, long = "Alexandria Winterfield", kept = "Alexandria Winte";
    const watching = await browser.newContext({ viewport: { width, height: phone ? 740 : 720 }, isMobile: phone, hasTouch: phone });
    const pasting = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] }), typing = await browser.newContext();
    try {
      await watching.addInitScript(({ id, markdown }) => {
        const key = `chiri:document:${id}`;
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ id, markdown, revision: 0 }));
      }, { id, markdown: starter });
      const a = await watching.newPage();
      await open(a, url); await connected(a);
      const b = await pasting.newPage(), c = await typing.newPage();
      for (const page of [b, c]) { await page.goto(url); await connected(page); }
      // The first key after opening the slip is the field's; it holds what will be kept as soon as it is entered.
      const name = async (page: Page, enter: () => Promise<void>) => {
        await mine(page).click();
        const field = page.getByRole("dialog", { name: "Your name" }).getByRole("textbox", { name: "Your name" });
        await expect(field).toBeFocused();
        await enter();
        await expect(field).toHaveValue(kept);
        await page.keyboard.press("Enter");
        await expect(field).toBeHidden();
      };
      await name(b, async () => {
        await b.evaluate(text => navigator.clipboard.writeText(text), long);
        await b.keyboard.press("ControlOrMeta+v");
      });
      await name(c, () => c.keyboard.type(long));
      await expect(roster(a).locator("li[data-other] bdi")).toHaveText([`${kept} (1)`, `${kept} (2)`]);
      // Both select the first letter of the seed paragraph.
      for (const page of [b, c]) {
        await seed(editorOf(page)).click({ position: { x: 2, y: 8 } });
        await page.keyboard.press("Shift+ArrowRight");
      }
      const flags = () => editorOf(a).locator(".writer-caret").evaluateAll(carets => carets.map(caret => {
        const flag = caret.firstElementChild!, box = caret.getBoundingClientRect();
        return { spot: [Math.round(box.left), Math.round(box.top)].join(","), text: getComputedStyle(flag, "::after").content, shown: getComputedStyle(flag).visibility === "visible" };
      }));
      await expect.poll(async () => (await flags()).map(flag => flag.text)).toEqual(expect.arrayContaining([expect.stringMatching(/ \+1"$/)]));
      const both = await flags();
      expect(both).toHaveLength(2);
      expect(both[0]!.spot).toBe(both[1]!.spot); // One spot.
      // Never two flags there: one, with the other writer counted, and that one shows when the place is pointed at.
      expect(both.filter(flag => flag.shown).length).toBeLessThanOrEqual(1);
      const [x, y] = both[0]!.spot.split(",").map(Number) as [number, number];
      await a.mouse.move(x + 1, y + 6);
      await expect.poll(async () => (await flags()).filter(flag => flag.shown).map(flag => flag.text)).toEqual([expect.stringMatching(new RegExp(`^"${kept} \\([12]\\) \\+1"$`))]);
      // Every name is still in the header.
      await expect(roster(a).locator("li[data-other] bdi")).toHaveText([`${kept} (1)`, `${kept} (2)`]);
      if (phone) await expect(more(a)).toHaveText("+1");
      else await expect(pens(a)).toHaveCount(2);
    } finally { await watching.close(); await pasting.close(); await typing.close(); }
  });
}
