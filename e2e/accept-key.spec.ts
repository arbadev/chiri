import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { selectText } from "./select-text";

// Ctrl/⌘ Enter accepts only a pending suggestion; in any other open bar it does nothing, never Tiptap's line break over the selection.
const stored = (page: Page) => page.evaluate(() => {
  const id = localStorage.getItem("chiri:current-document");
  return JSON.parse(localStorage.getItem(`chiri:document:${id}`) ?? "null") as { markdown: string; revision: number };
});
const state = (editor: Locator, name: string) => expect(editor).toHaveAttribute("data-session-state", name);
const replied = (page: Page) => page.waitForResponse(response => response.url().endsWith("/api/suggestions"));
const markdown = (editor: Locator) => editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.getMarkdown());

for (const [route, select, clickAsk, quick] of [
  ["Ask AI button and typed instruction", true, true, false],
  ["selected text and Ctrl/⌘ K", true, false, false],
  ["caret and Ctrl/⌘ K", false, false, false],
  ["quick action on selected text", true, true, true],
] as const) test(`${route}: plain keys stay with the request and the follow-up, not the passage`, async ({ page }) => {
  const sent: string[] = [];
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => {
    sent.push(route.request().postDataJSON().instruction);
    await held;
    await route.continue();
  });
  try {
    await page.goto("/");
    const editor = page.getByTestId("editor");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await editor.locator(":scope > h1").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText("Notes from the shelf.");
    await page.keyboard.press("Enter");
    const passage = "We are able to make use of the shelf in order to start a row. Keep the packets dry.";
    await page.keyboard.type(passage);
    await expect(editor.locator(":scope > :last-child")).toHaveText(passage);
    await expect.poll(async () => (await stored(page)).markdown).toContain(passage);
    const before = await stored(page), text = await markdown(editor);
    if (select) await selectText(editor.locator(":scope > p").last(), passage);
    if (clickAsk) await page.getByTestId("ask").click();
    else await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByTestId("prompt")).toBeFocused();
    if (quick) await page.getByTestId("quick-improve").click();
    else {
      await page.keyboard.type("Improve");
      await page.keyboard.press("Enter");
    }
    await state(editor, "generating");
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    expect(await markdown(editor)).toBe(text);
    release();
    await state(editor, "pending");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Delete");
    const refine = page.getByTestId("refine"), accept = page.getByTestId("accept");
    await expect(refine).toBeFocused();
    await expect(accept).toBeEnabled();
    expect(await markdown(editor)).toBe(text);
    expect(await stored(page)).toEqual(before);
    await page.keyboard.type("shorter");
    await page.keyboard.press("Enter");
    await expect(editor.getByRole("deletion").filter({ hasText: "Keep the packets dry." })).toBeVisible();
    await state(editor, "pending");
    await expect(refine).toBeFocused();
    await expect(accept).toBeEnabled();
    expect(sent).toEqual([quick ? "/improve" : "Improve", "shorter"]);
    expect(await markdown(editor)).toBe(text);
    expect(await stored(page)).toEqual(before);
  } finally { release(); }
});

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

test("Shift+Tab returns a caret to the text, not the original selection or a held Enter", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  try {
    const { editor } = await improveSelection(page);
    const text = await markdown(editor);
    await state(editor, "generating");
    await page.keyboard.down("Enter");
    await page.keyboard.press("Shift+Tab");
    await expect(editor).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    expect(await markdown(editor)).toBe(text);
    release();
    await state(editor, "pending");
    await expect(editor).toBeFocused();
    await page.keyboard.press("Backspace");
    await state(editor, "stale");
    expect(await markdown(editor)).toBe(text.replace("A number of neighbors", "A number o neighbors"));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await state(editor, "idle");
    await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
  } finally { release(); }
});

test("Shift-click into the manuscript can extend the original selection", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  try {
    const { editor } = await improveSelection(page);
    await state(editor, "generating");
    const { left, top, bottom } = await editor.evaluate(el => {
      const { view, state } = (el as TiptapEditorHTMLElement).editor!;
      return view.coordsAtPos(state.selection.to + " neighbors".length);
    });
    await page.keyboard.down("Shift");
    await page.mouse.click(left, (top + bottom) / 2);
    await page.keyboard.up("Shift");
    await expect(editor).toBeFocused();
    await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe("A number of neighbors");
    await page.keyboard.press("Backspace");
    release();
    await state(editor, "stale");
    expect(await markdown(editor)).not.toContain("A number of neighbors");
  } finally { release(); }
});

for (const [instruction, interrupted] of [["shorter", "generating"], ["fail:GeneratorUnavailable", "failed"]] as const) {
  test(`Esc from ${interrupted} refinement returns a writing caret while restoring the previous change`, async ({ page }) => {
    const { editor } = await improveSelection(page);
    await state(editor, "pending");
    const sent = await markdown(editor);
    let release = () => {};
    if (interrupted === "generating") {
      const held = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
    }
    try {
      await page.keyboard.type(instruction);
      await page.keyboard.press("Enter");
      await state(editor, interrupted);
      await page.keyboard.press("Escape");
      await state(editor, "pending");
      await expect(page.getByTestId("accept")).toBeEnabled();
      await expect(editor).toBeFocused();
      await page.keyboard.press("Backspace");
      await state(editor, "stale");
      expect(await markdown(editor)).toBe(sent.replace("A number of neighbors", "A number o neighbors"));
    } finally { release(); }
  });
}

test("the documents slip returns the keyboard to Refine when the suggestion arrived while it was open", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  try {
    const { editor } = await improveSelection(page);
    const sent = await markdown(editor);
    await state(editor, "generating");
    await page.keyboard.press("ControlOrMeta+o");
    const slip = page.getByRole("dialog", { name: copy["documents.label"] });
    const field = slip.getByRole("combobox", { name: copy["documents.find"] });
    await expect(field).toBeFocused();
    release();
    await state(editor, "pending");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(slip).toHaveCount(0);
    await expect(page.getByTestId("refine")).toBeFocused();
    await page.keyboard.type("shorter");
    await page.keyboard.press("Enter");
    await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: trimmed a closing phrase.");
    expect(await markdown(editor)).toBe(sent);
  } finally { release(); }
});

test("while the co-author works on selected words, Ctrl/⌘ Enter leaves them and the revision alone, and the reply can be accepted", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  const { editor, paragraph, before } = await improveSelection(page);
  await state(editor, "generating");
  // The bar now owns the keys; the asked words are still selected in the manuscript's state.
  await expect(page.locator(".action-bar")).toBeFocused();
  expect(await editor.evaluate(el => {
    const { doc, selection } = (el as TiptapEditorHTMLElement).editor!.state;
    return doc.textBetween(selection.from, selection.to);
  })).toBe("A number of");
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
  await page.keyboard.press("Shift+Tab");
  await expect(editor).toBeFocused();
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
  await page.keyboard.press("Shift+Tab");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.type("?");
  await expect.poll(async () => (await stored(page)).markdown).toContain("A number of? neighbors");
  await state(editor, "failed");
  // Had Ctrl/⌘ Enter sent the field's "/improve", the field would be gone and the first request would carry it.
  const sent: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.postDataJSON().instruction); });
  const field = page.getByTestId("refine");
  await expect(field).toHaveValue("/improve");
  await field.press("ControlOrMeta+Enter");
  await field.fill("Shorten");
  const reply = replied(page);
  await field.press("Enter");
  await reply;
  expect(sent).toEqual(["Shorten"]);
});
