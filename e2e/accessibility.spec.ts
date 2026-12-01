import { expect, test } from "@playwright/test";
import { copy } from "../src/adapters/inbound/editor/copy";

test("a writer can hear a suggestion, review it and accept without leaving the keyboard", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: copy["document.label"] });
  const announcement = page.getByRole("main").locator('[role="status"][aria-live="polite"]');
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expect(announcement).toBeEmpty();
  await page.keyboard.press("Tab");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("We utilize very clear words.");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("Next paragraph.");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("textbox", { name: copy["ask.placeholder"] })).toBeFocused();
  await page.keyboard.insertText("Improve");
  await page.keyboard.press("Enter");

  await expect(announcement).toHaveText("Suggestion ready: Demo mode: tightened the wording.");
  await expect(editor.getByRole("deletion").first()).toBeVisible();
  await expect(editor.getByRole("insertion").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: copy["pending.refine.placeholder"] })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: copy["pending.accept"] })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor).toBeFocused();
  await expect(announcement).toBeEmpty();
  await page.keyboard.insertText(" Still writing.");
  await expect(editor.locator(":scope > :first-child")).toHaveText("We use clear words. Still writing.");
  await expect(editor.locator(":scope > :last-child")).toHaveText("Next paragraph.");
});

test("accept keeps an interior caret between distant edits in a long paragraph", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: copy["document.label"] });
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ControlOrMeta+a");
  const notes = "notes ".repeat(450);
  await page.keyboard.insertText(`We utilize maps carefully ${notes}in order to travel.`);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < "We utilize m".length; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.insertText("Improve");
  await page.keyboard.press("Enter");
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("|");
  await expect(editor).toHaveText(`We use m|aps carefully ${notes}to travel.`);
});
