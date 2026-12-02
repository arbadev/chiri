import { expect, test, type Locator, type Page } from "@playwright/test";
import { copy } from "../src/adapters/inbound/editor/copy";
import { selectText } from "./select-text";

// Ctrl/⌘ Enter accepts only a pending suggestion; in any other open bar it does nothing, never Tiptap's line break over the selection.
const stored = (page: Page) => page.evaluate(() => {
  const id = localStorage.getItem("chiri:current-document");
  return JSON.parse(localStorage.getItem(`chiri:document:${id}`) ?? "null") as { markdown: string; revision: number };
});
const state = (editor: Locator, name: string) => expect(editor).toHaveAttribute("data-session-state", name);
const replied = (page: Page) => page.waitForResponse(response => response.url().endsWith("/api/suggestions"));

// README step 3 on the starter note: select "A number of", choose Ask AI, then Improve.
async function improveSelection(page: Page) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const before = await stored(page);
  const paragraph = editor.getByRole("paragraph").filter({ hasText: "seed shelf" });
  await selectText(paragraph, "A number of");
  await page.getByRole("button", { name: "Ask AI", exact: true }).click();
  await page.getByTestId("quick-improve").click();
  return { editor, paragraph, before };
}

test("while the co-author works on selected words, Ctrl/⌘ Enter leaves them and the revision alone, and the reply can be accepted", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  const { editor, paragraph, before } = await improveSelection(page);
  await state(editor, "generating");
  // The asked words are still selected in the focused text, where a line break would replace them.
  await expect(editor).toBeFocused();
  expect(await page.evaluate(() => getSelection()!.toString())).toBe("A number of");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(paragraph).toContainText("A number of neighbors");
  const reply = replied(page);
  await page.keyboard.down("Control");
  await page.keyboard.down("Enter");
  release();
  await reply;
  // Had the key changed the passage, the reply would have arrived out of date.
  await state(editor, "pending");
  await expect(paragraph.getByRole("insertion").filter({ hasText: "Several" })).toBeVisible();
  expect(await stored(page)).toEqual(before);
  // An auto-repeat is not fresh consent to a reply that just arrived.
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await page.keyboard.up("Control");
  await state(editor, "pending");
  expect(await stored(page)).toEqual(before);
  // Once pending, a fresh press accepts.
  await page.keyboard.press("ControlOrMeta+Enter");
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).revision).toBe(before.revision + 1);
  expect((await stored(page)).markdown).toContain("Several neighbors");
});

for (const mod of ["Control", "Meta"] as const) test(`${mod} shortcuts need the exact chord and one press accepts one change`, async ({ page }) => {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const before = await stored(page);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  // Dispatch reserved browser keys without sending the runner to another tab; true means the browser kept its default.
  const unclaimed = (key: string, extra: Pick<KeyboardEventInit, "altKey" | "shiftKey" | "keyCode">) => page.evaluate(({ key, mod, extra }) =>
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: mod === "Control", metaKey: mod === "Meta", ...extra, bubbles: true, cancelable: true })), { key, mod, extra });
  expect(await unclaimed("k", { shiftKey: true })).toBe(true);
  expect(await unclaimed("k", { keyCode: 229 })).toBe(true);
  await state(editor, "idle");
  await page.keyboard.down(mod);
  await page.keyboard.down("k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.getByTestId("cancel").click({ modifiers: [] }); // Control-click on macOS opens a context menu.
  await state(editor, "idle");
  await page.keyboard.down("k");
  await state(editor, "idle");
  await page.keyboard.up("k");
  await page.keyboard.up(mod);
  await page.keyboard.press(`${mod}+k`);
  await page.getByTestId("quick-improve").click();
  await state(editor, "pending");
  expect(await unclaimed("Tab", {})).toBe(true);
  expect(await unclaimed("Enter", { altKey: true })).toBe(true);
  expect(await unclaimed("Enter", { shiftKey: true })).toBe(true);
  await state(editor, "pending");
  expect(await stored(page)).toEqual(before);
  await page.keyboard.down(mod);
  await page.keyboard.down("Enter");
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).revision).toBe(before.revision + 1);
  const accepted = await stored(page);
  await page.keyboard.down("Enter");
  await page.keyboard.up(mod);
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(editor.locator(":scope > p")).toHaveCount(2);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  expect(await stored(page)).toEqual(accepted);
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(async () => (await stored(page)).markdown).toBe(before.markdown);
  await page.keyboard.press(`${mod}+Shift+z`);
  await expect.poll(async () => (await stored(page)).markdown).toBe(accepted.markdown);
  expect((await stored(page)).revision).toBe(before.revision + 3);
});

test("on a suggestion that went out of date, Ctrl/⌘ Enter inserts no line break", async ({ page }) => {
  const reply = replied(page);
  const { editor } = await improveSelection(page);
  await reply;
  await state(editor, "pending");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("!");
  await state(editor, "stale");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.type("?");
  await expect.poll(async () => (await stored(page)).markdown).toContain("A number of!? neighbors");
  await state(editor, "stale");
});

test("after a reply that came back unreadable, Ctrl/⌘ Enter inserts no line break; in the field it sends nothing, and Enter sends", async ({ page }) => {
  await page.route("**/api/suggestions", route => route.fulfill({ body: "not json" }), { times: 1 });
  const { editor } = await improveSelection(page);
  await state(editor, "failed");
  await expect(page.getByTestId("failure-message")).toHaveText(copy["error.invalidOutput"]);
  await page.keyboard.press("ArrowRight");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.type("?");
  await expect.poll(async () => (await stored(page)).markdown).toContain("A number of? neighbors");
  await state(editor, "failed");
  // Had Ctrl/⌘ Enter sent the field's "Improve", the field would be gone and the first request would carry it.
  const sent: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.postDataJSON().instruction); });
  const field = page.getByTestId("refine");
  await expect(field).toHaveValue("Improve");
  await field.press("ControlOrMeta+Enter");
  await field.fill("Shorten");
  const reply = replied(page);
  await field.press("Enter");
  await reply;
  expect(sent).toEqual(["Shorten"]);
});
