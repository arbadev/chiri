import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

/** The lowest a passage can end while the asking dock leaves it in view: one gap above that dock. */
const lowest = (page: Page) => page.locator(".action-bar").evaluate(bar =>
  bar.getBoundingClientRect().top - parseFloat(getComputedStyle(bar.closest(".ProseMirror-widget")!).marginBlockStart));

test("on a touch phone, a reply's taller dock lifts a passage already low on screen by the overlap alone", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const seed = editor.getByRole("paragraph").filter({ hasText: "seed shelf by" });
  const line = await seed.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  // Learn where the asking dock stands, then put the paragraph's end just above its reach.
  await seed.tap({ position: { x: 4, y: line / 2 } });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(editor).toHaveAttribute("data-session-state", "prompting");
  const end = await lowest(page);
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await seed.evaluate((el, end) => scrollBy(0, el.getBoundingClientRect().bottom - end), end - 1);
  // The validator's case: tap in the paragraph, Ctrl/⌘ K, Fix tone. Asking leaves the page where it is. The tap lands at the
  // paragraph's end, far from the first, which the editor would otherwise read as a double tap on a word.
  const { width, height } = (await seed.boundingBox())!;
  await seed.tap({ position: { x: width - 3, y: height - 3 } });
  const asked = await page.evaluate(() => scrollY);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(editor).toHaveAttribute("data-session-state", "prompting");
  expect(await page.evaluate(() => scrollY)).toBe(asked);
  await page.getByTestId("quick-tone").tap();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await editor.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => null))));
  const place = await seed.evaluate(el => {
    const bar = document.querySelector(".action-bar")!, dock = bar.getBoundingClientRect(), passage = el.getBoundingClientRect();
    const change = el.querySelector("del, ins")!.getClientRects()[0]!;
    return {
      docked: getComputedStyle(bar).position === "fixed", scrolled: scrollY,
      header: document.querySelector("header")!.getBoundingClientRect().bottom, dockTop: dock.top, top: passage.top, bottom: passage.bottom, change: change.top,
    };
  });
  expect(place.docked).toBe(true);
  // The taller dock would have covered the last line; the page moved, and by the overlap alone: the line ends where the dock begins.
  expect(place.scrolled).toBeGreaterThan(asked);
  expect(place.bottom).toBeLessThanOrEqual(place.dockTop);
  expect(place.dockTop - place.bottom).toBeLessThan(1);
  // The rest of the passage and its first change stay below the header.
  expect(place.top).toBeGreaterThanOrEqual(place.header);
  expect(place.change).toBeGreaterThanOrEqual(place.header);
});
