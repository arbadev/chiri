import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { MAX_INSTRUCTION_LENGTH } from "../src/domain/limits";

async function openDocument(page: Page, markdown: string) {
  await page.addInitScript(markdown => {
    if (localStorage.getItem("chiri:current-document")) return;
    const id = crypto.randomUUID();
    localStorage.setItem("chiri:current-document", id);
    localStorage.setItem(`chiri:document:${id}`, JSON.stringify({ id, revision: 0, markdown }));
  }, markdown);
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

const lineMeasure = (block: Locator) => block.evaluate(el => ({
  full: el.getBoundingClientRect().width === el.parentElement!.getBoundingClientRect().width,
  cue: getComputedStyle(el).borderBottomStyle === "dashed",
}));

for (const [place, markdown, tag] of [
  ["a lone paragraph", "This is the first line.", "p"],
  ["a lone title", "# Notes", "h1"],
  ["the paragraph after a title", "# Notes\n\nThis is the first line.", "p"],
] as const) {
  test(`Shift+Enter keeps the measure of ${place}`, async ({ page }) => {
    const editor = await openDocument(page, markdown), line = editor.locator(`:scope > ${tag}`);
    await line.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+Enter");
    const soft = line.locator("br:not(.ProseMirror-trailingBreak)");
    await expect(soft).toHaveCount(1);
    expect(await lineMeasure(line)).toEqual({ full: true, cue: false });
    await page.keyboard.type("This is the second line.");
    await expect(line).toContainText("This is the second line.");
    await expect(soft).toHaveCount(1);
    expect(await lineMeasure(line)).toEqual({ full: true, cue: false });
  });
}

test("the starter dash is for an empty block, not a line with only a soft break", async ({ page }) => {
  const editor = await openDocument(page, "# Notes\n\n&nbsp;"), line = editor.locator(":scope > p");
  expect(await lineMeasure(line)).toEqual({ full: false, cue: true });
  await line.click();
  await page.keyboard.press("Shift+Enter");
  expect(await lineMeasure(line)).toEqual({ full: true, cue: false });
  await page.keyboard.press("Backspace");
  await expect(line).toBeEmpty();
  expect(await lineMeasure(line)).toEqual({ full: false, cue: true });
});

test("Ask floats only for a selection; the shortcut also works at the cursor", async ({ page }) => {
  const editor = await openDocument(page, "# Notes\n\nWe utilize clear words.");
  const ask = page.getByTestId("ask"), prompt = page.getByTestId("prompt");
  await editor.getByText("Notes").dblclick();
  await expect(ask).toBeVisible();
  await editor.press("ArrowRight");
  await expect(ask).toBeHidden();
  await editor.getByText("Notes").dblclick();
  await editor.press("ControlOrMeta+k");
  await expect(prompt).toBeFocused();
  await prompt.press("Escape");
  await editor.getByText("We utilize clear words.").click();
  await expect(ask).toBeHidden();
  await editor.press("ControlOrMeta+k");
  await expect(prompt).toBeFocused();
  const limit = "x".repeat(MAX_INSTRUCTION_LENGTH);
  await page.keyboard.insertText(limit + "x");
  await expect(prompt).toHaveValue(limit + "x");
  await expect(prompt).toHaveAccessibleDescription("1 character over the 500-character limit.");
  const improve = page.getByTestId("quick-improve");
  await expect(improve).toBeDisabled();
  await page.keyboard.press("Backspace");
  await expect(prompt).toHaveValue(limit);
  await improve.click();
  const refine = page.getByTestId("refine");
  await expect(refine).toBeFocused();
  await page.keyboard.insertText(limit + "x");
  await expect(refine).toHaveValue(limit + "x");
  await expect(refine).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Backspace");
  await expect(refine).toHaveValue(limit);
});

test("the selected Ask survives Cancel and Reject in development Strict Mode", async ({ page }) => {
  const editor = await openDocument(page, "We utilize very clear words.");
  const ask = page.getByTestId("ask");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  for (const close of ["cancel", "reject"]) {
    await ask.click();
    await expect(ask).toBeHidden();
    if (close === "reject") await page.getByTestId("quick-improve").click();
    await page.getByTestId(close).click();
    // Tiptap removes an unregistered React menu one frame later.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(ask).toBeVisible();
    expect(await editor.evaluate(el => !(el as TiptapEditorHTMLElement).editor!.state.selection.empty)).toBe(true);
  }
});

test("the floating button names its action and its shortcut, and draws no mark", async ({ page }) => {
  const editor = await openDocument(page, "We utilize very clear words.");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  const ask = page.getByRole("button", { name: "Ask AI", exact: true });
  await expect(ask).toBeVisible();
  await expect(ask).toHaveAttribute("title", "Suggest an edit to this passage, focused on your selection (Ctrl/⌘ K)");
  await expect(ask).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");
  await expect(ask.locator("kbd")).toHaveText("Ctrl/⌘ K");
  await expect(ask.locator("kbd")).toBeVisible();
  expect(await ask.evaluate(el => ["::before", "::after"].map(p => getComputedStyle(el, p).content))).toEqual(["none", "none"]);
});

/** Select from `start` to the end of `end` (or of the block) in the first block that holds `start`, as the editor's own selection. */
const selectRun = (editor: Locator, start: string, end?: string) => editor.evaluate((el, { start, end }) => {
  const tiptap = (el as TiptapEditorHTMLElement).editor!;
  let range: { from: number; to: number } | undefined;
  tiptap.state.doc.descendants((node, pos) => {
    if (range || !node.isTextblock) return !range;
    const text = node.textContent, at = text.indexOf(start);
    if (at >= 0) range = { from: pos + 1 + at, to: pos + 1 + (end ? text.indexOf(end, at) + end.length : text.length) };
    return false;
  });
  tiptap.chain().focus(null, { scrollIntoView: false }).setTextSelection(range!).run();
}, { start, end });

/** Where Ask AI sits: the document's characters under it, those of them selected, and whether its middle is itself. */
const askPlacement = (page: Page) => page.getByTestId("ask").evaluate(button => {
  const box = button.getBoundingClientRect(), selection = getSelection()!.getRangeAt(0), range = document.createRange();
  const walker = document.createTreeWalker(document.querySelector('[data-testid="editor"]')!, NodeFilter.SHOW_TEXT);
  let covered = "", selected = "";
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    for (let i = 0; i < text.length; i++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      if (/\s/.test(text.data[i]!) || ![...range.getClientRects()].some(r => r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom)) continue;
      covered += text.data[i];
      if (selection.isPointInRange(text, i) && selection.isPointInRange(text, i + 1)) selected += text.data[i];
    }
  }
  const line = selection.getClientRects()[0]!, sheet = document.querySelector("main")!.getBoundingClientRect();
  const text = document.querySelector('[data-testid="editor"]')!.getBoundingClientRect(), style = getComputedStyle(button);
  const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
  return {
    covered, selected, reachable: button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
    inMargin: box.left - ring > text.right && box.right + ring < sheet.right - 1,
    level: Math.abs((box.top + box.bottom) / 2 - (line.top + line.bottom) / 2) <= 1,
    above: box.bottom <= selection.getBoundingClientRect().top,
    below: box.top >= selection.getBoundingClientRect().bottom,
  };
});

for (const width of [1280, 1512, 1728]) {
  test(`at ${width}px Ask AI floats inside the sheet margin, level with the first selected line, over none of the text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const editor = page.getByTestId("editor"), ask = page.getByTestId("ask");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    // The owner's selection, README step 3's words, words in the heading and in a list, and a selection that starts a line.
    for (const [start, end] of [[". Or press"], ["A number of neighbors", "of"], ["spare seeds", "seeds"], ["variety on the bag", "bag"], ["We are able"]] as const) {
      await selectRun(editor, start, end);
      await expect(ask).toBeVisible();
      await expect.poll(() => askPlacement(page)).toMatchObject({ covered: "", inMargin: true, level: true, reachable: true });
    }
    await expect(ask.locator("kbd")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(ask).toBeFocused();
    await expect(ask).toHaveCSS("outline-width", "2px");
    await expect.poll(() => askPlacement(page)).toMatchObject({ inMargin: true });
  });
}

test("Ask AI keeps the margin on resize even when only its label can fit", async ({ page }) => {
  const setWidth = (width: number) => page.setViewportSize({ width, height: 800 });
  await setWidth(820);
  await page.goto("/");
  const editor = page.getByTestId("editor"), ask = page.getByRole("button", { name: "Ask AI", exact: true });
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await selectRun(editor, "A number of neighbors", "of");
  await expect(ask).toBeVisible();
  for (const [width, placement] of [[820, "label"], [1024, "full"], [820, "label"], [740, "above"], [820, "label"]] as const) {
    await setWidth(width);
    await expect.poll(() => askPlacement(page)).toMatchObject({
      reachable: true, ...(placement === "above" ? { selected: "", inMargin: false, above: true } : { covered: "", inMargin: true, level: true }),
    });
    if (placement === "label") {
      await expect(ask.locator("kbd")).toBeHidden();
      await expect(ask).toHaveAccessibleDescription("Suggest an edit to this passage, focused on your selection (Ctrl/⌘ K)");
    } else await expect(ask.locator("kbd")).toBeVisible();
  }
  await page.keyboard.press("Tab");
  await expect(ask).toBeFocused();
  await expect.poll(() => askPlacement(page)).toMatchObject({ inMargin: true });
});

test("the Ask AI focus ring stays visible by a line near the masthead or the bottom of the window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  const editor = await openDocument(page, Array(24).fill("An ordinary paragraph.").join("\n\n"));
  const ask = page.getByTestId("ask"), line = editor.locator(":scope > p").nth(12);
  await line.scrollIntoViewIfNeeded();
  await line.evaluate(el => {
    const tiptap = (el.closest('[data-testid="editor"]') as TiptapEditorHTMLElement).editor!, from = tiptap.view.posAtDOM(el.firstChild!, 0);
    tiptap.chain().focus(null, { scrollIntoView: false }).setTextSelection({ from, to: from + 6 }).run();
  });
  await expect(ask).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(ask).toBeFocused();
  for (const edge of ["top", "bottom"]) {
    await line.evaluate((el, edge) => {
      const line = el.getBoundingClientRect();
      const target = edge === "top" ? document.querySelector("header")!.getBoundingClientRect().bottom + 1 : innerHeight - line.height - 1;
      scrollBy(0, line.top - target);
    }, edge);
    await expect.poll(() => ask.evaluate(button => {
      const style = getComputedStyle(button), ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const box = button.getBoundingClientRect();
      return box.top - ring > document.querySelector("header")!.getBoundingClientRect().bottom && box.bottom + ring < innerHeight;
    })).toBe(true);
    await expect.poll(() => askPlacement(page)).toMatchObject({ inMargin: true, covered: "", reachable: true });
  }
});

test("with text selected, one Tab reaches Ask AI, also after the menu's plugin registers again", async ({ page }) => {
  const editor = await openDocument(page, "We utilize very clear words.\n\nA second paragraph.");
  const ask = page.getByRole("button", { name: "Ask AI", exact: true });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(ask).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(ask).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
  await expect(ask).toBeVisible();
  // Registering any plugin rebuilds every plugin view, and the menu's view makes its wrapper a tab stop again.
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    const Plugin = tiptap.state.plugins[0]!.constructor as new (spec: object) => Parameters<typeof tiptap.registerPlugin>[0];
    tiptap.registerPlugin(new Plugin({}));
  });
  await expect(ask).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(ask).toBeFocused();
});

test("page shortcuts dismiss, focus the bar and accept even after clicking the header", async ({ page }) => {
  const editor = await openDocument(page, "We utilize very clear words.");
  const title = page.getByRole("banner").getByText("Chiri", { exact: true }), prompt = page.getByTestId("prompt");
  await editor.press("ControlOrMeta+k");
  await title.click();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await editor.press("ControlOrMeta+k");
  const ask = page.getByRole("button", { name: "Ask", exact: true });
  await expect(ask).toBeDisabled();
  await prompt.fill("  ");
  await expect(ask).toBeDisabled();
  await prompt.fill("Improve");
  await expect(ask).toBeEnabled();
  await ask.click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await title.click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("refine")).toBeFocused();
  await title.click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveText("We use clear words.");
});

test("asking on an empty document explains why without sending a request", async ({ page }) => {
  const editor = await openDocument(page, "");
  const sent: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.url()); });
  await editor.press("ControlOrMeta+k");
  await expect(page.getByRole("status").filter({ hasText: "Nothing to edit here. Put the cursor in some text, or select a few words." })).toBeVisible();
  await editor.press("a");
  await expect(page.getByText("Nothing to edit here. Put the cursor in some text, or select a few words.")).toBeHidden();
  expect(sent).toEqual([]);
});

test("asking on an empty last paragraph offers an idea field without losing the caret on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const editor = await openDocument(page, Array(80).fill("An ordinary paragraph.").join("\n\n"));
  const sent: string[] = [];
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) sent.push(req.url()); });
  await editor.locator("p").last().click();
  await editor.press("End");
  await editor.press("Enter");
  const badge = page.getByRole("banner").getByText("Demo mode");
  const badgeHeight = await badge.evaluate(el => el.getBoundingClientRect().height);
  await editor.press("ControlOrMeta+k");
  const idea = page.getByRole("combobox", { name: copy["ask.idea"] });
  await expect(idea).toBeInViewport({ ratio: 1 });
  await expect(idea).toBeFocused();
  await expect(editor.locator("mark")).toBeInViewport();
  expect(await badge.evaluate(el => el.getBoundingClientRect().height)).toBe(badgeHeight);
  await idea.press("Escape");
  await expect(editor.locator("p").last()).toBeInViewport();
  await expect(editor).toBeFocused();
  // An empty heading is still structural, not a paragraph to fill; keep its notice in view on a phone.
  await page.keyboard.type("# ");
  await expect(editor.locator(":scope > h1").last()).toHaveText("");
  await editor.press("ControlOrMeta+k");
  const notice = page.getByRole("status").filter({ hasText: "Nothing to edit here. Put the cursor in some text, or select a few words." });
  await expect(notice).toBeInViewport({ ratio: 1 });
  expect(sent).toEqual([]);
  await editor.locator("p").nth(79).dblclick();
  await expect(notice).toBeHidden();
  await expect(page.getByTestId("ask")).toBeVisible();
});

const emptyIdea = (page: Page) => page.getByRole("combobox", { name: copy["ask.idea"] });

const blankAskPlacement = (editor: Locator) => editor.evaluate(el => {
  const { state, view } = (el as TiptapEditorHTMLElement).editor!, { $from, empty } = state.selection;
  const line = view.coordsAtPos($from.pos), text = el.getBoundingClientRect(), sheet = el.closest("main")!.getBoundingClientRect();
  const button = document.querySelector('[data-testid="ask"]')?.getBoundingClientRect();
  return {
    blank: empty && $from.depth === 1 && $from.parent.type.name === "paragraph" && !$from.parent.content.size,
    inMargin: !!button && button.left > text.right + 5 && button.right + 5 < sheet.right,
    level: !!button && Math.abs((button.top + button.bottom - line.top - line.bottom) / 2) <= 1,
    above: !!button && button.bottom < line.top,
    below: !!button && button.top > line.bottom,
  };
});

test("Ask appears beside a new last line; Tab then Enter opens the idea", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, "# Notes\n\n- Beans.");
  const ask = page.getByRole("button", { name: "Ask AI", exact: true });
  await editor.getByRole("listitem").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(ask).toBeVisible();
  await expect.poll(() => blankAskPlacement(editor)).toMatchObject({ blank: true, inMargin: true, level: true });
  await expect(ask.locator("kbd")).toBeVisible();
  await expect(ask.locator("kbd")).toHaveText("Ctrl/⌘ K");
  await page.keyboard.press("Tab");
  await expect(ask).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(emptyIdea(page)).toBeFocused();
  await expect(ask).toBeHidden();
  await expect(editor.locator(":scope > mark > p")).toBeVisible();
});

test("clicking a blank between paragraphs, then clicking Ask, opens the idea on that line", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 800 });
  const editor = await openDocument(page, "# Notes\n\nBefore.\n\n&nbsp;\n\nAfter.");
  const blank = editor.locator(":scope > p").nth(1), ask = page.getByTestId("ask");
  const layout = () => blank.evaluate(el => ({
    line: el.getBoundingClientRect().toJSON(), sheet: el.closest("main")!.getBoundingClientRect().toJSON(),
    scrollX, scrollY, scrollHeight: document.documentElement.scrollHeight,
  }));
  const before = await layout();
  await blank.click();
  await expect(ask).toBeVisible();
  await expect.poll(() => blankAskPlacement(editor)).toMatchObject({ blank: true, inMargin: true, level: true });
  expect(await layout()).toEqual(before);
  await expect(ask.locator("kbd")).toBeHidden();
  await expect(ask).toHaveAccessibleDescription("What to write? / for commands (Ctrl/⌘ K)");
  await ask.click();
  await expect(emptyIdea(page)).toBeFocused();
  await expect(editor.locator(":scope > p:first-of-type + mark > p")).toBeVisible();
  await expect(ask).toBeHidden();
});

test("Enter then typing 150ms later never shows Ask; typing also dismisses an already visible Ask", async ({ page }) => {
  const time = new Date("2026-12-01T00:00:00Z");
  await page.clock.install({ time });
  const editor = await openDocument(page, "A line.");
  const ask = page.getByTestId("ask");
  await editor.locator("p").click();
  await page.keyboard.press("End");
  await page.clock.pauseAt(new Date(time.getTime() + 60_000));
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-testid="ask"]')) {
        document.body.dataset.askAppeared = "true";
        observer.disconnect();
      }
    });
    observer.observe(document.querySelector("main")!, { childList: true, subtree: true });
  });
  await page.keyboard.press("Enter");
  await page.clock.runFor(150);
  await page.keyboard.press("x");
  await page.clock.runFor(250);
  await expect(editor.locator(":scope > p").last()).toHaveText("x");
  expect(await page.locator("body").getAttribute("data-ask-appeared")).toBeNull();
  await page.keyboard.press("Backspace");
  await page.clock.runFor(250);
  await expect(ask).toBeVisible();
  await page.keyboard.press("y");
  expect(await ask.count()).toBe(0);
});

test("Ask stays off a blank line while saving is blocked", async ({ page }) => {
  const editor = await openDocument(page, "A line.");
  const ask = page.getByTestId("ask");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  });
  await editor.locator("p").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(editor).toHaveAttribute("data-save-state", "unavailable");
  expect((await blankAskPlacement(editor)).blank).toBe(true);
  await expect(ask).toBeHidden();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(emptyIdea(page)).toHaveCount(0);
});

test.describe("empty-line Ask on a touch phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const full = "The first draft tells us what to try next.", run = Array<string>(16).fill(full);
  for (const [place, markdown, index] of [
    ["between short paragraphs", "First neighbour.\n\n&nbsp;\n\nLast neighbour.", 1],
    ["between longer paragraphs", [...run, "&nbsp;", ...run].join("\n\n"), run.length],
    ["on the first line", `&nbsp;\n\n${full}`, 0],
    ["on the last line", `${full}\n\n&nbsp;`, 1],
  ] as const) {
    test(`Ask covers no ink ${place}`, async ({ page }) => {
      const editor = await openDocument(page, markdown), ask = page.getByTestId("ask"), blank = editor.locator(":scope > p").nth(index);
      await blank.tap({ position: { x: 2, y: 12 } });
      await expect(ask).toBeInViewport({ ratio: 1 });
      expect((await blankAskPlacement(editor)).blank).toBe(true);
      const readHit = () => ask.evaluate(button => {
        const el = document.querySelector<TiptapEditorHTMLElement>(".ProseMirror")!, { state, view } = el.editor!;
        const caret = view.coordsAtPos(state.selection.from), box = button.getBoundingClientRect(), style = getComputedStyle(button);
        const range = document.createRange(), text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let checked = 0, covered = "";
        for (let node = text.nextNode(); node; node = text.nextNode()) {
          for (let i = 0; i < node.textContent!.length; i++) {
            if (/\s/u.test(node.textContent![i]!)) continue;
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            for (const rect of range.getClientRects()) {
              const x = (rect.left + rect.right) / 2, y = (rect.top + rect.bottom) / 2;
              if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight) continue;
              checked++;
              if (button.contains(document.elementFromPoint(x, y))) covered += node.textContent![i];
            }
          }
        }
        const level = box.top < caret.bottom && box.bottom > caret.top;
        const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        return { checked, covered, width: box.width, height: box.height,
          caretClear: !level || caret.right < box.left, level,
          focus: button.matches(":focus-visible"), outline: style.outlineWidth, offset: style.outlineOffset,
          ringClear: box.top - ring > document.querySelector("header")!.getBoundingClientRect().bottom && box.bottom + ring < innerHeight };
      });
      const hit = await readHit();
      expect(hit.checked).toBeGreaterThan(10);
      expect(hit).toMatchObject({ covered: "", caretClear: true });
      // There is no room above at the right of a full line; use the empty block instead.
      if (place === "between longer paragraphs") expect(hit.level).toBe(true);
      expect(Math.min(hit.width, hit.height)).toBeGreaterThanOrEqual(44);
      await page.keyboard.press("Tab");
      await expect(ask).toBeFocused();
      const clear = { covered: "", caretClear: true, focus: true, outline: "2px", offset: "3px", ringClear: true };
      expect(await readHit()).toMatchObject(clear);
      if (place === "between longer paragraphs") {
        await page.mouse.move(352, 370);
        for (const edge of ["top", "bottom"]) {
          const toEdge = () => blank.evaluate((el, edge) => {
            const line = el.getBoundingClientRect();
            return edge === "top" ? line.top - document.querySelector("header")!.getBoundingClientRect().bottom - 1 : line.bottom - innerHeight + 1;
          }, edge);
          await page.mouse.wheel(0, Math.round(await toEdge()));
          await expect.poll(async () => Math.abs(await toEdge())).toBeLessThan(2);
          await expect.poll(readHit, { message: `reachable at the ${edge} edge` }).toMatchObject(clear);
        }
        await page.mouse.wheel(0, -120);
        await expect(ask).toBeHidden();
        await expect(editor).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(page.getByRole("link", { name: copy.wordmark })).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(editor).toBeFocused();
        await page.mouse.wheel(0, 120);
        await expect(ask).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Tab");
        await expect(ask).toBeFocused();
      }
      await page.keyboard.press("Enter");
      await expect(emptyIdea(page)).toBeFocused();
    });
  }

  test("the label stays clear of the line and a tap opens the existing phone dock", async ({ page }) => {
    const editor = await openDocument(page, "# Notes\n\nA line.");
    const ask = page.getByTestId("ask");
    await editor.getByText("A line.").tap();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(ask).toBeInViewport({ ratio: 1 });
    await expect.poll(() => blankAskPlacement(editor)).toMatchObject({ blank: true, inMargin: false, above: true });
    await expect(ask.locator("kbd")).toBeHidden();
    await ask.tap();
    await expect(emptyIdea(page)).toBeFocused();
    await expect(emptyIdea(page)).toBeInViewport({ ratio: 1 });
    await expect(editor.locator(":scope > mark > p")).toBeInViewport();
  });
});

test("first paint makes no title or save claim before opening", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto(baseURL!);
    const header = page.getByRole("banner");
    await expect(header).toContainText("Chiri");
    await expect(header).not.toContainText(/Untitled document|Saving…|Saved/);
  } finally { await page.close(); }
});

test("the first two Tabs do not edit the first-run starter", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const before = await editor.innerText();
  await page.keyboard.press("Tab");
  await expect(editor).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.locator("li li")).toHaveCount(0);
  expect(await editor.innerText()).toBe(before);
  await expect(editor).toHaveAttribute("data-revision", "0");
});

test("a long document opens at its start on keyboard focus", async ({ page }) => {
  const editor = await openDocument(page, `# Beginning\n\n${Array(50).fill("One more paragraph.").join("\n\n")}\n\n- First\n- Last`);
  await page.keyboard.press("Tab");
  await expect(editor).toBeFocused();
  expect(await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.from)).toBe(1);
  await expect(editor.getByText("Beginning")).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(editor.locator("li li")).toHaveCount(0);
  await expect(editor).toHaveAttribute("data-revision", "0");
});

test("the provider badge keeps the normal header height at 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDocument(page, "# Notes");
  const header = page.getByRole("banner");
  const badge = header.getByText("Demo mode", { exact: true });
  const height = await header.evaluate(el => el.getBoundingClientRect().height);
  // The server-side tests exercise the actual selector; measure the unknown setting's label in the same layout.
  await badge.evaluate(el => { el.textContent = "Not set up"; });
  await expect(header.getByText("Not set up", { exact: true })).toBeVisible();
  expect(await header.evaluate(el => el.getBoundingClientRect().height)).toBe(height);
});

test("the dock does not cover the end of a short selected passage", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const editor = await openDocument(page, Array(15).fill("One preceding paragraph.").concat("We utilize these maps. ".repeat(14).trim()).join("\n\n"));
  const last = editor.locator("p").last();
  await last.dblclick();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await editor.press("ControlOrMeta+k");
  // Wait for the development overlay to mount; its inspector button must not cover the dock.
  await expect(page.locator("[data-next-badge-root]")).toBeAttached();
  await expect(page.locator("#next-logo")).toHaveCount(0);
  const visible = () => editor.locator("mark").last().evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.top >= Math.max(0, document.querySelector("header")!.getBoundingClientRect().bottom) && rect.bottom <= document.querySelector(".action-bar")!.getBoundingClientRect().top;
  });
  await expect.poll(visible).toBe(true);
});

for (const width of [360, 1000]) {
  test(`a ${width}px writer sees the first change on a long target, and the dock never covers the passage or controls`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const editor = await openDocument(page, `${Array(32).fill("We utilize very clear words.").join("\n\n")}\n\nA final paragraph.`);
    await editor.locator("p").last().click();
    await editor.press("ControlOrMeta+a");
    await editor.press("ControlOrMeta+k");
    const inReadingArea = (selector: string) => editor.locator(selector).first().evaluate(el => {
      const rect = el.getClientRects()[0]!, bar = document.querySelector(".action-bar")!;
      return rect.top >= Math.max(0, document.querySelector("header")!.getBoundingClientRect().bottom) && rect.bottom <= (getComputedStyle(bar).position === "fixed" ? bar.getBoundingClientRect().top : innerHeight);
    });
    const unobstructed = (id: string) => page.getByTestId(id).evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
    if (width === 360) {
      await expect.poll(() => inReadingArea("mark")).toBe(true);
      await expect.poll(() => unobstructed("quick-improve")).toBe(true);
    }
    await page.getByTestId("quick-improve").click();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await expect.poll(() => inReadingArea("del,ins")).toBe(true);
    if (width === 360) await expect.poll(() => unobstructed("accept")).toBe(true);
  });
}

async function settledBar(page: Page) {
  const bar = page.locator(".action-bar");
  await bar.evaluate(async el => { await Promise.all(el.getAnimations().map(animation => animation.finished)); });
  return bar;
}

async function expectFirstChangeReadable(page: Page) {
  await settledBar(page);
  const line = await page.getByRole("banner").evaluate(banner => {
    const change = document.querySelector('[data-testid="editor"] :is(del, ins)')!;
    const { top, bottom } = change.getBoundingClientRect(), firstLine = change.getClientRects()[0]!;
    return {
      top, bottom, headerBottom: banner.getBoundingClientRect().bottom,
      barTop: document.querySelector(".action-bar")!.getBoundingClientRect().top,
      hit: change.contains(document.elementFromPoint(firstLine.x + firstLine.width / 2, firstLine.y + firstLine.height / 2)),
    };
  });
  expect(line.top).toBeGreaterThanOrEqual(line.headerBottom);
  expect(line.bottom).toBeLessThan(line.barTop);
  expect(line.hit).toBe(true);
}

test("a short reason sits beside both decisions; longer reasons go above the pair", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, "We utilize the map.");
  for (const rationale of [null, "Tightened the wording and kept the same detail.",
    "Cut wordy phrases like “are able to make use of” and “in order to,” and added inviting touches like “kindly” and “help yourself” for warmth."]) {
    if (rationale) await page.route("**/api/suggestions", async route => {
      const { suggestion } = await (await route.fetch()).json();
      await route.fulfill({ json: { suggestion: { ...suggestion, rationale } } });
    }, { times: 1 });
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(editor.locator("#suggestion-reason")).toHaveText(rationale ?? "Demo mode: tightened the wording.");
    const bar = await settledBar(page);
    const { field, reason, accept, reject, innerWidth, lines } = await bar.evaluate(el => {
      const box = (selector: string) => {
        const { top, bottom, left, right, width } = el.querySelector(selector)!.getBoundingClientRect();
        return { top, bottom, left, right, width };
      };
      const range = document.createRange(), style = getComputedStyle(el);
      range.selectNodeContents(el.querySelector("#suggestion-reason")!);
      return { field: box("input"), reason: box("#suggestion-reason"), accept: box('[data-testid="accept"]'), reject: box('[data-testid="reject"]'),
        innerWidth: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), lines: range.getClientRects().length };
    });
    expect(field.bottom).toBeLessThanOrEqual(Math.min(reason.top, accept.top));
    expect(Math.abs(accept.top - reject.top)).toBeLessThan(0.5);
    expect(accept.right).toBeLessThanOrEqual(reject.left);
    expect(reject.right).toBeCloseTo(field.right, 0);
    if (rationale) {
      expect(reason.width).toBeGreaterThanOrEqual(0.8 * innerWidth);
      expect(lines).toBeLessThanOrEqual(2);
      expect(reason.bottom).toBeLessThanOrEqual(accept.top);
    } else {
      expect(lines).toBe(1);
      expect(reason.top).toBeGreaterThanOrEqual(accept.top);
      expect(reason.bottom).toBeLessThanOrEqual(accept.bottom);
      expect(reason.right).toBeLessThanOrEqual(accept.left);
    }
    await page.getByTestId("reject").click();
  }
});

test("a long reason does not hide the focused Refine field in the phone dock", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 360 });
  const editor = await openDocument(page, "We are able to make use of the shelf. Keep the packets dry.");
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, rationale: "The rewrite keeps the meaning while making the original sentence clearer. ".repeat(8) } } });
  }, { times: 1 });
  await editor.locator("p").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("Improve");
  await page.keyboard.press("Enter");
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  const refine = page.getByTestId("refine");
  await expect(refine).toBeFocused();
  await expect(refine).toHaveCSS("outline-style", "solid");
  await expect(refine).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("shorter");
  await page.keyboard.press("Enter");
  await expect(editor.getByRole("deletion").filter({ hasText: "Keep the packets dry." })).toBeVisible();
});

test("a whole-document edit keeps the first change and its decisions together, then docks below the last block", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, `# Field report\n\n${Array(30).fill("We utilize very clear words. ".repeat(8).trim()).join("\n\n")}`);
  await editor.locator("h1").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.evaluate(() => scrollTo(0, 0));
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await expect(editor.locator("h1")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("quick-improve")).toBeInViewport({ ratio: 1 });
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  const first = editor.locator("ins, del").first(), bar = editor.locator(".action-bar");
  await expect(first).toBeInViewport({ ratio: 1 });
  await expectFirstChangeReadable(page);
  for (const control of [bar.locator("#suggestion-reason"), page.getByTestId("accept"), page.getByTestId("reject")]) {
    await expect(control).toBeInViewport({ ratio: 1 });
    expect(await control.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
  }
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const gap = await editor.locator(":scope > p").last().evaluate(last =>
    document.querySelector(".action-bar")!.getBoundingClientRect().top - last.getBoundingClientRect().bottom);
  expect(gap).toBeCloseTo(24, 0);
  const refine = page.getByTestId("refine");
  await expect(refine).toBeFocused();
  await expect(refine).toHaveCSS("user-select", "text");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("accept")).toBeFocused();
  await expect(refine).toHaveCSS("user-select", "none");
  await page.keyboard.press("Shift+Tab");
  await expect(refine).toBeFocused();
  await expect(refine).toHaveCSS("user-select", "text");
  await page.keyboard.type("Please keep the first sentence and shorten the last one.");
  expect(await refine.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("the first changed line clears the sticky bar after four unchanged paragraphs", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const unchanged = "We recorded the ninth pot and folded the label beneath the rim. The next person will have a date to look for. ";
  const editor = await openDocument(page, ["# Field report", ...Array(4).fill(unchanged.repeat(2).trim()), ...Array(26).fill("We utilize very clear words.")].join("\n\n"));
  await editor.locator("h1").click();
  await page.keyboard.press("ControlOrMeta+a");
  await editor.locator(":scope > p").nth(4).evaluate(el => scrollBy(0, el.getBoundingClientRect().top - (innerHeight - 96)));
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expectFirstChangeReadable(page);
});

test("inserted blocks that fit arrive above the sticky bar, down to the last one", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  // A real model can add blocks after the target; the demo never does.
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = await (await route.fetch()).json();
    const added = "Keep the jars dry, label each one with the variety and the year it was saved, and store them on the lowest shelf, out of the sun, so the next person can find them and know how old they are before planting.";
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement: `${suggestion.original}\n\n${added}\n\n- Close every lid.\n- Note what you took.`, rationale: "Added a note on jars and two reminders." } } });
  }, { times: 1 });
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await settledBar(page);
  const { headerBottom, barTop, gap, insertions } = await editor.evaluate(el => ({
    headerBottom: document.querySelector("header")!.getBoundingClientRect().bottom,
    barTop: el.querySelector(".action-bar")!.getBoundingClientRect().top,
    gap: parseFloat(getComputedStyle(el.querySelector(".action-bar")!.closest(".ProseMirror-widget")!).marginBlockStart),
    insertions: Array.from(el.querySelectorAll("ins"), ins => ({ text: ins.textContent, top: ins.getBoundingClientRect().top, bottom: ins.getBoundingClientRect().bottom })),
  }));
  expect(insertions.map(ins => ins.text)).toEqual([expect.stringContaining("Keep the jars dry"), "Close every lid.Note what you took."]);
  for (const ins of insertions) {
    expect(ins.top).toBeGreaterThanOrEqual(headerBottom);
    expect(ins.bottom).toBeLessThanOrEqual(barTop);
  }
  // With room to spare, the bar rests in the page its own gap below the passage, not over its slip edge.
  expect(barTop - insertions[insertions.length - 1]!.bottom).toBeGreaterThanOrEqual(gap - 1);
});

// Holds the next reply until released; a real model's reason can be longer than the demo's.
async function holdReply(page: Page, rationale?: string) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => {
    await held;
    if (!rationale) return route.continue();
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, rationale } } });
  }, { times: 1 });
  return release;
}

test("a reason that wraps never covers the first changed line of a change too long to fit", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const unchanged = "We recorded the ninth pot and folded the label beneath the rim. The next person will have a date to look for. ";
  const editor = await openDocument(page, ["# Field report", ...Array(4).fill(unchanged.repeat(2).trim()), ...Array(26).fill("We utilize very clear words.")].join("\n\n"));
  const reason = "Cut “utilize” and “very” from every line and kept the rest, so each sentence says the same thing in fewer, plainer words.";
  const release = await holdReply(page, reason);
  await editor.locator("h1").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  // The first line to change rests just above the working bar, where only the reply's taller bar can cover it.
  await settledBar(page);
  await editor.locator(":scope > p").nth(4).evaluate(el =>
    scrollBy(0, el.getBoundingClientRect().bottom - (document.querySelector(".action-bar")!.getBoundingClientRect().top - 10)));
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expect(editor.locator("#suggestion-reason")).toHaveText(reason);
  await expectFirstChangeReadable(page);
});

const belowTheFold = [...Array(30).fill("An unchanged paragraph above the passage."), "We utilize very clear words."].join("\n\n");

test("a reply that finds the writer typing elsewhere leaves the page still, is announced, and Show change brings it into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, belowTheFold), first = editor.locator(":scope > p").first();
  const release = await holdReply(page);
  await editor.getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await first.click();
  await page.keyboard.insertText("Still writing. ");
  const top = () => first.evaluate(el => el.getBoundingClientRect().top), before = await top();
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expect(page.getByRole("main").locator('[role="status"][aria-live="polite"]')).toHaveText("Suggestion ready: Demo mode: tightened the wording.");
  await settledBar(page);
  expect(await top()).toBeCloseTo(before, 0);
  await expect(editor.locator("del").first()).not.toBeInViewport();
  const show = page.getByTestId("show");
  await expect(show).toHaveText(copy["pending.show"]);
  await expect(show).toBeInViewport({ ratio: 1 });
  await show.click();
  await expectFirstChangeReadable(page);
  // Its work done, it is no longer offered.
  await expect(show).toHaveCount(0);
  await expect(page.getByRole("group", { name: copy["suggestion.group"] })).toBeFocused();
});

for (const width of [1280, 360]) {
  for (const targetAbove of [true, false]) {
    for (const input of ["pointer", "keyboard", "gliding pointer"] as const) {
      test(`quiet reply: Show change for a passage ${targetAbove ? "above" : "below"} the writer at ${width}px by ${input}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        const target = "We utilize very clear words.", note = "Notes at the other end.";
        const editor = await openDocument(page, [targetAbove ? target : note, ...Array(30).fill("An unchanged paragraph between them."), targetAbove ? note : target].join("\n\n"));
        const release = await holdReply(page);
        await editor.getByText(target).click();
        await page.keyboard.press("ControlOrMeta+k");
        await page.getByTestId("quick-improve").click();
        await expect(editor).toHaveAttribute("data-session-state", "generating");
        const writer = editor.getByRole("paragraph").filter({ hasText: note });
        await page.evaluate(towardEnd => {
          const start = scrollY;
          let wheeled = false, scrolls = 0, reachedEnd = false;
          document.addEventListener("wheel", event => {
            wheeled = event.isTrusted && (towardEnd ? event.deltaY > 0 : event.deltaY < 0);
          }, { once: true, passive: true });
          document.addEventListener("scroll", () => {
            if (!wheeled) return;
            scrolls++;
            document.body.dataset.wheelState = "moving";
          }, { passive: true });
          document.addEventListener("scrollend", () => {
            if (!scrolls) return; // Ignore a scrollend from focusing the target before the wheel gesture.
            const end = scrollY, count = scrolls;
            const destination = towardEnd ? document.scrollingElement!.scrollHeight - innerHeight : 0;
            if (!reachedEnd && (end === start || Math.abs(end - destination) > 1)) return;
            requestAnimationFrame(() => requestAnimationFrame(() => {
              if (scrolls !== count || scrollY !== end) return;
              reachedEnd = true;
              document.body.dataset.wheelState = "still";
            }));
          });
        }, targetAbove);
        await page.mouse.wheel(0, targetAbove ? 10_000 : -10_000);
        await expect(page.locator("body")).toHaveAttribute("data-wheel-state", "still");
        await expect(writer).toBeInViewport();
        await writer.click({ position: { x: 1, y: 10 } });
        await page.keyboard.type("Still writing. ");
        const writingPlace = () => writer.evaluate(el => ({
          top: el.getBoundingClientRect().top,
          caret: (el.closest(".ProseMirror") as TiptapEditorHTMLElement).editor!.state.selection.toJSON(),
        }));
        const before = await writingPlace();
        release();
        await expect(editor).toHaveAttribute("data-session-state", "pending");
        await settledBar(page);
        await expect(editor).toBeFocused();
        const after = await writingPlace();
        expect(after.top).toBeCloseTo(before.top, 0);
        expect(after.caret).toEqual(before.caret);
        await expect(editor.locator("del").first()).not.toBeInViewport();
        const show = page.getByRole("button", { name: copy["pending.show"], exact: true });
        await expect(show).toHaveCount(1);
        await expect(show).toBeInViewport({ ratio: 1 });
        await expect(page.locator("body")).toHaveAttribute("data-wheel-state", "still");
        if (input === "keyboard") {
          const scroll = await page.evaluate(() => scrollY);
          await page.keyboard.press("Tab");
          if (!targetAbove || width === 360) {
            await expect(page.getByTestId("refine")).toBeFocused();
            await page.keyboard.press("Tab");
          }
          await expect(show).toBeFocused();
          expect(await page.evaluate(() => scrollY)).toBe(scroll);
          await page.keyboard.press("Enter");
        } else {
          const { x, y, width: buttonWidth, height } = (await show.boundingBox())!;
          const click = () => page.mouse.click(x + buttonWidth / 2, y + height / 2);
          const gliding = input === "gliding pointer";
          const before = await show.evaluate((button, gliding) => {
            let moving = false, revealed = false;
            const before = scrollY;
            const readable = () => {
              const change = document.querySelector("del, ins")!;
              const text = document.createTreeWalker(change, NodeFilter.SHOW_TEXT).nextNode();
              const range = document.createRange();
              if (text) range.selectNodeContents(text);
              const line = (text ? range : change).getClientRects()[0]!;
              return line.top >= document.querySelector("header")!.getBoundingClientRect().bottom &&
                line.bottom <= Math.min(innerHeight, document.querySelector(".action-bar")!.getBoundingClientRect().top);
            };
            document.addEventListener("scroll", () => { moving = true; }, { passive: true });
            document.addEventListener("scrollend", () => { moving = false; });
            button.addEventListener("click", event => {
              if (!gliding) {
                document.body.dataset.clickedWhileStill = String(event.isTrusted && !moving && scrollY === before && document.body.dataset.wheelState === "still");
                requestAnimationFrame(() => { document.body.dataset.revealedInFirstFrame = String(readable()); });
                return;
              }
              document.body.dataset.clickedDuringGlide = String(event.isTrusted && moving && scrollY !== before);
              const check = () => { revealed ||= readable(); };
              document.addEventListener("scroll", check, { passive: true });
              document.addEventListener("scrollend", () => {
                check();
                document.body.dataset.revealedBeforeScrollend = String(revealed);
                document.removeEventListener("scroll", check);
              }, { capture: true, once: true });
            }, { once: true });
            return before;
          }, gliding);
          if (gliding) {
            // One wheel tick can be instant at a narrow viewport; the browser sends wheel input over a timed gesture.
            const cdp = await page.context().newCDPSession(page);
            await Promise.all([
              cdp.send("Input.synthesizeScrollGesture", {
                x: width / 2, y: 400, yDistance: targetAbove ? 420 : -420, speed: 650, gestureSourceType: "mouse",
              }),
              page.waitForFunction(y => scrollY !== y, before).then(click),
            ]);
            await expect(page.locator("body")).toHaveAttribute("data-clicked-during-glide", "true");
            await expect(page.locator("body")).toHaveAttribute("data-revealed-before-scrollend", "false");
          } else {
            await click();
            await expect(page.locator("body")).toHaveAttribute("data-clicked-while-still", "true");
            await expect(page.locator("body")).toHaveAttribute("data-revealed-in-first-frame", "true");
          }
        }
        await expect(show).toHaveCount(0);
        await expectFirstChangeReadable(page);
        await expect(input === "keyboard" ? page.getByTestId("refine") : page.getByRole("group", { name: copy["suggestion.group"] })).toBeFocused();
        await expect(editor).toHaveAttribute("data-session-state", "pending");
      });
    }
  }
}

test("Show change reveals even when the page never receives the wheel's scrollend", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, belowTheFold);
  const release = await holdReply(page);
  await editor.getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await editor.locator(":scope > p").first().click();
  await page.keyboard.type("Still writing. ");
  release();
  const show = page.getByRole("button", { name: copy["pending.show"], exact: true });
  await expect(show).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => {
    const start = scrollY;
    let wheeled = false;
    document.addEventListener("wheel", event => { wheeled = event.isTrusted && event.deltaY > 0; }, { once: true });
    window.addEventListener("scrollend", event => {
      if (event.target !== document || !wheeled || scrollY <= start) return;
      event.stopPropagation();
      document.body.dataset.wheelEndSuppressed = "true";
    }, { capture: true });
  });
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 160);
  await expect(page.locator("body")).toHaveAttribute("data-wheel-end-suppressed", "true");
  await expect(editor.locator("del").first()).not.toBeInViewport();
  await expect(show).toBeInViewport({ ratio: 1 });
  const { x, y, width, height } = (await show.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(show).toHaveCount(0, { timeout: 3000 });
  await expectFirstChangeReadable(page);
  await expect(page.getByRole("group", { name: copy["suggestion.group"] })).toBeFocused();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
});

test("scrolling past a quiet change retires Show change without a click", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const note = "Notes here.", target = "We utilize very clear words.", filler = Array(24).fill("An unchanged paragraph.");
  const editor = await openDocument(page, [note, ...filler, target, ...filler].join("\n\n"));
  const release = await holdReply(page);
  await editor.getByText(target).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await page.mouse.wheel(0, -10_000);
  const writer = editor.getByRole("paragraph").filter({ hasText: note });
  await expect(writer).toBeInViewport();
  await writer.click();
  await page.keyboard.type(" Mine.");
  release();
  const show = page.getByRole("button", { name: "Show change", exact: true });
  await expect(show).toBeInViewport({ ratio: 1 });
  const change = editor.locator("del").first();
  await expect(change).not.toBeInViewport();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.synthesizeScrollGesture", { x: 640, y: 400, yDistance: -2500, speed: 2600, gestureSourceType: "mouse" });
  await expect(change).not.toBeInViewport();
  expect((await change.boundingBox())!.y).toBeLessThan(0);
  await expect(show).toHaveCount(0);
  await expect(editor).toBeFocused();
});

test("writing elsewhere while Send is waiting for a save makes the reply quiet", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, belowTheFold), first = editor.locator(":scope > p").first();
  const release = () => page.evaluate(() => window.dispatchEvent(new Event("release-test-lock")));
  await page.evaluate(() => {
    const key = `chiri:document:${localStorage.getItem("chiri:current-document")}`;
    return new Promise<void>(locked => {
      void navigator.locks.request(key, () => new Promise<void>(unlock => {
        window.addEventListener("release-test-lock", () => unlock(), { once: true });
        locked();
      }));
    });
  });
  try {
    await first.click();
    await page.keyboard.insertText("Saving. ");
    await editor.getByText("We utilize very clear words.").click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("Improve");
    await page.keyboard.press("Enter");
    await expect(editor).toHaveAttribute("data-session-state", "prompting");
    await expect(editor).toHaveAttribute("data-save-state", "saving");
    await first.click();
    await page.keyboard.insertText("Still writing. ");
    const top = () => first.evaluate(el => el.getBoundingClientRect().top), before = await top();
    await release();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await settledBar(page);
    await expect(editor).toBeFocused();
    expect(await top()).toBeCloseTo(before, 0);
    await expect(page.getByTestId("show")).toBeInViewport({ ratio: 1 });
    await expect(editor.locator("del").first()).not.toBeInViewport();
  } finally { await release(); }
});

test("after a pointer press, Show change leaves focus on the bar, where Space does not scroll the change away", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, [...Array(30).fill("An unchanged paragraph above the passage."), "We utilize very clear words.",
    ...Array(30).fill("An unchanged paragraph below the passage.")].join("\n\n"));
  const release = await holdReply(page);
  await editor.getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await editor.locator(":scope > p").first().click();
  await page.keyboard.insertText("Still writing. ");
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.getByTestId("show").click();
  await expectFirstChangeReadable(page);
  await expect(page.getByRole("group", { name: copy["suggestion.group"] })).toBeFocused();
  // The page has room below, so Space there would scroll the change just shown away, smoothly, a screen down.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - scrollY - innerHeight)).toBeGreaterThan(400);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const scrolls = page.evaluate(() => new Promise<boolean>(resolve => {
    addEventListener("scroll", () => resolve(true), { once: true });
    setTimeout(() => resolve(false), 1000);
  }));
  await page.keyboard.press("Space");
  expect(await scrolls).toBe(false);
  await expectFirstChangeReadable(page);
});

test("from the keyboard, Show change is one Tab after the Refine field, and then hands focus back to it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, belowTheFold), show = page.getByTestId("show"), refine = page.getByTestId("refine");
  const release = await holdReply(page);
  await editor.getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await editor.locator(":scope > p").first().click();
  await page.keyboard.insertText("Still writing. ");
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expect(show).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(refine).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(show).toBeFocused();
  await page.keyboard.press("Enter");
  await expectFirstChangeReadable(page);
  await expect(show).toHaveCount(0);
  await expect(refine).toBeFocused();
});

for (const width of [1280, 360]) {
  test(`a ${width}px writer's own edit retires Show change without scrolling or clicking it`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const editor = await openDocument(page, belowTheFold), show = page.getByTestId("show");
    const release = await holdReply(page);
    await editor.getByText("We utilize very clear words.").click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(editor).toHaveAttribute("data-session-state", "generating");
    await editor.locator(":scope > p").first().click();
    await page.keyboard.insertText("Still writing. ");
    release();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await expect(show).toHaveCount(1);
    await expect(editor).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    // Select the intervening text without scrolling to the far end, then remove it with a real key.
    const caret = await editor.evaluate(el => {
      const tiptap = (el as TiptapEditorHTMLElement).editor!, doc = tiptap.state.doc;
      let to = doc.child(0).nodeSize;
      for (let i = 1; i < 30; i++) to += doc.child(i).nodeSize;
      const from = doc.child(0).nodeSize + 1;
      tiptap.commands.setTextSelection({ from, to: to - 1 });
      return from;
    });
    await page.keyboard.press("Backspace");
    await expectFirstChangeReadable(page);
    await expect(show).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.from)).toBe(caret);
  });
}

test("a quiet reply that removes a block taller than the window is shown by its first line, and Show change then goes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const tall = "A paragraph far taller than the window, which the reply removes whole. ".repeat(60).trim();
  const editor = await openDocument(page, [...Array(30).fill("An unchanged paragraph above the passage."), "We utilize very clear words.", tall].join("\n\n"));
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  // The reply keeps the first paragraph as it is and removes the tall one, so the first change is a whole deleted block.
  await page.route("**/api/suggestions", async route => {
    await held;
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement: "We utilize very clear words.", rationale: "Removed the long paragraph." } } });
  }, { times: 1 });
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!, doc = tiptap.state.doc;
    const at = (index: number) => { let pos = 0; for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize; return pos; };
    tiptap.chain().focus().setTextSelection({ from: at(30) + 1, to: at(32) - 1 }).run();
  });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await editor.locator(":scope > p").first().click();
  await page.keyboard.insertText("Still writing. ");
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expect(editor.locator("del:has(> p)")).toHaveCount(1);
  const show = page.getByTestId("show");
  await expect(show).toBeVisible();
  await show.click();
  await expect(show).toHaveCount(0);
  const line = await editor.locator("del:has(> p)").evaluate(block => {
    const range = document.createRange();
    range.selectNodeContents(document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode()!);
    const { top, bottom } = range.getClientRects()[0]!;
    return { top, bottom, header: document.querySelector("header")!.getBoundingClientRect().bottom, bar: document.querySelector(".action-bar")!.getBoundingClientRect().top };
  });
  expect(line.top).toBeGreaterThanOrEqual(line.header);
  expect(line.bottom).toBeLessThanOrEqual(line.bar);
});

test("dismissing a failed refinement while typing far below brings the suggestion back without moving the page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, ["We utilize very clear words.", ...Array(30).fill("An unchanged paragraph below the passage.")].join("\n\n"));
  const last = editor.locator(":scope > p").last(), show = page.getByTestId("show");
  await editor.getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.getByTestId("refine").fill("fail:GeneratorUnavailable");
  await page.getByTestId("refine").press("Enter");
  await expect(editor).toHaveAttribute("data-session-state", "failed");
  await last.click();
  await page.keyboard.insertText("Still writing. ");
  // The bar out of sight above changes height; the browser keeps what is on screen in place, to a fraction of a pixel.
  const top = () => last.evaluate(el => el.getBoundingClientRect().top), before = await top();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await settledBar(page);
  expect(Math.abs(await top() - before)).toBeLessThan(2);
  await expect(show).toHaveCount(1);
  await expect(show).toBeInViewport({ ratio: 1 });
  // Show change is within reach even though the bar is above. The shortcut still reaches Refine and the passage,
  // so Show change is no longer offered.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("refine")).toBeFocused();
  await expectFirstChangeReadable(page);
  await expect(show).toHaveCount(0);
});

test("a reply that finds the writer typing elsewhere with its change still in view offers no Show change", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const release = await holdReply(page);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  // A few lines under the passage, in sight of it.
  await editor.getByRole("listitem").last().click();
  await page.keyboard.insertText(" Noted.");
  // Where the writer types does not move as the reply arrives: every frame until 30 after it is pending.
  await page.evaluate(() => {
    const item = document.querySelector('[data-testid="editor"] li:last-child')!, state = document.querySelector('[data-testid="editor"]')!;
    const sampled = { tops: [] as number[], done: false };
    let after = 30;
    const sample = () => {
      sampled.tops.push(item.getBoundingClientRect().top);
      if (state.getAttribute("data-session-state") !== "pending" || --after > 0) requestAnimationFrame(sample);
      else sampled.done = true;
    };
    Object.assign(window, { sampled });
    requestAnimationFrame(sample);
  });
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.waitForFunction(() => (window as unknown as { sampled: { done: boolean } }).sampled.done);
  const tops = await page.evaluate(() => (window as unknown as { sampled: { tops: number[] } }).sampled.tops);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
  await expectFirstChangeReadable(page);
  await expect(page.getByTestId("show")).toHaveCount(0);
});

test("after a quiet reply, the out-of-date bar's keys still reach Regenerate: Tab and Ctrl/⌘ K skip a Show change not offered", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const editor = page.getByTestId("editor"), regenerate = page.getByTestId("regenerate");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const release = await holdReply(page);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await editor.getByRole("listitem").last().click();
  await page.keyboard.insertText(" Noted.");
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  // Typed inside the passage, the suggestion goes out of date; its change is in view, so Show change is not offered.
  await editor.getByText("spring", { exact: false }).first().click();
  await page.keyboard.insertText("x");
  await expect(editor).toHaveAttribute("data-session-state", "stale");
  await page.keyboard.press("Tab");
  await expect(regenerate).toBeFocused();
  await editor.getByText("spring", { exact: false }).first().click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(regenerate).toBeFocused();
});

for (const width of [1280, 360]) test.describe(`at ${width}px`, () => {
  test.use({ viewport: { width, height: 800 }, hasTouch: width === 360 });
  test("Show change sits with the decisions, on their row before Accept, never as the Refine field's button", async ({ page }) => {
    const editor = await openDocument(page, belowTheFold);
    const release = await holdReply(page);
    await editor.getByText("We utilize very clear words.").click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(editor).toHaveAttribute("data-session-state", "generating");
    await editor.locator(":scope > p").first().click();
    await page.keyboard.insertText("Still writing. ");
    release();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await settledBar(page);
    const box = (id: string) => page.getByTestId(id).evaluate(el => { const { top, bottom, left, right } = el.getBoundingClientRect(); return { top, bottom, left, right }; });
    const [show, accept, reject, refine] = [await box("show"), await box("accept"), await box("reject"), await box("refine")];
    expect(Math.abs(show.top - accept.top)).toBeLessThan(0.5);
    expect(Math.abs(reject.top - accept.top)).toBeLessThan(0.5);
    expect(show.right).toBeLessThanOrEqual(accept.left);
    expect(show.top).toBeGreaterThanOrEqual(refine.bottom);
  });
});

test("a reply for a writer who only scrolled away, without typing, still brings the change into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page, belowTheFold);
  const release = await holdReply(page);
  await editor.getByText("We utilize very clear words.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await page.evaluate(() => scrollTo(0, 0));
  release();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expectFirstChangeReadable(page);
  await expect(page.getByTestId("show")).toHaveCount(0);
});

test.describe("coarse pointer", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });
  test("the decision keys share a row without their printed shortcuts", async ({ page }) => {
    const editor = await openDocument(page, "We utilize very clear words.");
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    const accept = page.getByRole("button", { name: "Accept", exact: true });
    const reject = page.getByRole("button", { name: "Reject", exact: true });
    await expect(accept).toHaveAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
    await expect(reject).toHaveAttribute("aria-keyshortcuts", "Escape");
    await expect(accept.locator("kbd")).toBeHidden();
    await expect(reject.locator("kbd")).toBeHidden();
    const bar = await settledBar(page);
    const rowOffset = await bar.evaluate(el => Math.abs(
      el.querySelector('[data-testid="accept"]')!.getBoundingClientRect().top - el.querySelector('[data-testid="reject"]')!.getBoundingClientRect().top));
    expect(rowOffset).toBeLessThan(0.5);
  });

  test("on a phone Ask AI stays in reach and off the selected words, also on a line just under the masthead", async ({ page }) => {
    const editor = await openDocument(page, ["# A shelf for spare seeds", ...Array(24).fill("We are able to make use of the seed shelf by the kitchen door this spring."), "- Write the variety on the bag."].join("\n\n"));
    const ask = page.getByTestId("ask");
    for (const [start, end] of [["spare seeds", "seeds"], ["seed shelf", "spring."], ["variety on the bag", "bag"]] as const) {
      await editor.getByText(start).first().scrollIntoViewIfNeeded();
      await selectRun(editor, start, end);
      await expect(ask).toBeVisible();
      await expect.poll(() => askPlacement(page)).toMatchObject({ selected: "", reachable: true });
    }
    // Above that line is the masthead: the button goes below the selection instead.
    const line = editor.locator(":scope > p").nth(12);
    await line.evaluate(el => scrollBy(0, el.getBoundingClientRect().top - document.querySelector("header")!.getBoundingClientRect().bottom - 2));
    await line.evaluate(el => {
      const tiptap = (el.closest('[data-testid="editor"]') as TiptapEditorHTMLElement).editor!, from = tiptap.view.posAtDOM(el.firstChild!, 0);
      tiptap.chain().focus(null, { scrollIntoView: false }).setTextSelection({ from, to: from + 6 }).run();
    });
    await expect(ask).toBeVisible();
    await expect.poll(() => askPlacement(page)).toMatchObject({ selected: "", reachable: true, below: true });
  });

  test("the floating button keeps its name and drops its printed shortcut", async ({ page }) => {
    const editor = await openDocument(page, "We utilize very clear words.");
    await editor.click();
    await editor.press("ControlOrMeta+a");
    const ask = page.getByRole("button", { name: "Ask AI", exact: true });
    await expect(ask).toBeVisible();
    await expect(ask.locator("kbd")).toBeHidden();
    await expect(ask).toHaveAttribute("title", "Suggest an edit to this passage, focused on your selection (Ctrl/⌘ K)");
    await expect(ask).toHaveAccessibleDescription("Suggest an edit to this passage, focused on your selection (Ctrl/⌘ K)");
  });

  test("a wide touch window keeps the printed shortcut in the sheet margin", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const editor = await openDocument(page, "We utilize very clear words.");
    await selectRun(editor, "We utilize");
    const ask = page.getByRole("button", { name: "Ask AI", exact: true });
    await expect(ask.locator("kbd")).toBeVisible();
    await expect.poll(() => askPlacement(page)).toMatchObject({ covered: "", inMargin: true, level: true, reachable: true });
  });
});

for (const action of ["type", "paste"] as const) {
  test(`${action}: save only intentional links, including existing and explicit Markdown links`, async ({ page }) => {
    const existing = "[Read me](https://example.com/docs)";
    const text = " writing here.In order. Keep www.école.fr and mailto:local plain. See http://one.com https://two.com ftp://three.com www.four.com a@five.com and [notes](https://six.com) today.";
    const editor = await openDocument(page, `${existing}\n\nStart${text}\n\nStart`);
    const links = editor.locator("a");
    const parsed = ["http://one.com", "https://two.com", "ftp://three.com", "www.four.com", "a@five.com", "notes"];
    await expect(links).toHaveText(["Read me", ...parsed]);
    await expect(editor.getByRole("link", { name: "Read me" })).toHaveAttribute("href", "https://example.com/docs");
    await editor.getByText("Start", { exact: true }).click();
    await editor.press("End");
    if (action === "type") await editor.pressSequentially(text);
    else await editor.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
    }, text);
    const canonical = "Start writing here.In order. Keep www.école.fr and mailto:local plain. See [http://one.com](http://one.com) [https://two.com](https://two.com) [ftp://three.com](ftp://three.com) [www.four.com](http://www.four.com) [a@five.com](mailto:a@five.com) and [notes](https://six.com) today.";
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!));
    await expect(links).toHaveText(["Read me", ...parsed, ...parsed]);
    await expect.poll(stored).toMatchObject({ markdown: `${existing}\n\n${canonical}\n\n${canonical}` });
    const before = await stored();
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(links).toHaveText(["Read me", ...parsed, ...parsed]);
    expect(await stored()).toEqual(before);
  });
}
