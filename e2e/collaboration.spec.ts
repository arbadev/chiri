import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { seedRecord } from "../src/adapters/inbound/editor/collaboration/seed";
import { ask, asked, connected, editor, enter, marks, original, pair, pens, seed, steadily, storedPassageWins } from "./collaboration-helpers";

test.use({ channel: "chromium", launchOptions: { args: ["--remote-debugging-port=0", "--enable-automation"] } });
const text = (page: Page) => editor(page).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.doc.textContent);

test("Accept checks a same-browser writer's stored passage before their live edit arrives", async ({ page, context, baseURL }) => {
  const id = randomUUID(); await seed(context, id);
  const b = await context.newPage();
  await storedPassageWins(page, b, `${baseURL}/d/${id}`, () => page.evaluate(id => {
    const { markdown, revision, sync } = JSON.parse(localStorage.getItem(`chiri:document:${id}`)!);
    return { markdown, revision, sync };
  }, id));
});

test("an ordinary rewrite cannot offer a document past the Markdown limit", async ({ page, context, baseURL }) => {
  const id = randomUUID(), first = "Seed shelf by the kitchen door.", source = `${first}\n\n`.padEnd(100_000, "x".repeat(998) + "\n\n");
  await seed(context, id, source); await page.goto(`${baseURL}/d/${id}`); await connected(page);
  await enter(page); await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+k"); await page.keyboard.type("More formal"); await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveAttribute("data-session-state", "failed");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByTestId("accept")).toHaveCount(0);
  expect(await page.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).markdown.length, id)).toBe(100_000);
});

test("Accept rechecks the serialized ordinary list when a stored edit spends its last unit of room", async ({ page: a, context, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, b = await context.newPage();
  const first = "we utilize maps.";
  let replacement = "9999. ABCDEFGHIJ";
  // The raw splice is the same size. Joining the next list renumbers 1 and 2 to 10000 and 10001 (+8), and removes a newline (-1).
  const source = `${first}\n\n1. R\n2. S\n\n`.padEnd(99_993, "x");
  await seed(context, id, source);
  await a.route("**/api/suggestions", route => {
    const { documentId, baseRevision, target, instruction, history } = route.request().postDataJSON();
    return route.fulfill({ json: { suggestion: { id: "ordered-proposal", documentId, baseRevision, target,
      original: first, replacement, instruction, history, rationale: "Continue the list." } } });
  });
  await a.goto(url); await connected(a); await enter(a); await ask(a);
  await b.goto(url); await connected(b); await enter(b);
  await b.route("**/api/collaboration/**", route => route.request().method() === "POST" && route.request().postDataJSON().type === "update"
    ? route.fulfill({ json: { ok: true } }) : route.continue());
  await b.keyboard.press("Meta+ArrowDown"); await b.keyboard.type("!");
  const stored = () => a.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).markdown as string, id);
  await expect.poll(stored).toBe(source + "!");
  await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
  await a.keyboard.press("Control+Enter");
  await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
  await a.keyboard.press("Control+Enter");
  expect(await stored()).toBe(source + "!");
  await a.getByTestId("regenerate").click();
  await expect(editor(a)).toHaveAttribute("data-session-state", "failed");
  await a.keyboard.press("Home");
  expect(await stored()).toBe(source + "!");
  // Conversely the raw splice is 100,001, but joining on the right removes one newline. This rewrite fits exactly.
  replacement = `1. ${"B".repeat(20)}`;
  await a.getByTestId("retry").click();
  await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
  await a.keyboard.press("Control+Enter");
  await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
  await a.keyboard.press("Home");
  const expected = (source + "!").replace(`${first}\n\n1. R\n2. S`, `${replacement}\n2. R\n3. S`);
  expect(expected.length).toBe(100_000); await expect.poll(stored).toBe(expected);
});

test("a waiting guest joins from the link; concurrent keys at opposite ends and the same position converge exactly once", async ({ page: a, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    const b = await guest.newPage();
    await b.goto(url);
    await expect(b.getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
    await b.keyboard.type("NOT A DOCUMENT");
    expect(await b.evaluate(id => localStorage.getItem(`chiri:document:${id}`), id)).toBeNull();
    await seed(context, id);
    await a.goto(url);
    await Promise.all([connected(a), connected(b)]);
    await expect(editor(b)).toBeFocused();
    await b.keyboard.press("Meta+ArrowRight");
    await enter(a);
    await a.keyboard.press("Meta+ArrowLeft");
    const head = (p: Page) => editor(p).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.head);
    expect(await Promise.all([head(a), head(b)])).toEqual([1, "we utilize maps.".length + 1]);
    await Promise.all([a.keyboard.type("ABCDEF", { delay: 15 }), b.keyboard.type("GHIJKL", { delay: 15 })]);
    await expect.poll(() => text(a)).toBe("ABCDEFwe utilize maps.GHIJKLother words.");
    await expect.poll(() => text(b)).toBe(await text(a));
    // Two pages in one process trade focus unlike two writers on separate machines. Move past the library's focus-reset window.
    await Promise.all([a, b].map(p => p.clock.setSystemTime(Date.now() + 201)));
    await Promise.all([a.keyboard.press("Meta+ArrowUp"), b.keyboard.press("Meta+ArrowUp")]);
    await expect.poll(() => Promise.all([head(a), head(b)])).toEqual([1, 1]);
    await Promise.all([a.keyboard.type("MNOPQR", { delay: 15 }), b.keyboard.type("STUVWX", { delay: 15 })]);
    const tokens = "ABCDEFGHIJKLMNOPQRSTUVWX";
    await expect.poll(async () => { const x = await text(a); return x === await text(b) && [...tokens].every(token => x.split(token).length === 2); }).toBe(true);
    await expect(editor(a)).toHaveAttribute("data-save-state", "saved");
    await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
    const final = await text(a);
    await new Promise(resolve => setTimeout(resolve, 400)); // Stable past the relay batch and save debounce, not just equal on one frame.
    expect(await Promise.all([text(a), text(b)])).toEqual([final, final]);
    await expect(b.locator(".writer-caret").first()).toHaveAttribute("aria-hidden", "true");
    const labels = await Promise.all([a, b].map(p => p.locator(".writer-caret").first().getAttribute("data-writer")));
    expect(labels.sort()).toEqual(["Guest (1)", "Guest (2)"]); // Neither writer chose a name: guests, numbered.
    await b.keyboard.press("ControlOrMeta+a");
    expect(await b.evaluate(() => window.getSelection()?.toString())).not.toMatch(/Guest/);
    await b.reload();
    await connected(b);
    expect(await text(b)).toBe(final);
    expect(await b.evaluate(() => localStorage.getItem("chiri:current-document"))).toBe(id);
    expect(await a.evaluate(() => localStorage.getItem("chiri:writer"))).not.toBe(await b.evaluate(() => localStorage.getItem("chiri:writer")));
  } finally { await guest.close(); }
});

test("a stalled relay cannot queue a caret POST per key or hold up a suggestion", async ({ page, context, baseURL }) => {
  const id = randomUUID(); await seed(context, id); await page.goto(`${baseURL}/d/${id}`); await connected(page);
  const resume = Promise.withResolvers<void>(); let carets = 0, edits = 0;
  await page.route("**/api/collaboration/**", async route => {
    if (route.request().method() !== "POST") return route.continue();
    const type = route.request().postDataJSON().type;
    if (type === "presence") carets++; else if (type === "update") edits++;
    await resume.promise; await route.continue();
  });
  try {
    await enter(page); await page.keyboard.press("Meta+ArrowUp");
    await page.keyboard.type("While the relay is stalled, ");
    const before = await text(page); expect(before).toContain("While the relay is stalled, we utilize maps.");
    await expect.poll(() => edits).toBeGreaterThan(0); await expect.poll(() => carets).toBeGreaterThan(0);
    await ask(page); // Every outgoing relay write is still unacknowledged.
    await page.keyboard.press("Enter"); await expect(page.getByTestId("refine")).toBeFocused();
    expect(await text(page)).toBe(before); expect(carets).toBe(1);
  } finally { resume.resolve(); await page.unrouteAll({ behavior: "wait" }); }
});

test("an unreadable tab checkpoint is not a guest invitation even when a writer is online", async ({ page, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    await seed(context, id); await page.goto(url); await connected(page);
    const b = await guest.newPage();
    await b.addInitScript(id => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function(key) {
        if (this === sessionStorage && key === `chiri:pending:${id}`) throw new DOMException("Denied", "SecurityError");
        return get.call(this, key);
      };
    }, id);
    await b.goto(url); await expect(b.getByRole("heading", { name: copy["documents.unreadable"] })).toBeVisible();
    await b.keyboard.type("no editing"); await expect(editor(b)).toHaveCount(0);
    expect(await b.evaluate(id => localStorage.getItem(`chiri:document:${id}`), id)).toBeNull();
  } finally { await guest.close(); }
});

test("a malformed tab-only checkpoint is backed up, not mistaken for a guest on this or the next open", async ({ page, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, isolated = await browser.newContext();
  try {
    await seed(context, id); await page.goto(url); await connected(page);
    const b = await isolated.newPage(), contacts: string[] = [];
    b.on("request", r => { if (r.url().includes(`/api/collaboration/${id}`)) contacts.push(r.method()); });
    await b.goto(`${baseURL}/d/bad-address`);
    await b.evaluate(id => sessionStorage.setItem(`chiri:pending:${id}`, "{broken"), id);
    await b.goto(url);
    for (let visit = 0; visit < 2; visit++) {
      if (visit) await b.reload();
      await expect(b.getByRole("heading", { name: copy["documents.unreadable"] })).toBeVisible();
      await b.keyboard.type("not an edit"); await expect(editor(b)).toHaveCount(0);
      expect(contacts).toEqual([]);
      expect(await b.evaluate(id => { const key = `chiri:pending:${id}`;
        return [localStorage.getItem(`chiri:document:${id}`), sessionStorage.getItem(key),
          ...Object.keys(sessionStorage).filter(k => k.startsWith(`${key}:backup:`)).map(k => sessionStorage.getItem(k))];
      }, id)).toEqual([null, "{broken", "{broken"]);
    }
  } finally { await isolated.close(); }
});

for (const recovery of ["refused fold", "foreign tab", "corrupt tab", "legacy tab", "unreadable exit"] as const) {
  test(`an unavailable store never publishes a replacement history: ${recovery}`, async ({ page, browser, baseURL }) => {
    const id = randomUUID(), url = `${baseURL}/d/${id}`, room = await browser.newContext();
    const newest = seedRecord("Newest"), primary = recovery === "unreadable exit" ? null : JSON.stringify({ id, revision: 0,
      markdown: recovery === "refused fold" ? "Old" : "Newest", ...(recovery !== "refused fold" && { sync: newest }) });
    const exit = recovery === "unreadable exit" || recovery === "refused fold" ? JSON.stringify({ id, revision: 1, markdown: "Old", sync: newest }) : null;
    const tab = exit ? null : JSON.stringify({ id, revision: 0, markdown: recovery === "legacy tab" ? "Only in this tab" : "Newest",
      ...(recovery !== "legacy tab" && { sync: recovery === "corrupt tab" ? "broken" : seedRecord("Newest") }) });
    try {
      const guest = await room.newPage(); await guest.goto(url);
      await expect(guest.getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
      await guest.keyboard.type("no copy");
      const errors: string[] = [], requests: string[] = [];
      page.on("pageerror", err => errors.push(err.message)); page.on("request", r => { if (r.url().includes(`/api/collaboration/${id}`)) requests.push(r.method()); });
      await page.addInitScript(({ id, primary, tab, exit, recovery }) => {
        const key = `chiri:document:${id}`;
        if (primary !== null) localStorage.setItem(key, primary);
        if (exit !== null) localStorage.setItem(`${key}:exit:last`, exit);
        if (tab !== null) sessionStorage.setItem(`chiri:pending:${id}`, tab);
        const set = Storage.prototype.setItem, get = Storage.prototype.getItem;
        if (recovery === "unreadable exit") Storage.prototype.getItem = function(name) {
          if (name === `${key}:exit:last`) throw new DOMException("Denied", "SecurityError"); return get.call(this, name);
        };
        else if (recovery === "refused fold") Storage.prototype.setItem = function(name, value) {
          if (name === key) throw new DOMException("Full", "QuotaExceededError"); set.call(this, name, value);
        };
        else Object.defineProperty(navigator, "locks", { value: undefined });
      }, { id, primary, tab, exit, recovery });
      await page.goto(url);
      if (recovery === "refused fold") {
        await Promise.all([connected(page), connected(guest)]);
        await expect(editor(guest)).toBeFocused(); await guest.keyboard.press("ArrowRight");
        expect(await text(guest)).toBe("Newest"); expect(await text(page)).toBe("Newest");
        expect(await guest.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).sync, id)).toBe(newest);
      } else {
        const unreadable = recovery === "unreadable exit";
        await expect(page.getByRole("heading", { name: copy[unreadable ? "documents.unreadable" : "save.unavailable"] })).toBeVisible();
        await page.keyboard.press("Tab");
        if (!unreadable) {
          const field = page.getByRole("textbox"); await expect(field).toBeFocused(); await expect(field).toHaveAttribute("readonly", "");
          await expect(field).toHaveValue(recovery === "legacy tab" ? "Only in this tab" : "Newest");
        }
        expect(requests).toEqual([]); await expect(guest.getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
      }
      expect(errors).toEqual([]);
      expect(await page.evaluate(id => [localStorage.getItem(`chiri:document:${id}`), sessionStorage.getItem(`chiri:pending:${id}`),
        localStorage[`chiri:document:${id}:exit:last`] ?? null], id)).toEqual([primary, tab, exit]);
    } finally { await room.close(); }
  });
}

test("Accept under a held save lock keeps unsaved peer typing; neither writer sees the proposal before confirmation and one undo removes only it", async ({ page: a, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    await seed(context, id);
    await a.goto(url); await connected(a); await enter(a);
    const b = await guest.newPage(); await b.goto(url); await connected(b);
    await expect(editor(b)).toBeFocused();
    await b.keyboard.press("Meta+ArrowDown"); await b.keyboard.press("Meta+ArrowRight");
    expect(await editor(b).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.$head.parentOffset)).toBe("other words.".length);
    await ask(a);
    await a.evaluate(id => new Promise<void>(held => { void navigator.locks.request(`chiri:document:${id}`, () => new Promise<void>(release => {
      window.addEventListener("unlock", () => release(), { once: true }); held();
    })); }), id);
    await b.keyboard.type("P");
    await expect.poll(() => text(a)).toContain("other words.P");
    await a.keyboard.press("Control+Enter");
    await b.keyboard.type("EER");
    await expect.poll(() => text(a)).toContain("other words.PEER");
    expect(await text(a)).toContain("utilize"); expect(await text(b)).toContain("utilize");
    expect(await a.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).markdown, id)).toBe(original);
    await a.evaluate(() => window.dispatchEvent(new Event("unlock")));
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    await expect(editor(a)).toBeFocused();
    await expect.poll(() => text(b)).toBe("we use maps.other words.PEER");
    await a.keyboard.press("Control+z");
    await expect.poll(() => text(a)).toBe("we utilize maps.other words.PEER");
    await expect.poll(() => text(b)).toBe(await text(a));
  } finally { await guest.close(); }
});

test("Accept publishes the confirmed disk merge to an online guest; undo leaves the offline tab's words", async ({ page: a, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    await seed(a, id); await a.goto(url); await connected(a); await enter(a); await ask(a);
    const b = await guest.newPage(); await b.goto(url); await connected(b);
    const offline = await context.newPage(); await offline.route("**/api/collaboration/**", r => r.abort());
    await offline.goto(url); await expect(editor(offline)).toHaveAttribute("data-save-state", "saved");
    await enter(offline); await offline.keyboard.press("Meta+ArrowDown"); await offline.keyboard.type("OFFLINE");
    await expect(editor(offline)).toHaveAttribute("data-save-state", "saved");
    expect(await text(b)).not.toContain("OFFLINE");
    await a.keyboard.press("Control+Enter");
    await expect.poll(() => text(b)).toBe("we use maps.other words.OFFLINE");
    await a.keyboard.press("Meta+z");
    await expect.poll(() => text(b)).toBe("we utilize maps.other words.OFFLINE");
    expect(await text(a)).toBe(await text(b));
  } finally { await guest.close(); }
});

test("separately started copies only switch after backup; a full store leaves local words copyable", async ({ page: holder, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`;
  await seed(context, id); await holder.goto(url); await connected(holder);
  for (const denied of [true, false]) {
    const room = await browser.newContext();
    try {
      await seed(room, id, "Private words.");
      if (denied) await room.addInitScript(() => {
        const put = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) { if (key.includes(":backup:")) throw new DOMException("Full", "QuotaExceededError"); put.call(this, key, value); };
      });
      const p = await room.newPage(); await p.goto(url);
      if (denied) {
        await expect(p.getByRole("heading", { name: copy["save.unavailable"] })).toBeVisible();
        await p.keyboard.press("Tab");
        await expect(p.getByRole("textbox")).toHaveValue("Private words.");
        await expect(p.getByRole("textbox")).toHaveAttribute("readonly", "");
      } else {
        await expect(editor(p)).toHaveAttribute("data-collab", "separate");
        expect(await text(p)).toBe(await text(holder));
        expect(await p.evaluate(id => Object.keys(localStorage).filter(k => k.startsWith(`chiri:document:${id}:backup:`))
          .map(k => JSON.parse(localStorage.getItem(k)!).markdown), id)).toContain("Private words.");
      }
      expect(await text(holder)).toBe("we utilize maps.other words.");
    } finally { await room.close(); }
  }
});

test("a guest who is using the documents slip keeps its keyboard when the shared manuscript arrives", async ({ page: a, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    const b = await guest.newPage(); await b.goto(url); await expect(b.getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
    await b.keyboard.press("ControlOrMeta+o"); const search = b.getByRole("combobox"); await expect(search).toBeFocused();
    await seed(context, id); await a.goto(url); await Promise.all([connected(a), connected(b)]);
    await b.keyboard.type("find"); await expect(search).toHaveValue("find");
    expect(await text(b)).toBe("we utilize maps.other words.");
  } finally { await guest.close(); }
});

test("dismissing a repeated Accept during its pre-save still saves typing that follows", async ({ page: a, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    await seed(context, id); await a.goto(url); await connected(a); await enter(a);
    const b = await guest.newPage(); await b.goto(url); await connected(b); await expect(editor(b)).toBeFocused();
    await b.keyboard.press("Meta+ArrowDown"); await ask(a);
    const key = `chiri:document:${id}`;
    await a.evaluate(key => new Promise<void>(held => { void navigator.locks.request(key, () => new Promise<void>(release => {
      addEventListener("unlock", () => release(), { once: true }); held();
    })); }), key);
    await b.keyboard.type("P"); await expect.poll(() => text(a)).toContain("P");
    await a.keyboard.press("Control+Enter"); await a.keyboard.press("Control+Enter"); await a.keyboard.press("Escape");
    await expect(editor(a)).toBeFocused(); await a.keyboard.type("M");
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    await a.evaluate(() => dispatchEvent(new Event("unlock")));
    await expect(editor(a)).toHaveAttribute("data-save-state", "saved");
    const committed = await a.evaluate(key => JSON.parse(localStorage.getItem(key)!).markdown as string, key);
    for (const part of ["P", "M", "utilize"]) expect(committed.split(part)).toHaveLength(2);
    await a.reload(); await connected(a);
    await expect.poll(() => text(a)).toBe(await text(b));
    for (const part of ["P", "M", "utilize"]) expect((await text(a)).split(part)).toHaveLength(2);
  } finally { await guest.close(); }
});

test("a pending adoption protects the latest local draft before pagehide can close its tab", async ({ page: a, context, browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = await browser.newContext();
  try {
    await seed(context, id); await a.goto(url); await connected(a);
    const b = await guest.newPage(), released = Promise.withResolvers<void>();
    await seed(b, id, "Independent.");
    await b.route(`**/api/collaboration/${id}?*`, async route => { await released.promise; await route.continue(); }, { times: 1 });
    await b.goto(url); await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
    await enter(b); await b.keyboard.press("Meta+ArrowRight");
    await b.evaluate(key => new Promise<void>(held => { void navigator.locks.request(key, () => new Promise<void>(() => held())); }), `chiri:document:${id}`);
    await b.keyboard.type("NOW"); released.resolve();
    await expect.poll(() => b.evaluate(id => Object.keys(localStorage).filter(k => k.startsWith(`chiri:document:${id}:backup:`))
      .map(k => JSON.parse(localStorage.getItem(k)!).markdown), id)).toContain("Independent.NOW");
    b.once("dialog", dialog => dialog.accept()); const closed = b.waitForEvent("close"); await b.close({ runBeforeUnload: true }); await closed;
    const reopened = await guest.newPage(); await reopened.goto(url);
    await expect(editor(reopened)).toHaveAttribute("data-collab", "separate");
    expect(await text(reopened)).toBe("we utilize maps.other words.");
    expect(await reopened.evaluate(id => Object.keys(localStorage).filter(k => k.startsWith(`chiri:document:${id}:backup:`))
      .map(k => JSON.parse(localStorage.getItem(k)!).markdown), id)).toContain("Independent.NOW");
  } finally { await guest.close(); }
});

test("two offline tabs close together before their queued writes; reopening folds both once", async ({ context, page: a, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, lock = `chiri:document:${id}`;
  await context.route("**/api/collaboration/**", r => r.abort());
  await seed(a, id); await a.goto(url); await expect(editor(a)).toHaveAttribute("data-save-state", "saved");
  const b = await context.newPage(); await b.goto(url); await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
  const guard = await context.newPage();
  await guard.route("**/test-lock", r => r.fulfill({ contentType: "text/html", body: "Lock holder" })); await guard.goto(`${baseURL}/test-lock`);
  await guard.evaluate(key => new Promise<void>(held => { void navigator.locks.request(key, () => new Promise<void>(release => {
    addEventListener("unlock", () => release(), { once: true }); held();
  })); }), lock);
  await enter(a); await enter(b);
  await Promise.all([a.keyboard.type("AZ"), b.keyboard.type("BY")]);
  await expect.poll(() => guard.evaluate(async key => (await navigator.locks.query()).pending?.filter(l => l.name === key).length, lock)).toBe(2);
  await Promise.all([a, b].map(async p => {
    p.once("dialog", dialog => dialog.accept());
    const closed = p.waitForEvent("close"); await p.close({ runBeforeUnload: true }); await closed;
  }));
  expect(await guard.evaluate(key => Object.keys(localStorage).filter(k => k.startsWith(`${key}:exit:`)).length, lock)).toBe(2);
  await guard.evaluate(() => dispatchEvent(new Event("unlock")));
  const recovered = await context.newPage(); await recovered.goto(url); await expect(editor(recovered)).toHaveAttribute("data-save-state", "saved");
  for (const token of "AZBY") expect((await text(recovered)).split(token)).toHaveLength(2);
  expect(await recovered.evaluate(key => Object.keys(localStorage).filter(k => k.startsWith(`${key}:exit:`)), lock)).toEqual([]);
  await enter(recovered); await recovered.keyboard.type("C");
  await expect(editor(recovered)).toHaveAttribute("data-save-state", "saved");
  for (const token of "AZBYC") expect((await text(recovered)).split(token)).toHaveLength(2);
});

// AI-4: a pending suggestion under the other writer's edits. Writer A asks about the first paragraph; writer B, in its own
// browser context, types elsewhere or in that passage. Real keys follow each state change, with no click, fill or focus.
test("the editor library treats a jump to document start just after focus as a browser focus reset", async ({ page, context, baseURL }) => {
  // shortcut: ProseMirror ignores a jump to the document start within 200 ms of focus; if an upgrade changes this, delete this test and the SPEC sentence
  await page.clock.setFixedTime(Date.now());
  const id = randomUUID(); await seed(context, id); await page.goto(`${baseURL}/d/${id}`); await connected(page);
  const second = editor(page).getByRole("paragraph").last();
  await second.click({ position: { x: 1, y: 8 } });
  await page.keyboard.press("Meta+ArrowUp");
  await expect.poll(() => second.evaluate(el => el.contains(document.getSelection()?.focusNode ?? null))).toBe(true);
  await page.keyboard.type("!");
  expect(await text(page)).toBe("we utilize maps.!other words.");
});

const holdSelectionChange = (p: Page) => p.evaluateHandle(() => {
  const hold = new AbortController();
  document.addEventListener("selectionchange", event => event.stopImmediatePropagation(), { capture: true, signal: hold.signal });
  return hold;
});

for (const peer of ["edit", "caret"] as const) test(`a peer ${peer} received before selectionchange leaves the next key at the pending caret`, async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    // Isolate the two redraws: send text without presence, or a new caret without any text.
    if (peer === "edit") await guest.route("**/api/collaboration/**", route => route.request().method() === "POST" && route.request().postDataJSON().type === "presence"
      ? route.fulfill({ json: { ok: true } }) : route.continue());
    const { b } = await pair(a, guest, baseURL);
    const pending = await holdSelectionChange(a);
    await a.keyboard.press("Meta+ArrowRight");
    if (peer === "edit") {
      await b.keyboard.type("Before ");
      await expect.poll(() => text(a)).toBe("Before we utilize maps.other words.");
    } else {
      await b.keyboard.press("Meta+ArrowDown");
      await expect(editor(a).getByRole("paragraph").last().locator(".writer-caret")).toHaveCount(1);
    }
    await pending.evaluate(hold => hold.abort());
    await a.keyboard.type("!");
    const expected = `${peer === "edit" ? "Before " : ""}we utilize maps.!other words.`;
    await expect.poll(() => Promise.all([text(a), text(b)])).toEqual([expected, expected]);
  } finally { await guest.close(); }
});

test("a single writer's next key stays at the new caret when their own save finishes", async ({ page, context, baseURL }) => {
  const id = randomUUID(); await seed(context, id); await page.goto(`${baseURL}/d/${id}`); await connected(page); await enter(page);
  await page.evaluate(id => new Promise<void>(held => { void navigator.locks.request(`chiri:document:${id}`, () => new Promise<void>(release => {
    window.addEventListener("unlock", () => release(), { once: true }); held();
  })); }), id);
  await page.keyboard.type("A");
  await expect.poll(() => page.evaluate(async id => (await navigator.locks.query()).pending?.some(lock => lock.name === `chiri:document:${id}`), id)).toBe(true);
  const pending = await holdSelectionChange(page);
  await page.keyboard.press("Meta+ArrowRight");
  await page.evaluate(() => dispatchEvent(new Event("unlock")));
  await expect(editor(page)).toHaveAttribute("data-save-state", "saved");
  expect(await editor(page).evaluate(el => {
    const caret = document.getSelection()!;
    return (el as TiptapEditorHTMLElement).editor!.view.posAtDOM(caret.focusNode!, caret.focusOffset);
  })).toBe("Awe utilize maps.".length + 1);
  await pending.evaluate(hold => hold.abort());
  await page.keyboard.type("!");
  expect(await text(page)).toBe("Awe utilize maps.!other words.");
});

test("a save bringing unseen words keeps the next key at the pending native caret", async ({ page: a, context, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, key = `chiri:document:${id}`;
  await seed(a, id); await a.goto(url); await connected(a);
  const b = await context.newPage();
  await b.route("**/api/collaboration/**", r => r.abort());
  await b.goto(url); await enter(b); await b.keyboard.type("Before ");
  await expect.poll(() => b.evaluate(key => JSON.parse(localStorage.getItem(key)!).markdown, key)).toBe(`Before ${original}`);
  expect(await text(a)).toBe("we utilize maps.other words.");
  await enter(a);
  await a.evaluate(key => new Promise<void>(held => { void navigator.locks.request(key, () => new Promise<void>(release => {
    addEventListener("unlock", () => release(), { once: true }); held();
  })); }), key);
  await a.keyboard.type("A");
  await expect.poll(() => a.evaluate(async key => (await navigator.locks.query()).pending?.some(lock => lock.name === key), key)).toBe(true);
  const pending = await holdSelectionChange(a);
  await a.keyboard.press("Meta+ArrowRight");
  expect(await editor(a).evaluate(el => {
    const view = (el as TiptapEditorHTMLElement).editor!.view, caret = document.getSelection()!;
    return [view.posAtDOM(caret.focusNode!, caret.focusOffset), view.state.selection.head];
  })).toEqual(["Awe utilize maps.".length + 1, 2]);
  await a.evaluate(() => dispatchEvent(new Event("unlock")));
  await expect(editor(a)).toHaveAttribute("data-save-state", "saved");
  const merged = await editor(a).getByRole("paragraph").first().innerText();
  expect(merged).toMatch(/^(?:ABefore |Before A)we utilize maps\.$/);
  await pending.evaluate(hold => hold.abort()); await a.keyboard.type("!");
  expect(await text(a)).toBe(`${merged}!other words.`);
});

test("twenty real keys behind a slow edit acknowledgement send just one following batch", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext(), release = Promise.withResolvers<void>();
  try {
    const { b } = await pair(a, guest, baseURL);
    let edits = 0;
    await a.route("**/api/collaboration/**", async route => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().type !== "update") return route.continue();
      edits++;
      const response = await route.fetch();
      await release.promise; await route.fulfill({ response });
    });
    const keys = "abcdefghijklmnopqrst", expected = `${keys}we utilize maps.other words.`;
    await a.keyboard.type(keys, { delay: 60 }); // Slower than a 30 ms batch; still no ACK.
    expect(await text(a)).toBe(expected);
    expect(edits).toBe(1);
    release.resolve();
    await expect.poll(() => text(b)).toBe(expected);
    expect(edits).toBe(2);
  } finally { release.resolve(); await a.unrouteAll({ behavior: "wait" }); await guest.close(); }
});

test("the same writer rejoins and exchanges new keys before an old edit acknowledgement arrives", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext(), release = Promise.withResolvers<void>();
  try {
    // DSN-8: a hidden page keeps its stream while its browser holds at most four. Here four other pages' streams are held
    // already (their locks), so hiding gives this stream up, as it always did.
    await a.addInitScript(() => { for (let i = 0; i < 4; i++) void navigator.locks.request(`chiri:stream:other-${i}`, () => new Promise(() => {})); });
    const { b } = await pair(a, guest, baseURL);
    let held = false;
    await a.route("**/api/collaboration/**", async route => {
      if (held || route.request().method() !== "POST" || route.request().postDataJSON().type !== "update") return route.continue();
      held = true;
      const response = await route.fetch(); await release.promise; await route.fulfill({ response });
    });
    await a.keyboard.type("X"); await expect.poll(() => text(b)).toBe("Xwe utilize maps.other words.");
    await a.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await expect(editor(a)).toHaveAttribute("data-collab", "reconnecting"); await a.keyboard.type("Y");
    await a.evaluate(() => { Reflect.deleteProperty(document, "hidden"); document.dispatchEvent(new Event("visibilitychange")); });
    await connected(a); await a.keyboard.type("Z");
    await expect.poll(() => text(b)).toBe("XYZwe utilize maps.other words.");
    await b.keyboard.press("Meta+ArrowDown"); await b.keyboard.type("!");
    await expect.poll(() => text(a)).toBe("XYZwe utilize maps.other words.!");
  } finally { release.resolve(); await a.unrouteAll({ behavior: "wait" }); await guest.close(); }
});

test("a rejoining writer no longer sees a peer who left in their absence", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { b } = await pair(a, guest, baseURL);
    await b.keyboard.press("ArrowRight");
    const peer = pens(a); // The other writer's mark in the roster.
    await expect(peer).toHaveCount(1);
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await expect(editor(a)).toHaveAttribute("data-collab", "reconnecting");
    await a.keyboard.type("X"); await b.close();
    await expect.poll(() => a.evaluate(async () => (await (await fetch(`/api/collaboration/${location.pathname.split("/").pop()}?client=1`,
      { headers: { Accept: "application/json" } })).json()).presence.length)).toBe(0);
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await connected(a); await a.keyboard.type("Y");
    expect(await text(a)).toBe("XYwe utilize maps.other words.");
    await expect(peer).toHaveCount(0);
    await expect(editor(a).locator(".writer-caret")).toHaveCount(0);
  } finally { await guest.close(); }
});

test("a word typed immediately after a click in another paragraph lands at the click in both copies", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { b } = await pair(a, guest, baseURL);
    await Promise.all([
      (async () => {
        await editor(a).getByRole("paragraph").last().click({ position: { x: 1, y: 8 } });
        await a.keyboard.type("Here ");
      })(),
      b.keyboard.type("Before ", { delay: 20 }),
    ]);
    const expected = "Before we utilize maps.Here other words.";
    await expect.poll(() => Promise.all([text(a), text(b)])).toEqual([expected, expected]);
  } finally { await guest.close(); }
});

// The time from the next press of `key` to the session state `state`, measured in the page.
async function timed(page: Page, key: string, state: string) {
  await page.evaluate(({ key, state }) => {
    const editor = document.querySelector('[data-testid="editor"]')!;
    (window as unknown as { settled: Promise<number> }).settled = new Promise(resolve => {
      let pressed = 0;
      addEventListener("keydown", event => { if (!pressed && event.key === key) pressed = performance.now(); }, { capture: true });
      new MutationObserver((_, watch) => {
        if (pressed && editor.getAttribute("data-session-state") === state) { watch.disconnect(); resolve(performance.now() - pressed); }
      }).observe(editor, { attributeFilter: ["data-session-state"] });
    });
  }, { key, state });
  return () => page.evaluate(() => (window as unknown as { settled: Promise<number> }).settled);
}
test("typing in another paragraph leaves the suggestion pending on its words, and Accept lands within a second while it goes on", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL);
    await b.keyboard.press("Meta+ArrowDown");
    await ask(a);
    const shown = await marks(a);
    expect(shown.length).toBeGreaterThan(0);
    const other = steadily(b, " and then some more words");
    await expect.poll(() => text(a)).toContain("other words. and");
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    expect(await marks(a)).toEqual(shown);
    expect(await text(a)).toContain("we utilize maps."); // Nothing is applied by itself.
    const accepted = await timed(a, "Enter", "idle");
    await a.keyboard.press("Control+Enter");
    expect(await accepted()).toBeLessThan(1000);
    expect(other.typing()).toBe(true);
    await other.done;
    const final = "we use maps.other words. and then some more words";
    await expect.poll(() => text(b)).toBe(final);
    await expect.poll(() => text(a)).toBe(final);
  } finally { await guest.close(); }
});

test("an edit to the passage makes it out of date; the half-typed Refine keeps its words and focus, and Enter asks once with them within a second while the other writer types", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL), sent = asked(a), refine = a.getByTestId("refine");
    await ask(a);
    await a.keyboard.type("shor");
    await b.keyboard.press("Meta+ArrowUp");
    await b.keyboard.type("X");
    await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
    await a.keyboard.type("ter");
    await expect(refine).toHaveValue("shorter");
    await expect(refine).toBeFocused();
    await expect(a.getByTestId("accept")).toBeDisabled();
    await expect(a.getByTestId("stale-notice")).toHaveText(copy["stale.notice"]);
    const slot = editor(a).locator(":scope > p").first();
    await expect(slot).toContainText("Xwe ");
    await expect(slot.locator("del")).toHaveText("utilize");
    await expect(slot.locator("ins")).toHaveText("use");
    await expect(a.getByTestId("regenerate")).toBeEnabled();
    await b.keyboard.press("Meta+ArrowDown");
    const other = steadily(b, " and then some more words");
    await expect.poll(() => text(a)).toContain("other words. and");
    // A peer save can't finish under this lock. Reinstating the old flush loop takes at least 1.5 s here.
    await a.evaluate(() => new Promise<void>(held => { void navigator.locks.request(`chiri:document:${location.pathname.split("/").pop()}`, () => new Promise<void>(free => {
      addEventListener("keydown", () => setTimeout(free, 1500), { capture: true, once: true }); held();
    })); }));
    const regenerated = await timed(a, "Enter", "pending");
    await a.keyboard.press("Enter");
    expect(await regenerated()).toBeLessThan(1000);
    expect(other.typing()).toBe(true);
    expect(sent).toHaveLength(2);
    const again = sent[1]!;
    expect(again).toMatchObject({ instruction: "shorter", history: [] });
    expect(again.markdown.slice(again.target.from, again.target.to)).toBe("Xwe utilize maps.");
    await a.keyboard.press("Control+Enter");
    await other.done;
    const final = "Xwe use maps.other words. and then some more words";
    await expect.poll(() => text(b)).toBe(final);
    await expect.poll(() => text(a)).toBe(final);
    expect(sent).toHaveLength(2);
  } finally { await guest.close(); }
});

test("two offline punctuation deletions leave the surviving passage out of date, not gone", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { b } = await pair(a, guest, baseURL, "We utilize maps!\n\nSouth gate!"), sent = asked(a);
    await ask(a); await a.keyboard.type("shor");
    await editor(b).getByRole("paragraph").first().click(); await b.keyboard.press("Meta+ArrowRight");
    await b.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await expect(editor(b)).toHaveAttribute("data-collab", "reconnecting");
    await b.keyboard.press("Backspace");
    await b.keyboard.press("Meta+ArrowDown"); await b.keyboard.press("Backspace");
    expect(await text(b)).toBe("We utilize mapsSouth gate");
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    await b.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect.poll(() => text(a)).toBe("We utilize mapsSouth gate");
    await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
    await a.keyboard.type("ter"); await expect(a.getByTestId("refine")).toHaveValue("shorter");
    await expect(a.getByTestId("regenerate")).toBeEnabled();
    await a.keyboard.press("Enter"); await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    const request = sent.at(-1)!;
    expect(request.markdown.slice(request.target.from, request.target.to)).toBe("We utilize maps");
  } finally { await guest.close(); }
});

test("surrounding the passage on rejoin leaves the half-typed Refine focused and the diff on the surviving words", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL), sent = asked(a);
    await ask(a); await a.keyboard.type("shor");
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await b.keyboard.press("Meta+ArrowUp"); await b.keyboard.type("(");
    await b.keyboard.press("Meta+ArrowRight"); await b.keyboard.type(")");
    await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
    await a.keyboard.type("ter");
    await expect(a.getByTestId("refine")).toBeFocused();
    await expect(a.getByTestId("refine")).toHaveValue("shorter");
    await expect(a.getByTestId("accept")).toBeDisabled();
    await expect(editor(a).locator("del")).toHaveText("utilize");
    await expect(editor(a).locator("ins")).toHaveText("use");
    await a.keyboard.press("Enter"); await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    const request = sent.at(-1)!;
    expect(request.instruction).toBe("shorter");
    expect(request.markdown.slice(request.target.from, request.target.to)).toBe("(we utilize maps.)");
    expect(await text(b)).toBe("(we utilize maps.)other words.");
  } finally { await guest.close(); }
});

test("out of date with a blank field, Enter does nothing; Regenerate asks the original once and discards spaces", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL), sent = asked(a), refine = a.getByTestId("refine");
    await ask(a);
    await b.keyboard.press("Meta+ArrowUp");
    await b.keyboard.type("X");
    await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
    await a.keyboard.type("  ");
    await a.keyboard.press("Enter");
    await a.keyboard.press("Tab");
    await expect(a.getByTestId("regenerate")).toBeFocused();
    await a.keyboard.press("Enter");
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    expect(sent.map(({ instruction }) => instruction)).toEqual(["Improve", "Improve"]);
    expect(sent[1]!.markdown.slice(sent[1]!.target.from, sent[1]!.target.to)).toBe("Xwe utilize maps.");
    await expect(refine).toHaveValue("");
  } finally { await guest.close(); }
});

test("a peer caret at either edge leaves the pending passage and its marks unchanged", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL);
    await ask(a);
    const shown = await marks(a), caret = editor(a).locator(".writer-caret");
    for (const [key, offset] of [["Meta+ArrowRight", original.indexOf("\n")], ["Meta+ArrowLeft", 0]] as const) {
      await b.keyboard.press(key);
      await expect.poll(() => caret.evaluate(el => {
        const root = el.closest<TiptapEditorHTMLElement>(".ProseMirror");
        return el.isConnected && root
          ? root.editor!.view.posAtDOM(el.parentNode!, Array.from(el.parentNode!.childNodes).indexOf(el))
          : null;
      })).toBe(offset + 1);
      await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
      expect(await marks(a)).toEqual(shown);
    }
    await a.keyboard.press("Control+Enter");
    await expect.poll(() => text(b)).toBe("we use maps.other words.");
  } finally { await guest.close(); }
});

test("a selected request in flight keeps its underline and stale diff; the Regenerate button sends the field's words", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext(), reply = Promise.withResolvers<void>();
  try {
    const { a, b } = await pair(page, guest, baseURL), sent = asked(a);
    await a.route("**/api/suggestions", async route => { await reply.promise; await route.continue(); }, { times: 1 });
    for (let i = 0; i < "we ".length; i++) await a.keyboard.press("ArrowRight");
    for (let i = 0; i < "utilize".length; i++) await a.keyboard.press("Shift+ArrowRight");
    await a.keyboard.press("Control+k");
    await a.keyboard.type("Improve"); await a.keyboard.press("Enter");
    await expect(editor(a)).toHaveAttribute("data-session-state", "generating");
    await a.keyboard.press("Enter");
    await b.keyboard.press("Meta+ArrowUp"); await b.keyboard.type("X");
    await expect.poll(() => text(a)).toContain("Xwe utilize");
    await expect(editor(a).locator("[data-selection-focus]")).toHaveText("utilize");
    reply.resolve();
    await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
    await a.keyboard.press("Tab");
    const regen = a.getByTestId("regenerate"), field = a.getByTestId("refine");
    await expect(regen).toBeFocused();
    await expect(editor(a).locator("del")).toHaveText("utilize");
    await expect(editor(a).locator("ins")).toHaveText("use");
    await a.keyboard.press("Shift+Tab"); await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(copy["stale.notice"]);
    await a.keyboard.press("Shift+Tab"); await expect(editor(a)).toBeFocused();
    await a.keyboard.press("Tab"); await expect(regen).toBeFocused();
    await a.keyboard.press("Shift+Tab"); await a.keyboard.type("shorter");
    await a.keyboard.press("Tab"); await expect(regen).toBeFocused(); await a.keyboard.press("Enter");
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    expect(sent.at(-1)).toMatchObject({ instruction: "shorter", focus: "utilize", history: [] });
    expect(await text(b)).toBe("Xwe utilize maps.other words.");
  } finally { reply.resolve(); await guest.close(); }
});

test("revealing a quiet out-of-date change from the keyboard returns to Regenerate", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext(), reply = Promise.withResolvers<void>();
  try {
    const { a, b } = await pair(page, guest, baseURL, ["we utilize maps.", ...Array.from({ length: 40 }, (_, i) => `Line ${i}.`)].join("\n\n"));
    await a.route("**/api/suggestions", async route => { await reply.promise; await route.continue(); }, { times: 1 });
    await a.keyboard.press("Control+k"); await a.keyboard.type("Improve"); await a.keyboard.press("Enter");
    await expect(editor(a)).toHaveAttribute("data-session-state", "generating");
    await a.keyboard.press("Shift+Tab"); await a.keyboard.press("Meta+ArrowDown"); await a.keyboard.type("A");
    await b.keyboard.press("Meta+ArrowUp"); await b.keyboard.type("X"); await expect.poll(() => text(a)).toContain("Xwe utilize");
    reply.resolve();
    await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
    const show = a.getByTestId("show");
    await expect(show).toHaveAttribute("data-floating-show", "");
    await a.keyboard.press("Tab"); await expect(show).toBeFocused();
    await a.keyboard.press("Enter"); await expect(a.getByTestId("regenerate")).toBeFocused();
    await a.keyboard.press("Shift+Tab"); await expect(a.getByTestId("refine")).toBeFocused();
  } finally { reply.resolve(); await guest.close(); }
});

// The binding also applies this writer's own undo and redo as whole-block steps: they must move the passage, not lose it.
for (const where of ["elsewhere", "across the passage"] as const) {
  test(`this writer's own undo and redo ${where} keep a pending suggestion ${where === "elsewhere" ? "pending on its words" : "as out of date, never gone"}`, async ({ page: a, baseURL }) => {
    const id = randomUUID();
    await seed(a.context(), id, "we utilize maps.\n\nmiddle words.\n\nother words.");
    await a.goto(`${baseURL}/d/${id}`); await connected(a); await enter(a);
    // Something to take back before asking: words in the last paragraph, or in the passage itself.
    if (where === "elsewhere") { await a.keyboard.press("Meta+ArrowDown"); await a.keyboard.type("Y"); await a.keyboard.press("Meta+ArrowUp"); }
    else await a.keyboard.type("X");
    await ask(a);
    const shown = await marks(a), typed = await text(a);
    expect(shown.length).toBeGreaterThan(0);
    await a.keyboard.press("Shift+Tab");
    await expect(editor(a)).toBeFocused();
    await a.keyboard.press("Control+z");
    await expect.poll(() => text(a)).toBe("we utilize maps.middle words.other words.");
    if (where === "elsewhere") {
      await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
      expect(await marks(a)).toEqual(shown);
    } else {
      await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
      await expect(a.getByTestId("stale-notice")).toHaveText(copy["stale.notice"]);
    }
    await a.keyboard.press("Control+Shift+z");
    await expect.poll(() => text(a)).toBe(typed);
    await expect(editor(a)).toHaveAttribute("data-session-state", where === "elsewhere" ? "pending" : "stale");
    if (where === "elsewhere") expect(await marks(a)).toEqual(shown);
    else await expect(a.getByTestId("stale-notice")).toHaveText(copy["stale.notice"]);
  });
}

test("a rejoin that deletes the passage and edits its neighbour parks the keyboard on the gone notice through both writers' next keys", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL);
    await ask(a);
    await a.keyboard.type("a half-typed thought");
    // Disconnect A's stream without unmounting the bar. Rejoining gets one snapshot containing both of B's edits.
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await b.keyboard.press("Meta+ArrowUp");
    await b.keyboard.press("Shift+ArrowDown");
    await b.keyboard.press("Backspace");
    await b.keyboard.press("Meta+ArrowDown");
    await b.keyboard.type("Y");
    await expect.poll(() => text(b)).toBe("other words.Y");
    await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
    expect(await text(a)).toBe("we utilize maps.other words.");
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect.poll(() => text(a)).toBe("other words.Y");
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    const gone = a.getByRole("main").getByTestId("stale-notice");
    await expect(gone).toHaveText(copy["stale.gone"]);
    await a.keyboard.type("nothing"); await a.keyboard.press("Enter");
    await expect(gone).toBeFocused();
    await b.keyboard.type("B");
    await expect.poll(() => text(a)).toBe("other words.YB");
    await expect(gone).toBeFocused();
    expect(await text(b)).toBe("other words.YB");
    await a.keyboard.press("Escape");
    await expect(editor(a)).toBeFocused();
    await expect(gone).toBeVisible();
    await a.keyboard.type("Z");
    await expect.poll(() => text(a)).toContain("Z");
    await expect(gone).toHaveCount(0);
    await expect.poll(() => text(b)).toBe(await text(a));
  } finally { await guest.close(); }
});

test("removing the passage and trimming a different paragraph to its exact words cannot leave Accept on that paragraph", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL, "we utilize maps.\n\nCosts\n\nwe utilize maps. plan");
    await ask(a); await a.keyboard.type("stay here");
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await b.keyboard.press("Meta+ArrowUp"); await b.keyboard.press("Shift+ArrowDown"); await b.keyboard.press("Backspace");
    await b.keyboard.press("Meta+ArrowRight"); await b.keyboard.type("!");
    await b.keyboard.press("Meta+ArrowDown");
    for (let i = 0; i < " plan".length; i++) await b.keyboard.press("Backspace");
    await expect.poll(() => text(b)).toBe("Costs!we utilize maps.");
    await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    await a.keyboard.press("Control+Enter");
    await expect(a.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
    expect(await text(a)).toBe("Costs!we utilize maps.");
    expect(await text(b)).toBe("Costs!we utilize maps.");
  } finally { await guest.close(); }
});

test("one undo reverses exactly an Accept made right after typing, while the other writer types", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL, "we utilize maps.\n\nmiddle words.\n\nother words.");
    await b.keyboard.press("Meta+ArrowDown");
    await ask(a);
    await a.keyboard.press("Shift+Tab");
    await expect(editor(a)).toBeFocused();
    await a.keyboard.press("ArrowDown");
    await a.keyboard.press("Meta+ArrowRight");
    const other = steadily(b, " and then some more words");
    await expect.poll(() => text(a)).toContain("other words. and");
    await a.keyboard.type("ZZ");
    await a.keyboard.press("Control+Enter");
    await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    expect(await text(a)).toContain("we use maps.middle words.ZZ");
    await a.keyboard.press("Control+z");
    await expect.poll(() => text(a)).toContain("we utilize maps.middle words.ZZ");
    await other.done;
    const final = "we utilize maps.middle words.ZZother words. and then some more words";
    await expect.poll(() => text(b)).toBe(final);
    await expect.poll(() => text(a)).toBe(final);
  } finally { await guest.close(); }
});

test.describe("native foreground tabs", () => {
  test("eight tabs leave the front tab able to sync in both directions and ask the fake provider", async ({ browser, playwright, baseURL }) => {
    test.setTimeout(60_000);
    // As in the relay contract test, opt out of Playwright making all tabs appear visible.
    const session = await browser.newBrowserCDPSession(), { arguments: args } = await session.send("Browser.getBrowserCommandLine");
    const profile = args.find(arg => arg.startsWith("--user-data-dir="))!.slice("--user-data-dir=".length);
    const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
    const native = await playwright.chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true });
    const context = native.contexts()[0]!, id = randomUUID(), url = `${baseURL}/d/${id}`;
    const peerBrowser = await playwright.chromium.launch(), peer = await peerBrowser.newContext();
    try {
      const first = await context.newPage(); await seed(first, id); await first.goto(url); await connected(first);
      const other = await peer.newPage(); await other.goto(url); await connected(other);
      await other.keyboard.press("ArrowRight");
      let front = first;
      for (let i = 1; i < 8; i++) {
        const previous = front;
        front = await context.newPage(); await front.bringToFront(); await front.goto(url);
        await expect.poll(() => previous.evaluate(() => document.hidden)).toBe(true);
        await connected(front);
      }
      expect(context.pages().filter(p => p.url() === url)).toHaveLength(8);
      await enter(front); await front.keyboard.type("F");
      await expect.poll(() => text(other)).toContain("Fwe utilize");
      await other.keyboard.type("G");
      await expect.poll(() => text(front)).toContain("G");
      await ask(front);
      await front.keyboard.press("Escape");
      await expect(editor(front)).toHaveAttribute("data-session-state", "idle");
      expect(await text(front)).toBe(await text(other));
    } finally { await peerBrowser.close(); await native.close(); }
  });
});
