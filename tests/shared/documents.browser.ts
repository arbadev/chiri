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

const original = "We utilize very clear words.";
const proposalDocument = `# Proposal\n\n${original}\n\nNotes.`;
async function pending(page: Page, id: string) {
  await page.goto(`/d/${id}`);
  await saved(page);
  await editor(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
}

test("a clean shared Accept meets another browser's write without changing the manuscript or closing the bar", async ({ page: a, browser, request, baseURL }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  await pending(a, id);
  const isolated = await browser.newContext({ baseURL: baseURL! });
  try {
    const b = await isolated.newPage();
    await b.goto(`/d/${id}`);
    await saved(b);
    await editor(b).locator("p").last().click();
    await b.keyboard.press("End");
    await b.keyboard.insertText(" Another browser saved this.");
    await saved(b);
    const winner = { id, markdown: `${proposalDocument} Another browser saved this.`, revision: 1 };
    expect(await (await request.get(address)).json()).toEqual(winner);
    await a.getByTestId("accept").click();
    await expect(a.getByRole("banner").getByRole("alert")).toHaveText(copy["save.conflict"]);
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    await expect(a.getByTestId("accept")).toBeDisabled();
    await expect(editor(a)).toHaveAttribute("data-revision", "0");
    await a.getByTestId("reject").click();
    await expect(editor(a).locator("p").first()).toHaveText(original);
    await expect(editor(a).locator("p").last()).toHaveText("Notes.");
    expect(await (await request.get(address)).json()).toEqual(winner);
    await a.reload();
    await saved(a);
    await expect(editor(a)).toHaveAttribute("data-revision", "1");
    await expect(editor(a).locator("p").last()).toHaveText("Notes. Another browser saved this.");
  } finally { await isolated.close(); }
});

for (const change of ["type", "reject", "later writer", "offline", "offline type", "offline reject"] as const) {
  test(`a shared Accept with its response held: ${change}`, async ({ page, request }) => {
    const id = randomUUID(), address = `/api/documents/${id}`, offline = change.startsWith("offline");
    const typed = change.endsWith("type") || change === "later writer" ? " My new sentence." : "", rejected = change.endsWith("reject");
    expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
    await pending(page, id);
    const sent = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    await page.route(`**${address}`, async route => {
      const response = offline ? null : await route.fetch();
      sent.resolve();
      await release.promise;
      if (response) await route.fulfill({ response }); else await route.abort();
    }, offline ? {} : { times: 1 });
    await page.getByTestId("accept").click();
    await sent.promise;
    try {
      await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
      await expect(editor(page)).toHaveAttribute("data-revision", "0");
      if (typed) {
        await editor(page).locator(":scope > p").last().click();
        await page.keyboard.press("End");
        await page.keyboard.insertText(typed);
      } else if (rejected) await page.getByTestId("reject").click();
      if (change === "later writer") expect((await request.put(address, { data: {
        document: { id, markdown: "# Later writer", revision: 2 }, expectedRevision: 1,
      } })).status()).toBe(200);
    } finally { release.resolve(); }
    if (change === "later writer" || offline) {
      await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy[offline ? "save.sharedUnavailable" : "save.conflict"]);
      if (!rejected) await expect(page.getByTestId("accept")).toBeDisabled();
    } else await saved(page);
    await expect(editor(page)).toHaveAttribute("data-session-state", rejected ? "idle" : "pending");
    if (!rejected) await page.getByTestId("reject").click();
    await expect(editor(page).locator("p").first()).toHaveText(original);
    await expect(editor(page).locator("p").last()).toHaveText(`Notes.${typed}`);
    expect(await (await request.get(address)).json()).toEqual({ id,
      markdown: change === "later writer" ? "# Later writer" : proposalDocument + (offline ? "" : typed), revision: offline ? 0 : 2 });
  });
}

for (const action of ["reload before acknowledgement", "lost acknowledgement", "reject then lose acknowledgement", "lose acknowledgement then reject", "reject and retry offline"] as const) {
  test(`a committed shared Accept: ${action}`, async ({ page, request }) => {
    const id = randomUUID(), address = `/api/documents/${id}`;
    expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
    await pending(page, id);
    const committed = Promise.withResolvers<void>(), drop = Promise.withResolvers<void>();
    await page.route(`**${address}`, async route => {
      await route.fetch();
      committed.resolve();
      await drop.promise;
      await route.abort();
    }, { times: 1 });
    await page.getByTestId("accept").click();
    try {
      await committed.promise;
      const stored = await (await request.get(address)).json();
      expect(stored.revision).toBe(1);
      expect(stored.markdown).not.toBe(proposalDocument);
      const rejected = action.includes("reject");
      if (action === "reject then lose acknowledgement") await page.getByTestId("reject").click();
      if (action !== "reload before acknowledgement") {
        drop.resolve();
        await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.sharedUnavailable"]);
        if (rejected && action !== "reject then lose acknowledgement") await page.getByTestId("reject").click();
        if (action === "reject and retry offline") {
          await page.route(`**${address}`, route => route.abort(), { times: 1 });
          await editor(page).locator("p").last().click();
          await page.keyboard.press("End");
          await page.keyboard.insertText("!");
          await expect.poll(() => page.evaluate(id => sessionStorage.getItem(`chiri:shared-pending:${id}`), id)).toContain("Notes.!");
          // A refused ordinary save, then returning to the old text, cannot confirm the earlier PUT.
          await page.keyboard.press("Backspace");
          await page.keyboard.press("ControlOrMeta+o");
          await page.getByRole("option", { name: copy["documents.new"], exact: true }).click();
          await page.getByRole("button", { name: copy["leave.stay"] }).click();
        }
      }
      page.once("dialog", dialog => dialog.accept());
      await page.reload();
      await expect(editor(page)).toHaveAttribute("data-save-state", rejected ? "conflict" : "saved");
      await expect(editor(page)).toHaveAttribute("data-revision", rejected ? "0" : "1");
      await expect(editor(page).locator("p").first()).toHaveText(rejected ? original : stored.markdown.split("\n\n")[1]);
      expect(await (await request.get(address)).json()).toEqual(stored);
    } finally { drop.resolve(); }
  });
}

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
