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
    const draft = `${name} - first save - keep my draft`;
    await editor(b).fill(draft);
    const conflict = b.getByRole("banner").getByRole("alert");
    await expect(conflict).toHaveText(copy["save.conflict"]);
    await expect(editor(b)).toHaveText(draft);
    await a.reload();
    await saved(a);
    await expect(editor(a)).toHaveText(`${name} - first save - winner`);
    b.once("dialog", dialog => dialog.accept());
    await b.reload();
    await expect(conflict).toHaveText(copy["save.conflict"]);
    await expect(editor(b)).toHaveText(draft);
    await b.route("**/api/documents/*", route => route.abort());
    b.once("dialog", dialog => dialog.accept());
    await b.reload();
    await expect(b.getByRole("heading", { name: copy["documents.sharedUnreadable"] })).toBeVisible();
    const rescue = b.getByRole("textbox", { name: copy["save.copyDraft"] });
    await expect(rescue).toHaveValue(`# ${draft}`);
    await expect(rescue).not.toBeEditable();
    await expect(editor(b)).toHaveCount(0);
    const id = new URL(a.url()).pathname.slice(3);
    await b.goto(`/d/${id.toUpperCase()}`);
    await expect(rescue).toHaveValue(`# ${draft}`);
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

test("failed shared creation leaves the current document with a visible notice", async ({ page }) => {
  await page.goto("/");
  await saved(page);
  const from = page.url(), text = await editor(page).innerText();
  await page.route("**/api/documents", route => route.request().method() === "POST" ? route.abort() : route.continue());
  const listed = page.waitForResponse(r => r.url().endsWith("/api/documents") && r.status() === 200);
  await page.keyboard.press("ControlOrMeta+o");
  await listed;
  const name = `Not created ${randomUUID()}`;
  await page.getByRole("combobox").fill(name);
  await page.getByRole("option", { name: copy["documents.newNamed"].replace("{title}", name) }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(copy["documents.createFailed"]);
  await expect(page).toHaveURL(from);
  await expect(editor(page)).toHaveText(text, { useInnerText: true });
});

test("leaving an unsaved draft does not discard edits typed while a shared creation waits", async ({ page, request }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "# Source" } })).status()).toBe(201);
  await page.goto(`/d/${id}`);
  await saved(page);
  expect((await request.put(address, { data: { document: { id, revision: 1, markdown: "# Winner" }, expectedRevision: 0 } })).status()).toBe(200);
  await editor(page).fill("First unsaved text");
  await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.conflict"]);
  const hold = Promise.withResolvers<void>();
  await page.route("**/api/documents", async route => {
    if (route.request().method() === "POST") await hold.promise;
    await route.continue();
  });
  await page.keyboard.press("ControlOrMeta+o");
  const name = `New ${randomUUID()}`;
  await page.getByRole("combobox").fill(name);
  await page.getByRole("option", { name: copy["documents.newNamed"].replace("{title}", name) }).click();
  const posting = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/api/documents"));
  await page.getByRole("button", { name: copy["leave.leave"] }).click();
  await posting;
  const latest = "Typed after leave permission";
  await editor(page).fill(latest);
  hold.resolve();
  await page.getByRole("button", { name: copy["leave.stay"] }).click();
  await expect(page).toHaveURL(new RegExp(`/d/${id}$`));
  await expect(editor(page)).toHaveText(latest);
  page.once("dialog", dialog => dialog.accept());
  await page.reload();
  await expect(editor(page)).toHaveText(latest);
});

test("a late response for an abandoned address cannot reset the last-opened pointer", async ({ page, request }) => {
  const a = randomUUID(), b = randomUUID();
  for (const id of [a, b]) expect((await request.post("/api/documents", { data: { id, markdown: `# ${id}`, revision: 0 } })).status()).toBe(201);
  await page.goto(`/d/${a}`);
  await saved(page);
  await page.keyboard.press("ControlOrMeta+o");
  await page.getByRole("combobox").fill(b);
  await page.getByRole("option").getByText(b, { exact: true }).click();
  await expect(editor(page)).toHaveText(b);
  const hold = Promise.withResolvers<void>();
  await page.route(`**/api/documents/${a}`, async route => { await hold.promise; await route.continue(); });
  const started = page.waitForRequest(r => r.url().endsWith(`/api/documents/${a}`));
  const finished = page.waitForEvent("requestfinished", r => r.url().endsWith(`/api/documents/${a}`));
  await page.goBack();
  await started;
  const missing = `/d/${randomUUID()}`;
  // Move the address before the pending response arrives. No successful next open can repair a wrong pointer.
  await page.evaluate(path => { history.pushState(null, "", path); window.dispatchEvent(new PopStateEvent("popstate")); }, missing);
  hold.resolve();
  await finished;
  await expect(page.getByRole("main")).toContainText(copy["missing.shared"]);
  await page.goto("/");
  await expect(editor(page)).toHaveText(b);
  await expect(page).toHaveURL(new RegExp(`/d/${b}$`));
});
