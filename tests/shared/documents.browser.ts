import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { copy } from "../../src/adapters/inbound/editor/copy";

const editor = (page: Page) => page.getByTestId("editor");
const saved = (page: Page) => expect(editor(page)).toHaveAttribute("data-save-state", "saved");

test("isolated browsers share a document; reload sees saves, stale edits stay in their own tab", async ({ page: a, browser, baseURL }) => {
  await a.goto(`/d/${randomUUID()}`);
  await expect(a.getByRole("main")).toContainText(copy["missing.shared"]);
  await a.getByRole("button", { name: copy["documents.new"], exact: true }).click();
  await saved(a);
  const name = `Shared ${randomUUID()}`;
  await a.keyboard.insertText(name);
  await expect(editor(a)).toHaveText(name);
  await saved(a);
  const isolated = await browser.newContext({ baseURL: baseURL! });
  try {
    const b = await isolated.newPage();
    await b.goto(a.url());
    await saved(b);
    await expect(editor(b)).toHaveText(name);
    await a.keyboard.insertText(" - first save");
    await saved(a);
    await b.reload();
    await saved(b);
    await expect(editor(b)).toHaveText(`${name} - first save`);
    await a.keyboard.insertText(" - winner");
    await saved(a);
    await editor(b).press("ControlOrMeta+End");
    await b.keyboard.insertText(" - keep my draft");
    const conflict = b.getByRole("banner").getByRole("alert");
    await expect(conflict).toHaveText(copy["save.conflict"]);
    const draft = `${name} - first save - keep my draft`;
    await expect(editor(b)).toHaveText(draft);
    await a.reload();
    await saved(a);
    await expect(editor(a)).toHaveText(`${name} - first save - winner`);
    b.once("dialog", dialog => dialog.accept());
    await b.reload();
    await expect(conflict).toHaveText(copy["save.conflict"]);
    await expect(editor(b)).toHaveText(draft);
  } finally { await isolated.close(); }
});

test("a server read failure never opens an editable starter or claims a document is missing", async ({ page }) => {
  await page.route("**/api/documents**", route => route.abort());
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("heading")).toHaveText(copy["documents.sharedUnreadable"]);
  await expect(editor(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+o");
  await expect(page.getByRole("dialog")).toContainText(copy["documents.sharedUnreadable"]);
});
