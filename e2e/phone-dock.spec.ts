import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

async function open(page: Page, markdown?: string) {
  if (markdown !== undefined) await page.addInitScript(markdown => {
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

const settled = (editor: Locator) => editor.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => null))));

/** Put a passage as low as it can end while the asking dock leaves it in view: one gap above that dock, less a pixel. */
async function lowOnScreen(page: Page, editor: Locator, passage: Locator) {
  const line = await passage.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  await passage.tap({ position: { x: 4, y: line / 2 } });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(editor).toHaveAttribute("data-session-state", "prompting");
  await settled(editor);
  const end = await page.locator(".action-bar").evaluate(bar =>
    bar.getBoundingClientRect().top - parseFloat(getComputedStyle(bar.closest(".ProseMirror-widget")!).marginBlockStart)) - 1;
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await passage.evaluate((el, end) => scrollBy(0, el.getBoundingClientRect().bottom - end), end);
  expect(Math.abs(await passage.evaluate(el => el.getBoundingClientRect().bottom) - end)).toBeLessThan(1);
}

/** Tap at the passage's end, far from the earlier tap, which the editor would otherwise read as a double tap on a word;
 * ask, which leaves the page where it is; and measure once the reply has settled. */
async function ask(page: Page, editor: Locator, passage: Locator, action: string) {
  const { width, height } = (await passage.boundingBox())!;
  await passage.tap({ position: { x: width - 3, y: height - 3 } });
  const asked = await page.evaluate(() => scrollY);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(editor).toHaveAttribute("data-session-state", "prompting");
  expect(await page.evaluate(() => scrollY)).toBe(asked);
  await page.getByTestId(action).tap();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await settled(editor);
  return passage.evaluate((el, asked) => {
    const bar = document.querySelector(".action-bar")!, { top, bottom } = el.getBoundingClientRect();
    return {
      docked: getComputedStyle(bar).position === "fixed", scrolled: scrollY - asked, dock: bar.getBoundingClientRect().top,
      header: document.querySelector("header")!.getBoundingClientRect().bottom, top, bottom, change: el.querySelector("del, ins")!.getClientRects()[0]!.top,
    };
  }, asked);
}

/** The taller dock would have covered the passage; the page moved, and by the overlap alone: the passage ends where the
 * dock begins, its start and first change still below the header. */
function liftedByTheOverlap(place: Awaited<ReturnType<typeof ask>>) {
  expect(place.docked).toBe(true);
  expect(place.scrolled).toBeGreaterThan(0);
  expect(place.bottom).toBeLessThanOrEqual(place.dock);
  expect(place.dock - place.bottom).toBeLessThan(1);
  expect(place.top).toBeGreaterThanOrEqual(place.header);
  expect(place.change).toBeGreaterThanOrEqual(place.header);
}

test("on a touch phone, a reply's taller dock lifts a passage already low on screen by the overlap alone", async ({ page }) => {
  // The validator's steps on the starter, with the seed-shelf paragraph as low as asking allows: tap, Ctrl/⌘ K, Fix tone.
  const editor = await open(page), seed = editor.getByRole("paragraph").filter({ hasText: "seed shelf by" });
  await lowOnScreen(page, editor, seed);
  liftedByTheOverlap(await ask(page, editor, seed, "quick-tone"));
});

test("on a touch phone, a reply's taller dock over a short passage's first change lifts it by the overlap, not under the header", async ({ page }) => {
  const filler = Array(12).fill("An unchanged paragraph that sits above the passage.");
  const editor = await open(page, [...filler, "We utilize very clear words.", ...filler.slice(0, 6)].join("\n\n"));
  // By place: once the reply shows, the paragraph's text holds the proposed words as well.
  const passage = editor.getByRole("paragraph").nth(filler.length);
  await expect(passage).toHaveText("We utilize very clear words.");
  await lowOnScreen(page, editor, passage);
  liftedByTheOverlap(await ask(page, editor, passage, "quick-improve"));
});
