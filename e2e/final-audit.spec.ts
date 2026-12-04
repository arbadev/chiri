import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { themeKey, themes } from "../src/design/themes";
import { connected, mine, more, pens, roster } from "./collaboration-helpers";
import { selectText } from "./select-text";

// DSN-9: the interface improvements the final audit proposed, by its finding numbers (4, 5, 8, 11, 13).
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

test("11: the starter's first lines say how to ask, and both ways they name work from the keyboard", async ({ page }) => {
  const editor = await open(page);
  await expect(editor.locator(":scope > p").first()).toHaveText("Select A number of below and choose Ask AI, then Improve. Or press Ctrl/⌘ K in any paragraph and type / for the commands.");
  // Select the words it names in the paragraph below it, then Ask AI, then Improve.
  await selectText(seed(editor), "A number of");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("ask")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("quick-improve")).toBeFocused();
  await page.keyboard.press("Enter");
  await state(page, "pending");
  await expect(editor.getByRole("deletion")).toHaveText("A number of");
  await expect(editor.getByRole("insertion")).toHaveText("Several");
  await page.keyboard.press("Escape");
  await state(page, "idle");
  // Or Ctrl/⌘ K in a paragraph, and "/" for the commands: Enter runs the first, Improve.
  await seed(editor).click({ position: { x: 4, y: 8 } });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("/");
  await expect(page.getByRole("listbox", { name: "Commands" }).getByRole("option").first()).toHaveText(/^Improve/);
  await page.keyboard.press("Enter");
  await state(page, "pending");
  await expect(editor.getByRole("deletion")).toHaveText(["are able to make use of", "A number of", "in order"]);
  await page.keyboard.press("Escape");
  await state(page, "idle");
  // Asked inside the lead itself: the named words alone get the demo's plain "no suggestion"; the whole lead gets the demo's
  // usual tightening of "A number of", which the writer sees as a proposal and can reject.
  const lead = editor.locator(":scope > p").first(), reason = page.locator("#suggestion-reason");
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    let from = -1;
    tiptap.state.doc.descendants((node, pos) => { if (from < 0 && node.isText && node.text === "A number of") from = pos; });
    tiptap.commands.setTextSelection({ from, to: from + "A number of".length });
    tiptap.view.focus();
  });
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("ask")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("quick-improve")).toBeFocused();
  await page.keyboard.press("Enter");
  await state(page, "failed");
  await expect(page.getByTestId("failure-message")).toHaveText("No change suggested.");
  await expect(reason).toHaveText("Demo mode has no suggestion for this text; an API key enables real suggestions.");
  await page.keyboard.press("Escape");
  await state(page, "idle");
  await lead.click({ position: { x: 4, y: 8 } });
  await ask(page, "Improve");
  await state(page, "pending");
  await expect(lead.getByRole("deletion")).toHaveText("A number of");
  await expect(lead.getByRole("insertion")).toHaveText("Several");
  await expect(reason).toHaveText("Demo mode: tightened the wording.");
  await page.keyboard.press("Escape");
  await state(page, "idle");
  await expect(lead).toHaveText("Select A number of below and choose Ask AI, then Improve. Or press Ctrl/⌘ K in any paragraph and type / for the commands.");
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

/** Hold the next request: release(true) lets it through, release(false) drops it. */
async function hold(page: Page) {
  let release!: (deliver: boolean) => void;
  const held = new Promise<boolean>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { if (await held) await route.continue(); else await route.abort(); }, { times: 1 });
  return release;
}
/** Answer the next request with its passage changed, for what the demo cannot write (formatted struck words, added words). */
const reply = (page: Page, change: (original: string) => string) => page.route("**/api/suggestions", async route => {
  const { documentId, baseRevision, markdown, target, instruction, history } = route.request().postDataJSON();
  const original = markdown.slice(target.from, target.to);
  await route.fulfill({ json: { suggestion: { id: "scripted", documentId, baseRevision, target, original, replacement: change(original), rationale: "Scripted reply.", instruction, history } } });
}, { times: 1 });
/** The new words `added` and the box just before them: the struck words, or whatever wraps them (a code span's padding included). */
const seam = (editor: Locator, added: string) => editor.evaluate((el, added) => {
  const ins = [...el.querySelectorAll("ins")].find(mark => mark.textContent === added)!, before = ins.previousElementSibling!;
  const last = [...before.getClientRects()].at(-1)!, first = ins.getClientRects()[0]!;
  return { struck: before.matches("del") || !!before.querySelector("del"), sameLine: first.top < last.bottom && first.bottom > last.top,
    gap: Math.round((first.left - last.right) * 100) / 100, left: first.left };
}, added);
async function openDraft(page: Page, markdown: string) {
  const editor = await open(page);
  await editor.evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }), markdown);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

for (const width of [1280, 360]) {
  test(`8: the sliver and the new words' place hold while refining, on the reply and out of date at ${width}px; plain deletions get none`, async ({ browser }) => {
    const phone = width === 360, context = await browser.newContext({ viewport: { width, height: phone ? 740 : 720 }, isMobile: phone, hasTouch: phone });
    try {
      const page = await context.newPage(), editor = await open(page), paragraph = seed(editor);
      await selectText(paragraph, "A number of");
      await page.getByTestId("ask").click();
      await page.getByTestId("quick-improve").click();
      await state(page, "pending");
      const pending = await seam(editor, "Several");
      expect(pending).toMatchObject({ struck: true, sameLine: true, gap: 4 });
      const release = await hold(page);
      await expect(page.getByTestId("refine")).toBeFocused();
      await page.keyboard.type("shorter");
      await page.keyboard.press("Enter");
      await state(page, "generating");
      await expect(paragraph.locator("mark del")).not.toHaveCount(0); // The target's wash now wraps the struck words.
      expect(await seam(editor, "Several")).toEqual(pending);
      release(true);
      await expect(editor.getByRole("deletion")).toHaveText(["A number of", "in small paper bags"]);
      await state(page, "pending");
      expect(await seam(editor, "Several")).toEqual(pending);
      // Struck words with nothing inserted after them keep their neighbours where they were.
      expect(await paragraph.evaluate(el => {
        const del = [...el.querySelectorAll("del")].find(mark => mark.textContent!.trim() === "in small paper bags")!, range = document.createRange();
        range.selectNodeContents(del);
        const last = [...range.getClientRects()].at(-1)!;
        range.setStart(del.nextSibling!, 0); range.setEnd(del.nextSibling!, 1);
        return { next: range.toString(), gap: Math.round((range.getBoundingClientRect().left - last.right) * 100) / 100 };
      })).toEqual({ next: ".", gap: 0 });
      // Out of date: an edit at the passage's end, away from the changed line (a click there can land under the phone dock).
      await editor.evaluate(el => {
        const tiptap = (el as TiptapEditorHTMLElement).editor!;
        let end = -1;
        tiptap.state.doc.descendants((node, pos) => { if (end < 0 && node.type.name === "paragraph" && node.textContent.includes("seed shelf by")) end = pos + node.nodeSize - 1; });
        tiptap.view.dispatch(tiptap.state.tr.insertText(" More.", end));
      });
      await state(page, "stale");
      expect(await seam(editor, "Several")).toEqual(pending);
    } finally { await context.close(); }
  });
}

test("8: a co-writer's selection over the struck words leaves the sliver and the new words where they were", async ({ page, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, other = await browser.newContext();
  try {
    await page.context().addInitScript(({ id, markdown }) => {
      const key = `chiri:document:${id}`;
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ id, markdown, revision: 0 }));
    }, { id, markdown: starter });
    const editor = await open(page, url);
    await connected(page);
    const b = await other.newPage();
    await b.goto(url); await connected(b);
    await selectText(seed(editor), "A number of");
    await page.getByTestId("ask").click();
    await page.getByTestId("quick-improve").click();
    await state(page, "pending");
    const pending = await seam(editor, "Several");
    expect(pending).toMatchObject({ struck: true, sameLine: true, gap: 4 });
    await editorOf(b).evaluate(el => {
      const tiptap = (el as TiptapEditorHTMLElement).editor!;
      let from = -1;
      tiptap.state.doc.descendants((node, pos) => { if (from < 0 && node.isText && node.text!.includes("number of neighbors")) from = pos + node.text!.indexOf("number of neighbors"); });
      tiptap.commands.setTextSelection({ from, to: from + "number of neighbors".length });
      tiptap.view.focus();
    });
    await expect(seed(editor).locator(".writer-selection").first()).toBeAttached();
    expect(await seed(editor).locator(".writer-selection").allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining("of")]));
    expect(await seam(editor, "Several")).toEqual(pending);
  } finally { await other.close(); }
});

for (const [kind, struck] of [["bold", "**A number of**"], ["italic", "*A number of*"], ["code", "`A number of`"], ["link", "[A number of](https://example.com/seeds)"]] as const) {
  test(`8: struck words in ${kind} keep the sliver before the new words, also while a refinement is held`, async ({ page }) => {
    const editor = await openDraft(page, `# Seeds\n\nWe met at noon. ${struck} neighbors brought seeds.`);
    await editor.getByRole("paragraph").first().click({ position: { x: 4, y: 8 } });
    await reply(page, original => original.replace(struck, "Several"));
    await ask(page, "Improve");
    await state(page, "pending");
    await expect(editor.getByRole("deletion")).toHaveText("A number of");
    const pending = await seam(editor, "Several");
    expect(pending).toMatchObject({ struck: true, sameLine: true, gap: 4 });
    const release = await hold(page);
    await page.keyboard.type("shorter");
    await page.keyboard.press("Enter");
    await state(page, "generating");
    expect(await seam(editor, "Several")).toEqual(pending);
    release(false);
    await state(page, "failed");
    expect(await seam(editor, "Several")).toEqual(pending);
  });
}

test("8: words inserted with nothing struck before them get no sliver", async ({ page }) => {
  const editor = await openDraft(page, "# Seeds\n\nWe met at noon. Bring envelopes and a pencil.");
  await editor.getByRole("paragraph").first().click({ position: { x: 4, y: 8 } });
  await reply(page, original => original.replace("Bring envelopes", "Bring paper envelopes"));
  await ask(page, "Improve");
  await state(page, "pending");
  await expect(editor.getByRole("deletion")).toHaveCount(0);
  const added = editor.getByRole("insertion");
  await expect(added).toHaveText(/^\s*paper\s*$/);
  await expect(added).toHaveCSS("margin-inline-start", "0px");
});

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
      // From here on, every change to A's flags: the ones showing, by spot and words.
      await editorOf(a).evaluate(el => {
        const seen: string[][] = [];
        Object.assign(window, { seen });
        new MutationObserver(() => seen.push([...el.querySelectorAll(".writer-caret")].flatMap(caret => {
          const flag = caret.firstElementChild!, box = caret.getBoundingClientRect();
          return getComputedStyle(flag).visibility === "visible" ? [`${Math.round(box.left)},${Math.round(box.top)} ${getComputedStyle(flag, "::after").content}`] : [];
        }))).observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-active", "data-pointed", "data-joins", "data-more"] });
      });
      const seen = () => a.evaluate(() => (window as unknown as { seen: string[][] }).seen);
      const shown = () => editorOf(a).locator(".writer-flag").evaluateAll(flags => flags.filter(flag => getComputedStyle(flag).visibility === "visible").map(flag => getComputedStyle(flag, "::after").content));
      const counted = new RegExp(`^"${kept} \\([12]\\) \\+1"$`);
      // Both select the first letter of the seed paragraph. Each in turn comes back to it from the second letter once every
      // flag has rested. The writer later in page order then finds the other's caret untouched, so the one flag at that
      // letter shows only if the arrival is handed to the flag that counts it.
      const letters = async (page: Page, count: number) => {
        await seed(editorOf(page)).click({ position: { x: 2, y: 8 } });
        for (let i = 0; i < count; i++) await page.keyboard.press("Shift+ArrowRight");
      };
      await letters(b, 1);
      await letters(c, 2);
      for (const arriving of [c, b]) {
        await expect.poll(shown).toEqual([]);
        const from = (await seen()).length;
        await arriving.keyboard.press("Shift+ArrowLeft");
        await expect.poll(async () => (await seen()).slice(from).some(now => now.length === 1 && counted.test(now[0]!.split(" ").slice(1).join(" ")))).toBe(true);
        if (arriving === c) await b.keyboard.press("Shift+ArrowRight"); // B steps to the second letter to come back in its turn.
      }
      // Never two flags showing at one spot.
      for (const now of await seen()) expect(new Set(now.map(entry => entry.split(" ")[0])).size).toBe(now.length);
      const carets = await editorOf(a).locator(".writer-caret").evaluateAll(all => all.map(caret => {
        const box = caret.getBoundingClientRect();
        return { x: box.left, y: box.top, folded: caret.hasAttribute("data-joins"), writer: caret.getAttribute("data-writer")! };
      }));
      expect(carets).toHaveLength(2);
      expect([carets[0]!.x, carets[0]!.y]).toEqual([carets[1]!.x, carets[1]!.y]); // One spot.
      // Pointing at the spot shows the one flag, as long as the pointer stays.
      await expect.poll(shown).toEqual([]);
      await a.mouse.move(carets[0]!.x + 1, carets[0]!.y + 6);
      await expect.poll(shown).toEqual([expect.stringMatching(counted)]);
      await a.mouse.move(0, 0);
      await expect.poll(shown).toEqual([]);
      // Going to the writer whose flag is folded into the other's shows the one flag too.
      const folded = carets.find(caret => caret.folded)!.writer, go = roster(a).getByRole("button", { name: `Go to ${folded}`, exact: true });
      if (await go.isVisible()) await go.click();
      else {
        await more(a).click();
        await a.getByRole("dialog", { name: "Writers here" }).getByRole("button", { name: `Go to ${folded}`, exact: true }).click();
      }
      await expect.poll(shown).toEqual([expect.stringMatching(counted)]);
      // The same from a suggestion's Refine field with keys only: focus goes back to the field, where no redraw follows.
      await expect.poll(shown).toEqual([]);
      await seed(editorOf(a)).click({ position: { x: 120, y: 8 } });
      await a.mouse.move(0, 0);
      await ask(a, "Improve");
      await state(a, "pending");
      const refine = a.getByTestId("refine"), list = a.getByRole("dialog", { name: "Writers here" });
      await expect(refine).toBeFocused();
      const target = await go.isVisible() ? go : more(a);
      for (let tab = 0; tab < 24 && !await target.evaluate(el => el === document.activeElement); tab++) await a.keyboard.press("Tab");
      await expect(target).toBeFocused();
      await a.keyboard.press("Enter");
      if (target !== go) {
        const inList = list.getByRole("button", { name: `Go to ${folded}`, exact: true });
        for (let tab = 0; tab < 3 && !await inList.evaluate(el => el === document.activeElement); tab++) await a.keyboard.press("Tab");
        await expect(inList).toBeFocused();
        await a.keyboard.press("Enter");
      }
      await expect(refine).toBeFocused();
      await expect.poll(shown).toEqual([expect.stringMatching(counted)]);
      // Every name is still in the header.
      await expect(roster(a).locator("li[data-other] bdi")).toHaveText([`${kept} (1)`, `${kept} (2)`]);
      if (phone) await expect(more(a)).toHaveText("+1");
      else await expect(pens(a)).toHaveCount(2);
    } finally { await watching.close(); await pasting.close(); await typing.close(); }
  });
}
