import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../../src/adapters/inbound/editor/copy";
import { storedHistory } from "./history";
import { label, mine, original as storedPassage, pens, sentence, storedPassageWins } from "../../e2e/collaboration-helpers";

// The slip under this writer's own entry in the header, where they set their name.
const slip = (page: Page) => page.getByRole("dialog", { name: copy["collab.name"] });

const editor = (page: Page) => page.getByTestId("editor");
const saved = (page: Page) => expect(editor(page)).toHaveAttribute("data-save-state", "saved");
const connected = (page: Page) => expect(editor(page)).toHaveAttribute("data-collab", "connected");
const text = (page: Page) => editor(page).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.doc.textContent);
const backups = (page: Page, id: string) => page.evaluate(id => Object.keys(localStorage).filter(key => key.startsWith(`chiri:shared-backup:${id}:`))
  .map(key => JSON.parse(localStorage.getItem(key)!)), id);

test("isolated browsers share a document; reload sees saves; their edits merge, and a refused draft stays in its own tab", async ({ page: a, browser, baseURL }) => {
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
    // ENG-10: writers of one history merge. B gets A's words without a reload; B's later edit reaches A, not a conflict.
    await expect(editor(b)).toHaveText(`${name} - first save - winner`);
    const draft = `${name} - first save - keep my draft`;
    await editor(b).fill(draft);
    await saved(b);
    await expect(editor(b)).toHaveText(draft);
    await expect(editor(a)).toHaveText(draft);
    await a.reload();
    await saved(a);
    await expect(editor(a)).toHaveText(draft);
    // A draft the server refused stays in its tab, shown read-only to copy when reading fails as well. B's caret is
    // still where fill left it, at the end.
    await b.route("**/api/documents/*", route => route.request().method() === "PUT" ? route.abort() : route.fallback());
    await b.keyboard.insertText(" - unsaved");
    const refused = b.getByRole("banner").getByRole("alert");
    await expect(refused).toHaveText(copy["save.sharedUnavailable"]);
    await b.route("**/api/documents/*", route => route.abort());
    b.once("dialog", dialog => dialog.accept());
    await b.reload();
    await expect(b.getByRole("heading", { name: copy["documents.sharedUnreadable"] })).toBeVisible();
    const rescue = b.getByRole("textbox", { name: copy["save.copyDraft"] });
    await expect(rescue).toHaveValue(`# ${draft} - unsaved`);
    await expect(rescue).not.toBeEditable();
    await expect(editor(b)).toHaveCount(0);
    const id = new URL(a.url()).pathname.slice(3);
    await b.goto(`/d/${id.toUpperCase()}`);
    await expect(rescue).toHaveValue(`# ${draft} - unsaved`);
  } finally { await isolated.close(); }
});

const original = "We utilize very clear words.";
const proposalDocument = `# Proposal\n\n${original}\n\nNotes.`;
async function propose(page: Page) {
  await editor(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
}
async function pending(page: Page, id: string) {
  await page.goto(`/d/${id}`); await saved(page); await propose(page);
}

// AI-6: a command runs the same in shared storage, and neither its slash nor its pending change reaches the server before Accept.
test("a slash command on a selection runs in shared storage, and only Accept stores its change", async ({ page, request }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  await page.goto(`/d/${id}`); await saved(page); await connected(page);
  const paragraph = editor(page).locator("p").first();
  await paragraph.click();
  await paragraph.evaluate(el => { const node = el.firstChild!, at = node.textContent!.indexOf("utilize"); getSelection()!.setBaseAndExtent(node, at, node, at + 7); });
  await page.keyboard.type("/im");
  await expect(page.getByRole("combobox")).toHaveValue("/im");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText([/^Improve/]);
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
  expect((await (await request.get(address)).json()).markdown).toBe(proposalDocument);
  await page.getByTestId("accept").click();
  await expect(editor(page)).toHaveAttribute("data-session-state", "idle");
  await expect.poll(async () => (await (await request.get(address)).json()).markdown).toBe("# Proposal\n\nWe use clear words.\n\nNotes.");
});

test("Accept checks the other browser's stored passage before their live edit arrives", async ({ page, browser, request, baseURL }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: storedPassage } })).status()).toBe(201);
  const isolated = await browser.newContext({ baseURL: baseURL! });
  try {
    await storedPassageWins(page, await isolated.newPage(), `/d/${id}`, async () => {
      const { markdown, revision, sync } = await (await request.get(`${address}?history`)).json(); return { markdown, revision, sync };
    });
  } finally { await isolated.close(); }
});

test("a clean shared Accept meets another browser's write and merges with it", async ({ page: a, browser, request, baseURL }) => {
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
    const winner = `${proposalDocument} Another browser saved this.`;
    expect((await (await request.get(address)).json()).markdown).toBe(winner);
    // ENG-10: the edit elsewhere reaches A and leaves its suggestion pending; Accept then merges instead of conflicting.
    await expect(editor(a).locator("p").last()).toHaveText("Notes. Another browser saved this.");
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    await a.getByTestId("accept").click();
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    await saved(a);
    const accepted = await editor(a).locator("p").first().innerText();
    expect(accepted).not.toBe(original);
    await expect(editor(b).locator("p").first()).toHaveText(accepted);
    const merged = `# Proposal\n\n${accepted}\n\nNotes. Another browser saved this.`;
    await expect.poll(async () => (await (await request.get(address)).json()).markdown).toBe(merged);
    await a.reload();
    await saved(a);
    await expect(editor(a).locator("p").first()).toHaveText(accepted);
    await expect(editor(a).locator("p").last()).toHaveText("Notes. Another browser saved this.");
  } finally { await isolated.close(); }
});

test("a clean shared conflict after Undo opens the saved words at the same address in a fresh tab", async ({ page: a, context, request }) => {
  const id = randomUUID(), address = `/d/${id}`;
  // ENG-10: tabs of one history merge. As in browser storage, only a tab that reads a history it cannot merge conflicts.
  await context.route("**/api/collaboration/**", route => route.abort());
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  const b = await context.newPage();
  await a.goto(address);
  await b.goto(address);
  await saved(b);
  await saved(a);
  await b.route(url => url.pathname === `/api/documents/${id}` && url.searchParams.has("history"), async route =>
    route.fulfill({ json: { ...await (await route.fetch()).json(), sync: "AAAA" } }));
  await editor(a).locator("p").last().click();
  await a.keyboard.press("End");
  await a.keyboard.insertText(" Newest saved words.");
  await expect(editor(a)).toHaveAttribute("data-revision", "1");
  await editor(b).locator("p").last().click();
  await b.keyboard.insertText("My edit.");
  const notice = b.getByRole("banner").getByRole("alert");
  await expect(notice).toHaveText(copy["save.conflict"]);
  await b.keyboard.press("ControlOrMeta+z");
  await expect(editor(b).locator("p").last()).toHaveText("Notes.");
  await expect(notice).toHaveText(copy["save.conflictClean"]);
  const fresh = await context.newPage();
  await fresh.goto(b.url());
  await expect(editor(fresh)).toHaveAttribute("data-revision", "1");
  await expect(editor(fresh).locator("p").last()).toHaveText("Notes. Newest saved words.");
  await expect(editor(b)).toHaveAttribute("data-revision", "0");
});

test("a recovered shared draft without its history is kept to copy, and the committed text opens and saves on", async ({ page, request }) => {
  const id = randomUUID(), winner = "Saved by the other writer.", draft = "My recovered draft.";
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "Prior saved words." } })).status()).toBe(201);
  expect((await request.put(`/api/documents/${id}`, { data: {
    document: { id, markdown: winner, revision: 1 }, expectedRevision: 0,
  } })).status()).toBe(200);
  await page.addInitScript(({ id, draft }) => {
    sessionStorage.setItem(`chiri:shared-pending:${id}`, JSON.stringify({ id, markdown: draft, revision: 0 }));
  }, { id, draft });
  await page.goto(`/d/${id}`);
  const sheet = editor(page);
  // ENG-10: as in browser storage, a tab draft kept without its history is not a conflict. It stays in this browser
  // and is offered to copy, and the sheet opens the committed history and saves on.
  await saved(page);
  await expect(sheet).toHaveText(winner);
  await expect(page.getByRole("textbox", { name: copy["save.copyDraft"] })).toHaveValue(draft);
  expect(await backups(page, id)).toEqual([{ id, markdown: draft }]);
  await sheet.locator("p").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(winner);
  await expect(sheet).toHaveText(winner);
  await page.keyboard.type(" A note.");
  await expect(sheet).toHaveText(`${winner} A note.`);
  await expect.poll(async () => (await (await request.get(`/api/documents/${id}`)).json()).markdown).toBe(`${winner} A note.`);
  await saved(page);
  await expect(sheet).toHaveAttribute("data-revision", String((await (await request.get(`/api/documents/${id}`)).json()).revision));
});

for (const change of ["type", "reject", "offline", "offline type", "offline reject"] as const) {
  test(`a shared Accept with its response held: ${change}`, async ({ page, request }) => {
    const id = randomUUID(), address = `/api/documents/${id}`, offline = change.startsWith("offline");
    const typed = change.endsWith("type") ? " My new sentence." : "", rejected = change.endsWith("reject");
    expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
    await pending(page, id);
    const sent = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    await page.route(`**${address}`, async route => {
      const response = offline ? null : await route.fetch();
      sent.resolve();
      await release.promise;
      if (response) await route.fulfill({ response }); else await route.abort();
    }, { times: 1 });
    await page.getByTestId("accept").click();
    await sent.promise;
    try {
      await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
      await expect(editor(page)).toHaveAttribute("data-revision", "0");
      if (typed) {
        await editor(page).locator(":scope > p").last().click();
        await page.keyboard.press("End");
        await page.keyboard.insertText(typed);
      } else if (rejected) {
        await expect(page.getByTestId("reject")).toBeDisabled();
        await page.keyboard.press("Escape");
        await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
      }
      await expect(page.getByTestId("save-blocked")).toHaveText(copy["save.accepting"]);
    } finally { release.resolve(); }
    if (offline) {
      // A successful compare-and-save of the unchanged row rules out the lost PUT: the pending suggestion stays.
      await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.sharedUnavailable"]);
      await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
      await expect(page.getByTestId("accept")).toBeDisabled();
      await page.getByTestId("reject").click();
    } else await saved(page);
    await expect(editor(page)).toHaveAttribute("data-session-state", "idle");
    const stored = await storedHistory(request, id), passage = stored.markdown.split("\n\n")[1]!;
    if (offline) expect(passage).toBe(original); else expect(passage).not.toBe(original);
    await expect(editor(page).locator("p").first()).toHaveText(passage);
    await expect(editor(page).locator("p").last()).toHaveText(`Notes.${typed}`);
    expect(stored).toMatchObject({ markdown: `# Proposal\n\n${passage}\n\nNotes.${offline ? "" : typed}`, revision: !offline && typed ? 2 : 1 });
  });
}

for (const choice of ["type", "reject", "replace a selection", "reject then replace a selection", "keep after lost reply"] as const) {
  test(`a shared Accept with its response held: later writer, ${choice}`, async ({ page: a, browser, request, baseURL }) => {
    const id = randomUUID(), address = `/api/documents/${id}`;
    expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
    const isolated = await browser.newContext({ baseURL: baseURL! });
    const committed = Promise.withResolvers<void>(), reply = Promise.withResolvers<void>(), letAThrough = Promise.withResolvers<void>();
    try {
      await pending(a, id);
      const b = await isolated.newPage();
      await b.goto(`/d/${id}`);
      await Promise.all([connected(a), connected(b)]);
      const { lineage } = await storedHistory(request, id);
      await a.route(`**${address}`, async route => {
        const response = await route.fetch();
        committed.resolve(); await reply.promise;
        if (choice === "keep after lost reply") await route.abort(); else await route.fulfill({ response });
      }, { times: 1 });
      // B must really read the committed Accept and relay it before A's reply, not receive A's later choice first.
      await a.route(`**/api/collaboration/${id}?*`, async route => {
        if (route.request().method() === "POST" && route.request().postDataJSON().type === "update") await letAThrough.promise;
        await route.continue();
      });
      await a.keyboard.press("ControlOrMeta+Enter");
      await committed.promise;
      const accepted = (await storedHistory(request, id)).markdown.split("\n\n")[1]!;
      expect(accepted).not.toBe(original);
      let notes = "Notes.";
      if (choice.startsWith("reject")) {
        await a.keyboard.press("Escape");
        const reject = a.getByTestId("reject");
        await expect(reject).toBeDisabled(); await expect(reject).toHaveAccessibleDescription(copy["save.accepting"]);
        const box = (await reject.boundingBox())!; await a.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await a.keyboard.press("Escape"); await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
      }
      if (choice.endsWith("replace a selection")) {
        const { left, top, bottom } = await editor(a).evaluate(el => {
          const { view, state } = (el as TiptapEditorHTMLElement).editor!;
          return view.coordsAtPos(state.doc.firstChild!.nodeSize + 1 + 5);
        });
        await a.mouse.click(left, (top + bottom) / 2); await a.keyboard.press("Shift+ArrowRight");
        await expect.poll(() => a.evaluate(() => getSelection()?.toString())).toBe(original[5]);
        await a.keyboard.type("X");
        await expect.poll(() => text(a)).toBe(`Proposal${original}Notes.`);
      } else if (choice === "type") {
        await editor(a).locator(":scope > p").last().click(); await a.keyboard.press("End");
        await a.keyboard.type(" A typed."); notes += " A typed.";
      }
      await expect(a.getByTestId("refine")).toBeDisabled();
      await expect(a.getByTestId("save-blocked")).toHaveText(copy["save.accepting"]);
      expect((await request.put(address, { data: { document: { id, markdown: "# Later writer", revision: 2 }, expectedRevision: 1 } })).status()).toBe(409);
      await editor(b).locator("h1").click(); await b.keyboard.press("End"); await b.keyboard.type(" B typed.");
      await expect(editor(b).locator("p").first()).toHaveText(accepted);
      // Even B echoing the stored edit does not apply it as an unowned edit in A's view.
      await expect.poll(() => text(a)).toContain(original); await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
      if (choice === "keep after lost reply") {
        // B has seen the stored passage. Its next independent keystroke still reaches A before storage answers.
        await saved(b); await editor(b).locator("p").last().click(); await b.keyboard.press("End"); await b.keyboard.type(" Live.");
        notes += " Live."; await expect(editor(a).locator("p").last()).toHaveText(notes);
        await expect.poll(() => text(a)).toContain(original);
      }
      letAThrough.resolve(); reply.resolve();
      const wanted = accepted;
      await expect.poll(() => text(a)).toBe(`Proposal B typed.${wanted}${notes}`);
      await expect.poll(() => text(b)).toBe(`Proposal B typed.${wanted}${notes}`);
      await Promise.all([saved(a), saved(b)]);
      await expect.poll(() => storedHistory(request, id)).toMatchObject({ lineage, markdown: `# Proposal B typed.\n\n${wanted}\n\n${notes}` });
      if (choice.endsWith("replace a selection")) {
        await a.reload(); await connected(a); await saved(a);
        await expect.poll(() => text(a)).toBe(`Proposal B typed.${wanted}${notes}`);
      }
      if (choice === "keep after lost reply") {
        await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
        await expect(a.getByTestId("stale-notice")).toHaveCount(0);
        await a.keyboard.press("ControlOrMeta+z"); // One local undo reverses just the confirmed Accept, not B's words.
        await expect.poll(() => text(b)).toBe(`Proposal B typed.${original}${notes}`);
      }
    } finally { letAThrough.resolve(); reply.resolve(); await isolated.close(); }
  });
}

test("a reconnect carrying both the stored Accept and another paragraph's edit shows just the latter before confirmation", async ({ page: a, browser, request, baseURL }) => {
  const id = randomUUID(), address = `/api/documents/${id}`, key = `chiri:shared-pending:${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  await pending(a, id); await connected(a);
  const isolated = await browser.newContext({ baseURL: baseURL! }), checking = Promise.withResolvers<void>();
  let blockReads = false, relay = false;
  try {
    await a.route(`**${address}?history`, route => { if (!blockReads) return route.continue(); checking.resolve(); return route.abort(); });
    await a.route(`**${address}`, async route => { await route.fetch(); blockReads = true; await route.abort(); }, { times: 1 });
    await a.keyboard.press("ControlOrMeta+Enter"); await checking.promise;
    const accepted = (await storedHistory(request, id)).markdown.split("\n\n")[1]!; expect(accepted).not.toBe(original);
    const b = await isolated.newPage(); await b.route("**/api/collaboration/**", route => relay ? route.continue() : route.abort());
    await b.goto(`/d/${id}`); await saved(b); await expect(editor(b).locator("p").first()).toHaveText(accepted);
    await editor(b).locator("p").last().click(); await b.keyboard.press("End");
    for (let i = 0; i < "Notes.".length; i++) await b.keyboard.press("Shift+ArrowLeft");
    await b.keyboard.insertText("Live words."); await saved(b);
    relay = true; await connected(b);
    const draft = `# Proposal\n\n${original}\n\nLive words.`;
    await expect.poll(() => text(a)).toBe(`Proposal${original}Live words.`);
    await expect(a.getByTestId("save-blocked")).toHaveText(copy["save.accepting"]);
    await expect.poll(() => a.evaluate(key => JSON.parse(sessionStorage.getItem(key) ?? "null")?.markdown, key)).toBe(draft);
    blockReads = false; await saved(a); await expect(editor(a).locator("p").first()).toHaveText(accepted);
    await a.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => text(b)).toBe(`Proposal${original}Live words.`);
    await expect.poll(() => storedHistory(request, id)).toMatchObject({ markdown: draft });
  } finally { blockReads = false; relay = true; await isolated.close(); }
});

test("an edit to the passage after the shared Accept is sent disables Regenerate until the stored answer", async ({ page: a, browser, request, baseURL }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  await pending(a, id);
  const isolated = await browser.newContext({ baseURL: baseURL! }), sent = Promise.withResolvers<void>(), reply = Promise.withResolvers<void>();
  try {
    const b = await isolated.newPage(); await b.goto(`/d/${id}`); await Promise.all([connected(a), connected(b)]);
    await a.route(`**${address}`, async route => { const response = await route.fetch(); sent.resolve(); await reply.promise; await route.fulfill({ response }); }, { times: 1 });
    await a.keyboard.press("ControlOrMeta+Enter"); await sent.promise;
    const accepted = (await storedHistory(request, id)).markdown.split("\n\n")[1]!; expect(accepted).not.toBe(original);
    await editor(b).locator("p").first().click(); await b.keyboard.press("End"); await b.keyboard.insertText(" Peer.");
    await expect(a.getByTestId("regenerate")).toBeDisabled(); await expect(a.getByTestId("regenerate")).toHaveAccessibleDescription(copy["save.accepting"]);
    await a.keyboard.press("Escape"); reply.resolve();
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    for (const p of [a, b]) await expect(editor(p).locator("p").first()).toHaveText(accepted + " Peer.");
    await expect.poll(() => storedHistory(request, id)).toMatchObject({ markdown: `# Proposal\n\n${accepted} Peer.\n\nNotes.` });
    await Promise.all([saved(a), saved(b)]); await expect(a.getByTestId("regenerate")).toHaveCount(0);
    await a.reload(); await connected(a); await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    await expect(editor(a).locator("p").first()).toHaveText(accepted + " Peer.");
  } finally { reply.resolve(); await isolated.close(); }
});

for (const action of ["reload before acknowledgement", "reject then reload before acknowledgement", "lost acknowledgement", "reject then lose acknowledgement", "lose acknowledgement then reject", "reject and retry offline"] as const) {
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
      if (action === "reject then lose acknowledgement" || action === "reject then reload before acknowledgement") await page.keyboard.press("Escape");
      if (!action.endsWith("reload before acknowledgement")) {
        // No answer yet: the write isn't treated as a refusal and Escape still cannot withdraw it.
        const read = Promise.withResolvers<void>();
        await page.route(`**${address}?history`, route => { read.resolve(); return route.abort(); });
        drop.resolve(); await read.promise;
        await expect(page.getByTestId("save-blocked")).toHaveText(copy["save.accepting"]);
        if (rejected) { await page.keyboard.press("Escape"); await expect(page.getByTestId("reject")).toBeDisabled(); }
        if (action === "reject and retry offline") {
          await editor(page).locator("p").last().click();
          await page.keyboard.press("End");
          await page.keyboard.insertText("!");
          await expect.poll(() => page.evaluate(id => sessionStorage.getItem(`chiri:shared-pending:${id}`), id)).toContain("Notes.!");
          // Changing the surrounding draft and returning to its old text cannot decide the earlier PUT.
          await page.keyboard.press("Backspace");
          await page.keyboard.press("ControlOrMeta+o");
          await page.getByRole("option", { name: copy["documents.new"], exact: true }).click();
          await page.getByRole("button", { name: copy["leave.stay"] }).click();
        }
        await page.unroute(`**${address}?history`);
        await expect(editor(page)).toHaveAttribute("data-session-state", "idle");
        await saved(page);
      }
      page.once("dialog", dialog => dialog.accept());
      await page.reload();
      // ENG-10: only stored steps survive; Escape while a sent Accept waits makes no history in either direction.
      await saved(page);
      const now = await storedHistory(request, id);
      await expect(editor(page).locator("p").first()).toHaveText(stored.markdown.split("\n\n")[1]);
      expect(now.markdown).toBe(stored.markdown);
      if (action !== "reject and retry offline") expect(now.revision).toBe(1); else expect(now.revision).toBeGreaterThan(1);
      await expect(editor(page)).toHaveAttribute("data-revision", String(now.revision));
    } finally { drop.resolve(); }
  });
}

for (const order of ["peer delete before answer", "peer delete after refusal", "peer delete after reopen"] as const) {
  test(`a never-stored shared Accept sends no inverse: ${order}`, async ({ page: a, browser, request, baseURL }) => {
    const id = randomUUID(), address = `/api/documents/${id}`, index = original.indexOf("l"), after = original.slice(0, index) + original.slice(index + 1);
    const reopen = order === "peer delete after reopen";
    expect((await request.post("/api/documents", { data: { id, markdown: proposalDocument, revision: 0 } })).status()).toBe(201);
    if (!reopen) await a.route("**/api/suggestions", async route => {
      const { suggestion } = await (await route.fetch()).json();
      await route.fulfill({ json: { suggestion: { ...suggestion, replacement: after } } }); // Pure deletion of this one letter.
    });
    await pending(a, id);
    const isolated = await browser.newContext({ baseURL: baseURL! }), dropped = Promise.withResolvers<void>(), read = Promise.withResolvers<void>();
    try {
      const b = await isolated.newPage(); await b.goto(`/d/${id}`); await Promise.all([connected(a), connected(b)]);
      const { lineage } = await storedHistory(request, id);
      let unknown = false;
      if (order !== "peer delete after refusal") await a.route(`**${address}?history`, async route => {
        if (unknown) { read.resolve(); await route.abort(); } else await route.continue();
      });
      await a.route(`**${address}`, async route => { unknown = true; await route.abort(); dropped.resolve(); }, { times: 1 });
      await a.keyboard.press("ControlOrMeta+Enter"); await dropped.promise;
      if (order === "peer delete after refusal") await expect(a.getByRole("banner").getByRole("alert")).toHaveText(copy["save.sharedUnavailable"]);
      else await read.promise;
      if (reopen) {
        // The tab must checkpoint A's own typing, never the unconfirmed replacement or a speculative Undo of it.
        await editor(a).locator(":scope > p").last().click(); await a.keyboard.press("End"); await a.keyboard.type(" A kept.");
        await expect(a.getByTestId("save-blocked")).toHaveText(copy["save.accepting"]);
        // Only the re-opened page's document GET restores connectivity, never the unanswered old view.
        await a.route(`**${address}`, route => { unknown = false; return route.continue(); }, { times: 1 });
        a.once("dialog", d => d.accept()); await a.reload(); await connected(a); await saved(a);
        await expect(editor(a).locator("p").first()).toHaveText(original);
      }
      const at = await editor(b).evaluate((el, index) => {
        const { view, state } = (el as TiptapEditorHTMLElement).editor!;
        return view.coordsAtPos(state.doc.firstChild!.nodeSize + 1 + index);
      }, index);
      await b.mouse.click(at.left, (at.top + at.bottom) / 2); await b.keyboard.press("Shift+ArrowRight");
      await expect.poll(() => b.evaluate(() => getSelection()?.toString())).toBe("l"); await b.keyboard.press("Backspace");
      const notes = reopen ? "Notes. A kept." : "Notes.";
      await expect.poll(() => storedHistory(request, id)).toMatchObject({ lineage, markdown: `# Proposal\n\n${after}\n\n${notes}` });
      unknown = false;
      for (const p of [a, b]) await expect.poll(() => text(p)).toBe(`Proposal${after}${notes}`);
      if (order === "peer delete before answer") {
        await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
        await a.keyboard.press("ControlOrMeta+z"); // The stored deletion is B’s; A has no local change to undo.
        await expect.poll(() => text(a)).toBe(`Proposal${after}${notes}`); await saved(a);
        await expect.poll(() => text(b)).toBe(`Proposal${after}${notes}`);
      }
      await a.reload(); await connected(a); await expect.poll(() => text(a)).toBe(`Proposal${after}${notes}`);
      expect(await storedHistory(request, id)).toMatchObject({ lineage, markdown: `# Proposal\n\n${after}\n\n${notes}` });
    } finally { await isolated.close(); }
  });
}

// Lose only this Accept's response and its follow-up reads; independent contexts and the database stay available.
async function loseAccept(page: Page, id: string, store: boolean) {
  const address = `**/api/documents/${id}`, read = Promise.withResolvers<void>(), missed = new Set<string>();
  let checking = false;
  await page.route(`${address}?history`, route => {
    if (!checking) return route.continue();
    missed.add(new URL(page.url()).pathname); read.resolve(); return route.abort();
  });
  await page.route(address, async route => { if (store) await route.fetch(); checking = true; await route.abort(); }, { times: 1 });
  await page.keyboard.press("ControlOrMeta+Enter"); await read.promise;
  return { missed, reconnect() { checking = false; } };
}

for (const stay of [true, false]) {
  test(`an unanswered shared Accept at navigation: ${stay ? "Back then Stay" : "Leave without saving"}`, async ({ page, request }) => {
    const id = randomUUID(), other = randomUUID(), pathname = `/d/${id}`, elsewhere = `/d/${other}`;
    const document = proposalDocument.replace("# Proposal", `# ${id}`);
    for (const [key, markdown] of [[id, document], [other, `# ${other}`]]) {
      expect((await request.post("/api/documents", { data: { id: key, revision: 0, markdown } })).status()).toBe(201);
    }
    await page.route("**/api/collaboration/**", route => route.abort()); // No peer or relay can hold this tab's draft.
    const choose = async (title: string) => {
      await page.keyboard.press("ControlOrMeta+o"); await page.getByRole("combobox", { name: copy["documents.find"] }).fill(title);
      await page.getByRole("option").getByText(title, { exact: true }).click();
    };
    await page.goto(elsewhere); await saved(page); await choose(id);
    await expect(editor(page).locator("h1")).toHaveText(id); await saved(page); await propose(page);
    const lost = await loseAccept(page, id, stay);
    if (stay) {
      await page.goBack(); await expect(page.getByRole("button", { name: copy["leave.stay"] })).toBeVisible();
      // The address bar moved, but the original editable view still owns the sent write while the question is open.
      await expect.poll(() => lost.missed.has(elsewhere)).toBe(true);
      await expect(page.getByTestId("reject")).toBeDisabled(); await page.keyboard.press("Escape");
      await expect(page).toHaveURL(new RegExp(`${pathname}$`)); lost.reconnect();
      await expect(editor(page)).toHaveAttribute("data-session-state", "idle"); await saved(page);
      const stored = await storedHistory(request, id); expect(stored.revision).toBe(1);
      expect(stored.markdown).not.toBe(document); await expect(editor(page).locator("p").first()).toHaveText(stored.markdown.split("\n\n")[1]!);
    } else {
      await editor(page).locator("p").last().click(); await page.keyboard.press("End"); await page.keyboard.type("!");
      const checkpoint = () => page.evaluate(id => sessionStorage.getItem(`chiri:shared-pending:${id}`), id);
      await expect.poll(checkpoint).toContain("Notes.!"); await choose(other);
      await page.getByRole("button", { name: copy["leave.leave"] }).click();
      await expect(editor(page).locator("h1")).toHaveText(other); await saved(page);
      await expect.poll(async () => await checkpoint() === null).toBe(true); lost.reconnect(); await page.goBack();
      await expect(editor(page).locator("h1")).toHaveText(id); await saved(page); await expect(editor(page).locator("p").last()).toHaveText("Notes.");
      expect((await storedHistory(request, id)).markdown).toBe(document);
    }
  });
}

test("an unanswered shared Accept at reload keeps a newly typed period with the same visible text", async ({ page: a, browser, request, baseURL }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  await a.route("**/api/collaboration/**", route => route.abort()); await pending(a, id);
  const isolated = await browser.newContext({ baseURL: baseURL! });
  try {
    const b = await isolated.newPage(); await b.goto(`/d/${id}`); await saved(b);
    const { lineage } = await storedHistory(request, id), lost = await loseAccept(a, id, false);
    await editor(a).locator("p").last().click(); await a.keyboard.press("End"); await a.keyboard.press("Backspace"); await a.keyboard.type(".");
    await expect(editor(a).locator("p").last()).toHaveText("Notes.");
    await editor(b).locator("p").last().click(); await b.keyboard.press("End"); await b.keyboard.press("Backspace");
    await expect.poll(() => storedHistory(request, id)).toMatchObject({ lineage, markdown: proposalDocument.slice(0, -1) });
    await a.route(`**${address}`, route => { lost.reconnect(); return route.continue(); }, { times: 1 });
    a.once("dialog", dialog => dialog.accept()); await a.reload(); await saved(a);
    // B deleted the original period. A's new one survives once, but the never-stored Accept does not appear.
    await expect(editor(a).locator("p").last()).toHaveText("Notes.");
    await expect.poll(() => storedHistory(request, id)).toMatchObject({ lineage, markdown: proposalDocument });
    await b.reload(); await saved(b); await expect(editor(b).locator("p").last()).toHaveText("Notes.");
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

test("a damaged shared checkpoint can be copied only from its document, not a replacement starter", async ({ page, request, context }) => {
  const old = randomUUID(), words = "Only the missing document owned these words.";
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const key = `chiri:shared-pending:${old}`, raw = JSON.stringify({ id: old, revision: -1, markdown: words });
  await page.goto("/d/bad-address");
  await page.evaluate(({ old, key, raw }) => {
    localStorage.setItem("chiri:shared-current", old); sessionStorage.setItem(key, raw);
  }, { old, key, raw });
  await page.goto("/"); await saved(page); await expect(page).toHaveURL(/\/d\//); expect(page.url()).not.toContain(old);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Copy my previous draft" })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(words);
  expect(await page.evaluate(({ key, raw }) => Object.keys(sessionStorage).some(k => k.startsWith(key + ":backup:") && sessionStorage.getItem(k) === raw), { key, raw })).toBe(true);
  expect((await request.post("/api/documents", { data: { id: old, revision: 0, markdown: "This document's current words." } })).status()).toBe(201);
  await page.goto(`/d/${old}`); await saved(page);
  const copyPrevious = page.getByRole("button", { name: "Copy my previous draft" });
  await expect(copyPrevious).toBeVisible(); await page.keyboard.press("Tab"); await expect(copyPrevious).toBeFocused();
  await page.keyboard.press("Enter"); await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(words);
  await expect(editor(page)).toHaveText("This document's current words.");
});

test("a failed shared creation resumes the outstanding save for the writer who stayed", async ({ page, request }) => {
  const id = randomUUID(), path = `/api/documents/${id}`, words = "Source words. Still mine.";
  expect((await request.post("/api/documents", { data: { id, markdown: "Source words.", revision: 0 } })).status()).toBe(201);
  await page.goto(`/d/${id}`); await connected(page); await saved(page);
  let full = true;
  await page.route(`**${path}`, route => full && route.request().method() === "PUT" ? route.abort() : route.continue());
  await page.route("**/api/documents", route => route.request().method() === "POST" ? route.abort() : route.continue());
  await page.keyboard.press("Tab"); await expect(editor(page)).toBeFocused(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.type(words);
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  const name = `No new note ${randomUUID()}`;
  await page.keyboard.press("ControlOrMeta+o"); await page.keyboard.type(name);
  const option = page.getByRole("option", { name: copy["documents.newNamed"].replace("{title}", name) });
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(copy["documents.none"]);
  await page.keyboard.press("ArrowDown"); await expect(option).toHaveAttribute("aria-selected", "true"); await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: copy["leave.stay"] })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(page.getByRole("button", { name: copy["leave.leave"] })).toBeFocused();
  await page.keyboard.press("Enter"); await expect(page.getByRole("main").getByRole("alert")).toHaveText(copy["documents.createFailed"]);
  full = false; // No key or focus change after the failed create. The old draft is still open.
  await saved(page); await expect(page).toHaveURL(`/d/${id}`);
  expect((await storedHistory(request, id)).markdown).toBe(words);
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
  // ENG-10: text alone can no longer win over a document that has a history; a refused save leaves the draft unsaved.
  expect((await request.put(address, { data: { document: { id, revision: 1, markdown: "# Winner" }, expectedRevision: 0 } })).status()).toBe(409);
  await page.route(`**${address}`, route => route.request().method() === "PUT" ? route.abort() : route.fallback());
  await editor(page).fill("First unsaved text");
  await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.sharedUnavailable"]);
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

for (const width of [1280, 360]) test.describe(`shared invitation at ${width}px`, () => {
  const phone = width === 360;
  test.use({ viewport: { width, height: phone ? 740 : 720 }, isMobile: phone, hasTouch: phone,
    permissions: ["clipboard-read", "clipboard-write"] });

  test("Copy link discloses access to every document on this server", async ({ page, request }) => {
    const id = randomUUID();
    expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "# Shared manuscript" } })).status()).toBe(201);
    await page.goto(`/d/${id}`);
    await saved(page);
    await connected(page);
    const scope = "Anyone who can reach this server can open and edit every document here.";
    await expect(page.getByRole("banner").getByText(scope, { exact: true })).toBeVisible();
    const link = page.getByRole("button", { name: "Copy link", exact: true });
    await expect(link).toHaveAccessibleDescription(scope);
    for (let i = 0; i < 12 && !await link.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator('[aria-live="polite"][aria-atomic="true"]').filter({ hasText: "Link copied." })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  });
});

// DSN-8: the writers here are in the header all the time, with shared storage too: one, two and three other writers.
for (const width of [1280, 360]) test(`shared storage at ${width}px: one, two and three other writers are each in the header, in one row, with nothing opened`, async ({ browser, request, baseURL }) => {
  const id = randomUUID(), phone = width === 360, options = { baseURL: baseURL!, viewport: { width, height: 740 }, isMobile: phone, hasTouch: phone };
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "# Shared roster" } })).status()).toBe(201);
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext(options)));
  try {
    await contexts[1]!.addInitScript(() => localStorage.setItem("chiri:writer-name", "Mina"));
    const [a] = await Promise.all(contexts.slice(0, 1).map(context => context.newPage()));
    await a!.goto(`/d/${id}`); await saved(a!); await connected(a!);
    await expect(sentence(a!)).toHaveText(copy["collab.connected.alone"]);
    await expect(a!.getByRole("button", { name: copy["collab.copyLink"], exact: true })).toHaveAccessibleDescription(copy["collab.connected.inviteShared"]);
    const header = () => a!.getByRole("banner").evaluate(el => [el.clientHeight, document.documentElement.scrollWidth, document.querySelectorAll(":popover-open").length]);
    const solo = await header();
    for (const [i, context] of contexts.slice(1).entries()) {
      const page = await context.newPage(); await page.goto(`/d/${id}`); await connected(page);
      await expect(pens(a!)).toHaveCount(i + 1);
      await expect(pens(a!).locator("bdi").first()).toHaveText("Mina");
      const tops = await pens(a!).evaluateAll(buttons => buttons.map(button => Math.round(button.getBoundingClientRect().top)));
      expect(new Set([...tops, Math.round((await mine(a!).boundingBox())!.y)]).size, "one row").toBe(1);
      expect(await header()).toEqual([solo[0], Math.min(solo[1]!, width), 0]);
    }
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

// ENG-10: co-editing with shared storage, against the same relay as browser storage.
test("two isolated browsers on one shared address type at opposite ends and at one position; every key lands once", async ({ page: a, browser, request, baseURL }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "we utilize maps.\n\nother words." } })).status()).toBe(201);
  const isolated = await browser.newContext({ baseURL: baseURL! });
  try {
    const b = await isolated.newPage();
    // B has no tab checkpoint and no other copy: it joins from the link alone.
    for (const page of [a, b]) {
      await page.goto(`/d/${id}`);
      await saved(page);
      await connected(page);
      if (page === a) {
        await expect(sentence(a)).toHaveText(copy["collab.connected.alone"]);
        await expect(mine(a)).toContainText(copy["collab.addName"]);
        await expect(a.getByRole("button", { name: copy["collab.copyLink"], exact: true })).toHaveAccessibleDescription(copy["collab.connected.inviteShared"]);
        await expect(a.getByTestId("presence")).toHaveText(copy["collab.connected.alone"]);
      }
      if (!await editor(page).evaluate(el => el === document.activeElement)) await page.keyboard.press("Tab");
      await expect(editor(page)).toBeFocused();
    }
    await b.keyboard.press("Meta+ArrowRight");
    await a.keyboard.press("Meta+ArrowLeft");
    const head = (p: Page) => editor(p).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.head);
    await expect.poll(() => Promise.all([head(a), head(b)])).toEqual([1, "we utilize maps.".length + 1]);
    await Promise.all([a.keyboard.type("ABCDEF", { delay: 15 }), b.keyboard.type("GHIJKL", { delay: 15 })]);
    await expect.poll(() => text(a)).toBe("ABCDEFwe utilize maps.GHIJKLother words.");
    await expect.poll(() => text(b)).toBe(await text(a));
    await Promise.all([a.keyboard.press("Meta+ArrowUp"), b.keyboard.press("Meta+ArrowUp")]);
    await expect.poll(() => Promise.all([head(a), head(b)])).toEqual([1, 1]);
    await Promise.all([a.keyboard.type("MNOPQR", { delay: 15 }), b.keyboard.type("STUVWX", { delay: 15 })]);
    const tokens = "ABCDEFGHIJKLMNOPQRSTUVWX";
    const once = (x: string) => [...tokens].every(token => x.split(token).length === 2);
    await expect.poll(async () => { const x = await text(a); return x === await text(b) && once(x); }).toBe(true);
    await Promise.all([saved(a), saved(b)]);
    const final = await text(a);
    await new Promise(resolve => setTimeout(resolve, 400)); // Stable past the relay batch and the save debounce.
    expect(await Promise.all([text(a), text(b)])).toEqual([final, final]);
    const stored = await (await request.get(`${address}?history`)).json();
    expect(once(stored.markdown) && stored.markdown.replace(/[A-X]/g, "")).toBe("we utilize maps.\n\nother words.");
    // Presence is exposed as in browser storage: each sees the other's pen in the header and their caret in the text, named apart.
    const labels = await Promise.all([a, b].map(p => p.locator(".writer-caret").first().getAttribute("data-writer")));
    expect([...labels].sort()).toEqual(["Guest (1)", "Guest (2)"]);
    for (const [i, page] of [a, b].entries()) {
      const joined = copy["collab.connected"].replace("{writers}", labels[i]!);
      await expect(pens(page).locator("bdi")).toHaveText(labels[i]!);
      await expect(label(page)).toHaveText(labels[1 - i]!); // Each prints the other the way the other prints itself.
      // The first writer was alone and hears who came; the second joined a room and hears who is in it.
      await expect(page.getByTestId("presence")).toHaveText(i === 0 ? `${copy["collab.joined"].replace("{writer}", labels[0]!)} ${joined}` : joined);
    }
    // A name set in the writer's own entry reaches the other header and caret, and its mark goes to the caret.
    await mine(a).click();
    await expect(slip(a).getByLabel(copy["collab.name"])).toBeFocused();
    await a.keyboard.type("Fern"); await a.keyboard.press("Enter"); await a.keyboard.press("ArrowLeft");
    await expect(editor(a)).toBeFocused();
    const joined = copy["collab.connected"].replace("{writers}", "Fern");
    await expect(pens(b).locator("bdi")).toHaveText("Fern"); await expect(b.getByTestId("presence")).toContainText(joined);
    await pens(b).click(); await expect(editor(b).locator(".writer-flag[data-writer=Fern]")).toBeVisible();
    expect(await text(b)).toBe(final);
    await b.reload();
    await connected(b);
    expect(await text(b)).toBe(final);
  } finally { await isolated.close(); }
});

for (const via of ["link", "root"] as const) test(`an unreadable stored history is kept as a backup in the browser and refused; the text reopens from its Markdown via ${via}`, async ({ page, request }) => {
  const id = randomUUID(), address = `/api/documents/${id}`;
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  // Valid base64, but no history the editor can read.
  expect((await request.put(address, { data: { document: { id, revision: 0, markdown: proposalDocument }, expectedRevision: 0, sync: "AAAA" } })).status()).toBe(200);
  if (via === "root") await page.addInitScript(id => localStorage.setItem("chiri:shared-current", id), id);
  await page.goto(via === "root" ? "/" : `/d/${id}`);
  await expect(page).toHaveURL(new RegExp(`/d/${id}$`));
  await expect(page.getByRole("status").filter({ hasText: copy["save.recovered"] })).toBeVisible();
  await saved(page);
  await connected(page);
  await expect(editor(page).locator("p").first()).toHaveText(original);
  const entry = await (await request.get(`${address}?history`)).json();
  expect(entry).toMatchObject({ id, markdown: proposalDocument, revision: 1 });
  expect(entry.sync).not.toBe("AAAA");
  expect(await backups(page, id)).toEqual([{ id, markdown: proposalDocument, sync: "AAAA" }]);
});

test("a fresh guest refuses a readable history paired with different words, not equivalent legacy spelling", async ({ page, request }) => {
  const id = randomUUID(), other = randomUUID(), original = "Keep these words.", legacy = "* one\n* two";
  for (const [key, markdown] of [[id, original], [other, legacy]]) {
    expect((await request.post("/api/documents", { data: { id: key, revision: 0, markdown } })).status()).toBe(201);
  }
  await page.goto(`/d/${other}`); await saved(page); await page.reload(); await saved(page);
  await expect(editor(page).locator("li")).toHaveCount(2); expect(await backups(page, other)).toEqual([]);
  const legacyRow = await (await request.get(`/api/documents/${other}?history`)).json();
  expect(legacyRow).toMatchObject({ markdown: legacy, revision: 0 });
  const document = { id, markdown: original, revision: 0 }, sync = legacyRow.sync;
  expect((await request.put(`/api/documents/${id}`, { data: { document, expectedRevision: 0, sync } })).status()).toBe(200);
  await page.goto(`/d/${id}`);
  const rescue = page.getByRole("textbox", { name: copy["save.copyDraft"] });
  await expect(rescue).toHaveValue(original); await expect(rescue).not.toBeEditable(); await expect(editor(page)).toHaveCount(0);
  await page.keyboard.type("x"); expect(await backups(page, id)).toEqual([{ id, markdown: original, sync }]);
  expect(await (await request.get(`/api/documents/${id}?history`)).json()).toEqual({ ...document, sync });
});

test("a refused tab backup preserves readable words and the original malformed record", async ({ page, request }) => {
  const id = randomUUID(), address = `/api/documents/${id}`, key = `chiri:shared-pending:${id}`;
  const markdown = "My unsaved words.", raw = JSON.stringify({ id, revision: 0, markdown, sync: null });
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "Other writer's saved words." } })).status()).toBe(201);
  await page.goto(`/d/${id}`); await saved(page);
  const stored = await (await request.get(`${address}?history`)).json();
  await page.evaluate(({ key, raw }) => sessionStorage.setItem(key, raw), { key, raw });
  await page.addInitScript(key => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      if (this === sessionStorage && name.startsWith(key + ":backup:")) throw new DOMException("full", "QuotaExceededError");
      put.call(this, name, value);
    };
  }, key);
  await page.reload();
  const rescue = page.getByRole("textbox", { name: copy["save.copyDraft"] });
  await expect(rescue).toHaveValue(markdown); await expect(rescue).not.toBeEditable(); await expect(editor(page)).toHaveCount(0);
  await page.keyboard.type("x");
  expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBe(raw);
  const foreign = JSON.stringify({ id: randomUUID(), revision: 0, markdown: "Not this writer's words.", sync: null });
  await page.evaluate(({ key, foreign }) => sessionStorage.setItem(key, foreign), { key, foreign }); await page.reload();
  await expect(page.getByRole("heading", { name: copy["documents.sharedUnreadable"] })).toBeVisible();
  await expect(rescue).toHaveCount(0); await expect(editor(page)).toHaveCount(0);
  expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBe(foreign);
  const denied = await page.context().newPage();
  await denied.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("Denied", "SecurityError"); } }));
  await denied.goto(`/d/${id}`); await saved(denied); await expect(editor(denied)).toHaveText(stored.markdown);
  expect(await (await request.get(`${address}?history`)).json()).toEqual(stored);
});

test("a returning writer keeps the exact tab pair when its readable history lacks their words", async ({ page, request }) => {
  const id = randomUUID(), source = "* one\n* two", raw = source + "\n\nMy unsaved words.";
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: source } })).status()).toBe(201);
  await page.goto(`/d/${id}`); await saved(page);
  const stored = await (await request.get(`/api/documents/${id}?history`)).json(), key = `chiri:shared-pending:${id}`;
  const inject = (markdown: string) => page.evaluate(({ key, doc }) => sessionStorage.setItem(key, JSON.stringify(doc)), { key, doc: { ...stored, markdown } });
  await inject("- one\n- two"); await page.reload(); await saved(page); await expect(editor(page).locator("li")).toHaveCount(2);
  expect(await backups(page, id)).toEqual([]);
  await page.addInitScript(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith("chiri:shared-backup:") && sessionStorage.getItem("refuse-backup")) throw new DOMException("full", "QuotaExceededError");
      put.call(this, key, value);
    };
  });
  await inject(raw); await page.evaluate(() => sessionStorage.setItem("refuse-backup", "1")); await page.reload();
  const rescue = page.getByRole("textbox", { name: copy["save.copyDraft"] });
  await expect(rescue).toHaveValue(raw); await expect(rescue).not.toBeEditable();
  expect(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!), key)).toEqual({ ...stored, markdown: raw });
  expect(await backups(page, id)).toEqual([]);
  await page.evaluate(() => sessionStorage.removeItem("refuse-backup")); await page.reload(); await expect(rescue).toHaveValue(raw);
  expect(await backups(page, id)).toEqual([{ id, markdown: raw, sync: stored.sync }]);
  await page.reload(); await saved(page); await expect(editor(page).locator("li")).toHaveCount(2);
  expect(await (await request.get(`/api/documents/${id}?history`)).json()).toEqual(stored);
});

for (const action of ["type", "Accept"] as const) test(`another document's history stored over this one is not merged: ${action} backs up the writer's words and shows the conflict`, async ({ page, request }) => {
  const id = randomUUID(), other = randomUUID(), address = `/api/documents/${id}`;
  for (const each of [id, other]) expect((await request.post("/api/documents", { data: { id: each, revision: 0, markdown: proposalDocument } })).status()).toBe(201);
  await page.goto(`/d/${other}`);
  await saved(page);
  const foreign = (await (await request.get(`/api/documents/${other}?history`)).json()).sync;
  if (action === "Accept") await pending(page, id); else await page.goto(`/d/${id}`);
  await saved(page);
  const own = (await (await request.get(`${address}?history`)).json()).sync;
  await connected(page);
  // As a separately started copy would, another history replaces this one on the server.
  expect((await request.put(address, { data: { document: { id, revision: 1, markdown: proposalDocument }, expectedRevision: 0, sync: foreign } })).status()).toBe(200);
  const extra = action === "type" ? " Mine." : "";
  if (action === "type") { await editor(page).locator("p").last().click(); await page.keyboard.insertText(extra); }
  else await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy[action === "type" ? "save.conflict" : "save.conflictClean"]);
  await expect(editor(page).locator("p").last()).toHaveText("Notes." + extra);
  expect(await (await request.get(`${address}?history`)).json()).toEqual({ id, markdown: proposalDocument, revision: 1, sync: foreign });
  const kept = await backups(page, id);
  expect(kept.map(draft => draft.markdown)).toContain(proposalDocument + extra);
  if (action === "Accept") expect(kept).toContainEqual({ id, markdown: proposalDocument, sync: own });
});

// SEC-2: one PUT naming the largest revision used to leave a document that no later save could follow.
test("a save that skips revisions is refused, with or without a history, and the writer's words still save", async ({ page, request }) => {
  const id = randomUUID(), address = `/api/documents/${id}`, markdown = "# Jump\n\nStart.";
  const stored = async () => (await request.get(address)).json() as Promise<{ markdown: string; revision: number }>;
  const jump = async (document: { markdown: string; revision: number }, sync?: string) => (await request.put(address, { data: {
    document: { id, markdown: document.markdown, revision: Number.MAX_SAFE_INTEGER }, expectedRevision: document.revision, sync,
  } })).status();
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown } })).status()).toBe(201);
  const refused = [await jump({ markdown, revision: 0 })];
  await page.goto(`/d/${id}`); await saved(page); await connected(page);
  await editor(page).locator("p").last().click(); await page.keyboard.insertText(" Typed.");
  await expect.poll(async () => (await stored()).markdown).toBe("# Jump\n\nStart. Typed.");
  await saved(page);
  // The writer's history is on the server now, so the request carries it.
  const entry = await (await request.get(`${address}?history`)).json() as { markdown: string; revision: number; sync: string };
  refused.push(await jump(entry, entry.sync));
  await page.keyboard.insertText(" Again.");
  await expect.poll(stored).toEqual({ id, markdown: "# Jump\n\nStart. Typed. Again.", revision: entry.revision + 1 });
  await saved(page);
  expect(refused).toEqual([409, 409]);
});

// SEC-2: one crafted create used to leave a blank document that no save could follow, and New document reused it.
test("a document created at a later revision is refused, so New document still opens one that saves", async ({ page, request }) => {
  const crafted = randomUUID(), missing = `/d/${randomUUID()}`, words = "Words after the crafted create.";
  const refused = (await request.post("/api/documents", { data: { id: crafted, revision: Number.MAX_SAFE_INTEGER, markdown: "" } })).status();
  await page.goto(missing);
  await page.getByRole("button", { name: copy["documents.new"], exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toBe(missing);
  await saved(page);
  const id = new URL(page.url()).pathname.slice("/d/".length);
  await page.keyboard.insertText(words);
  await expect.poll(async () => (await (await request.get(`/api/documents/${id}`)).json()).markdown).toContain(words);
  await saved(page);
  expect([refused, id === crafted]).toEqual([409, false]);
});
