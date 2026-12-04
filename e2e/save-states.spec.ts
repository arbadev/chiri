import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";

async function open(page: Page) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

async function noAsk(page: Page) {
  const editor = page.getByTestId("editor"), first = editor.locator("p").first();
  await first.dblclick();
  await expect(page.getByTestId("ask")).not.toBeVisible();
  const text = (await first.textContent())!;
  expect(await editor.evaluate(el => ["ctrlKey", "metaKey"].map(mod => el.dispatchEvent(
    new KeyboardEvent("keydown", { key: "k", [mod]: true, bubbles: true, cancelable: true }),
  )))).toEqual([false, false]);
  await editor.press("ControlOrMeta+k");
  // On a Mac, Control K is also the native "delete to the end of the paragraph", with a selection and at the caret.
  await editor.press("Control+k");
  await editor.press("ArrowLeft");
  await editor.press("Control+k");
  await expect(first).toHaveText(text);
  await expect(editor).toHaveAttribute("data-session-state", "idle");
}

// Storage that refuses every write until it is allowed again, as a full quota does.
const refuseSaves = (page: Page, refuse: boolean) => page.evaluate(refuse => {
  const w = window as unknown as { allowedSetItem?: Storage["setItem"] };
  w.allowedSetItem ??= Storage.prototype.setItem;
  Storage.prototype.setItem = refuse ? () => { throw new DOMException("Full", "QuotaExceededError"); } : w.allowedSetItem;
}, refuse);

// Types at the end of the block holding `text`. The caret is placed by script: two clicks on one spot read as a double-click.
async function typeAtEnd(page: Page, text: string, typed: string) {
  await page.getByTestId("editor").evaluate((el, text) => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    let end = -1;
    tiptap.state.doc.forEach((node, pos) => { if (end < 0 && node.textContent.includes(text)) end = pos + node.nodeSize - 1; });
    tiptap.commands.setTextSelection(end);
    tiptap.view.focus();
  }, text);
  await page.keyboard.insertText(typed);
}

async function expectPhoneWarning(page: Page) {
  await page.setViewportSize({ width: 360, height: 740 });
  const header = page.getByRole("banner");
  await expect(header.getByText("Demo mode", { exact: true })).toBeVisible();
  const { width, height, headerHeight, lines } = await header.getByRole("alert").evaluate(warning => {
    const banner = warning.closest("header")!, range = document.createRange();
    const badge = [...banner.children].find(el => el.textContent === "Demo mode")!;
    range.selectNodeContents(warning);
    const { width, height } = badge.getBoundingClientRect();
    return { width, height, headerHeight: banner.getBoundingClientRect().height, lines: [...range.getClientRects()].map(({ left, right }) => ({ left, right })) };
  });
  expect(width).toBeGreaterThan(height);
  expect(headerHeight).toBeLessThanOrEqual(120);
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) {
    expect(line.left).toBeGreaterThanOrEqual(0);
    expect(line.right).toBeLessThanOrEqual(360);
  }
}

test("closing immediately after typing keeps the last characters in a newly opened tab", async ({ page, context }) => {
  const editor = await open(page);
  await editor.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" kept on close");
  page.once("dialog", dialog => dialog.accept());
  const closed = page.waitForEvent("close");
  await page.close({ runBeforeUnload: true });
  await closed;
  const reopened = await open(await context.newPage());
  await expect(reopened).toContainText(" kept on close");
});

test("a successful exit save never reopens as a conflict after the next writer saves", async ({ page: a, context }) => {
  const first = await open(a);
  await first.locator("p").first().click();
  await a.keyboard.insertText("saved before leaving");
  await a.goto("about:blank");
  const b = await context.newPage(), next = await open(b);
  await expect(next).toContainText("saved before leaving");
  await next.locator("p").first().click();
  await b.keyboard.insertText("next writer");
  await expect(next).toHaveAttribute("data-save-state", "saved");
  const reopened = await open(a);
  await expect(reopened).toContainText("next writer");
});

test("a queued save committed on navigation never conflicts with a later writer", async ({ page: a, context }) => {
  await context.route("**/api/collaboration/**", route => route.abort());
  const first = await open(a), b = await context.newPage(), second = await open(b);
  await b.evaluate(() => {
    const key = `chiri:document:${localStorage.getItem("chiri:current-document")}`;
    void navigator.locks.request(key, () => new Promise<void>(resolve => window.addEventListener("release-test-lock", () => resolve(), { once: true })));
  });
  await first.locator("p").first().click();
  await a.keyboard.insertText("queued until exit");
  await expect.poll(() => b.evaluate(async () => (await navigator.locks.query()).pending?.length)).toBe(1);
  a.once("dialog", dialog => dialog.accept());
  await a.goto("about:blank");
  await b.evaluate(() => window.dispatchEvent(new Event("release-test-lock")));
  await b.reload();
  await expect(second).toContainText("queued until exit");
  await second.locator("p").first().click();
  await b.keyboard.insertText("subsequent edit");
  await expect(second).toHaveAttribute("data-save-state", "saved");
  await a.goto("/");
  await expect(first).toHaveAttribute("data-save-state", "saved");
  await expect(first).toContainText("subsequent edit");
});

for (const denied of ["locks", "localStorage"]) {
  test(`a tab-only draft warns on leaving even without another edit when ${denied} is denied`, async ({ page }) => {
    await page.route("**/api/collaboration/**", route => route.abort());
    const editor = await open(page);
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("chiri:document:")) throw new DOMException("Full", "QuotaExceededError");
        set.call(this, key, value);
      };
    });
    await editor.locator("p").first().click();
    await page.keyboard.type("only in this tab");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    const draft = await page.evaluate(() => JSON.parse(sessionStorage.getItem(`chiri:pending:${localStorage.getItem("chiri:current-document")}`)!));
    expect(draft).toMatchObject({ markdown: expect.stringContaining("only in this tab"), sync: expect.any(String) });
    await page.addInitScript(denied => {
      if (denied === "locks") Object.defineProperty(navigator, "locks", { value: undefined });
      else Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
    }, denied);
    await page.reload();
    await expect(editor).toContainText("only in this tab");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    await editor.click();
    expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  });
}

test("a stale tab merges both writers once, can Ask, and both reopen the same saved words", async ({ page: a, context }) => {
  await context.route("**/api/collaboration/**", route => route.abort()); // Meet on disk, not via the relay.
  const first = await open(a), b = await context.newPage(), second = await open(b);
  await first.locator("p").first().click();
  await a.keyboard.insertText("winning words");
  await expect(first).toHaveAttribute("data-save-state", "saved");
  await second.locator("p").first().click();
  await b.keyboard.insertText("losing words");
  await expect(second).toHaveAttribute("data-save-state", "saved");
  await b.keyboard.press("ControlOrMeta+k");
  await expect(b.getByTestId("prompt")).toBeFocused();
  await b.keyboard.press("Escape");
  await Promise.all([b.reload(), a.reload()]);
  for (const sheet of [first, second]) {
    await expect(sheet).toHaveAttribute("data-save-state", "saved");
    const text = await sheet.innerText();
    for (const token of ["winning words", "losing words"]) expect(text.split(token)).toHaveLength(2);
  }
  expect(await first.innerText()).toBe(await second.innerText());
});

test("after undoing a refused autosave, a clean conflict points to the saved words in a fresh tab", async ({ page: a, context }) => {
  await context.route("**/api/collaboration/**", route => route.abort());
  const first = await open(a), b = await context.newPage(), second = await open(b);
  const original = await second.innerText();
  await first.locator("p").first().click();
  await a.keyboard.insertText("Newest saved words.");
  await expect(first).toHaveAttribute("data-revision", "1");
  // Healthy histories merge. Only the losing tab sees a history it cannot reconcile.
  await b.evaluate(() => {
    const key = `chiri:document:${localStorage.getItem("chiri:current-document")}`;
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      const raw = get.call(this, name);
      return raw && name === key ? JSON.stringify({ ...JSON.parse(raw), sync: "unreadable" }) : raw;
    };
  });
  await second.locator("p").first().click();
  await b.keyboard.insertText("My edit.");
  const notice = b.getByRole("banner").getByRole("alert");
  await expect(notice).toHaveText(copy["save.conflict"]);
  await b.keyboard.press("ControlOrMeta+z");
  await expect(second).toHaveText(original, { useInnerText: true });
  await expect(notice).toHaveText(copy["save.conflictClean"]);
  const fresh = await context.newPage();
  await fresh.goto(b.url());
  await expect(fresh.getByTestId("editor")).toHaveAttribute("data-revision", "1");
  await expect(fresh.getByTestId("editor")).toContainText("Newest saved words.");
  await expect(second).toHaveAttribute("data-revision", "0");
});

test("a failed save closes the prompt without a request and leaves the writer's words copyable", async ({ page }) => {
  const editor = await open(page);
  await editor.locator("p").first().click();
  await editor.press("ControlOrMeta+k");
  await expect(page.getByTestId("quick-improve")).toBeVisible();
  const sent: string[] = [];
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) sent.push(req.url()); });
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
    tiptap.view.dispatch(tiptap.state.tr.insertText("copy me", 2));
  });
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-save-state", "unavailable");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(editor).toContainText("copy me");
  await expect(page.getByText("Can't save in this browser. Copy your text before leaving.")).toBeVisible();
  await expectPhoneWarning(page);
  await noAsk(page);
  expect(sent).toEqual([]);
});

test("while storage refuses saves, a pending suggestion keeps its bar, says why, and comes back once saving works", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const editor = await open(page), first = editor.locator(":scope > p").first();
  const accept = page.getByTestId("accept"), refine = page.getByTestId("refine"), why = page.getByText(copy["save.blocked"], { exact: true });
  await editor.locator(":scope > p").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await refuseSaves(page, true);
  await typeAtEnd(page, "Try the draft below", " Kept.");
  await expect(editor).toHaveAttribute("data-save-state", "unavailable");
  await expect(accept).toBeDisabled();
  await expect(refine).toBeDisabled();
  await expect(why).toBeVisible();
  // A screen reader that comes across them hears why they wait.
  for (const control of [accept, refine]) await expect(control).toHaveAccessibleDescription("Demo mode: tightened the wording. Saving is blocked; see the notice at the top.");
  await expect(page.getByTestId("reject")).toBeEnabled();
  // Tab, as if to refine, stops at the reason: words typed there close nothing and never reach the document.
  await page.keyboard.press("Tab");
  await expect(why).toBeFocused();
  // Nor does the page jump: Space on the line would otherwise scroll it, smoothly, a screen down.
  await page.evaluate(() => new Promise(resolve => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  const scrolls = page.evaluate(() => new Promise<boolean>(resolve => {
    addEventListener("scroll", () => resolve(true), { once: true });
    setTimeout(() => resolve(false), 1000);
  }));
  await page.keyboard.type("shorter please");
  expect(await scrolls).toBe(false);
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expect(first).toHaveText(/asks about the whole paragraph\. Kept\.$/);
  await page.keyboard.press("ControlOrMeta+Enter");
  // Wait for the save that Accept tried, so it cannot land after storage is allowed again.
  await page.evaluate(() => navigator.locks.request(`chiri:document:${localStorage.getItem("chiri:current-document")}`, () => undefined));
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  // Typing on while storage still refuses keeps the decisions waiting: no flash of "Saving…".
  await typeAtEnd(page, "Try the draft below", " More.");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  expect([await editor.getAttribute("data-save-state"), await accept.isDisabled()]).toEqual(["unavailable", true]);
  await refuseSaves(page, false);
  await typeAtEnd(page, "Try the draft below", " Again.");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expect(accept).toBeEnabled();
  await expect(refine).toBeEnabled();
  await expect(why).toHaveCount(0);
  await expect(accept).toHaveAccessibleDescription("Demo mode: tightened the wording.");
  await accept.click();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!).markdown as string);
  await expect.poll(stored).toContain("asks about the whole paragraph. Kept. More. Again.\n\nWe can use the seed shelf");
});

test("Accept on unsaved typing merges another tab's sentence; one undo reverses only Accept", async ({ page: a, context }) => {
  await context.route("**/api/collaboration/**", route => route.abort());
  const first = await open(a), seed = first.locator(":scope > p").filter({ hasText: "seed shelf" });
  const original = (await seed.textContent())!;
  await seed.click();
  await a.keyboard.press("ControlOrMeta+k");
  await a.getByTestId("quick-improve").click();
  await expect(first).toHaveAttribute("data-session-state", "pending");
  const b = await context.newPage(), second = await open(b);
  await typeAtEnd(b, "Try the draft below", " Theirs.");
  await expect(second).toHaveAttribute("data-save-state", "saved");
  // Accept right after typing: its own save is the one that meets the other tab's revision.
  await typeAtEnd(a, "Try the draft below", " Mine.");
  await a.keyboard.press("ControlOrMeta+Enter");
  await expect(first).toHaveAttribute("data-session-state", "idle");
  await expect(seed).toHaveText(/^We can use the seed shelf/);
  await expect(first).toHaveAttribute("data-save-state", "saved");
  await a.keyboard.press("ControlOrMeta+z");
  await expect(seed).toHaveText(original);
  for (const token of [" Mine.", " Theirs."]) expect((await first.innerText()).split(token)).toHaveLength(2);
  await expect(first).toHaveAttribute("data-save-state", "saved");
  await b.reload();
  await expect(second).toHaveAttribute("data-save-state", "saved");
  expect(await second.innerText()).toBe(await first.innerText());
});

// A is clean: the write queued behind B's lock is the proposed replacement itself, not an earlier autosave.
for (const action of ["conflict", "quota", "unavailable", "type", "refine", "reject", "documents slip", "reject then reload", "type then reload"] as const) {
  test(`clean Accept waits for its own write: ${action}`, async ({ page: a, context }) => {
    await context.route("**/api/collaboration/**", route => route.abort()); // B's durable save reaches A only at the checked write.
    const first = await open(a), b = await context.newPage(), second = await open(b);
    const words = () => first.evaluate(el => (el as TiptapEditorHTMLElement).editor!.getJSON());
    const stored = () => b.evaluate(() => localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!);
    const original = await words();
    await first.locator(":scope > p").filter({ hasText: "seed shelf" }).click();
    await a.keyboard.press("ControlOrMeta+k");
    await a.getByTestId("quick-improve").click();
    await expect(first).toHaveAttribute("data-session-state", "pending");
    const reload = action === "reject then reload" || action === "type then reload";
    if (action === "conflict" || reload) {
      await typeAtEnd(b, "Try the draft below", " B's new sentence.");
      await expect(second).toHaveAttribute("data-save-state", "saved");
    }
    const before = await stored();
    const key = await b.evaluate(() => new Promise<string>(held => {
      const key = `chiri:document:${localStorage.getItem("chiri:current-document")}`;
      void navigator.locks.request(key, () => new Promise<void>(release => {
        addEventListener("release-accept", () => release(), { once: true });
        held(key);
      }));
    }));
    await a.getByTestId("accept").click();
    await expect.poll(() => b.evaluate(async key => (await navigator.locks.query()).pending?.some(lock => lock.name === key), key)).toBe(true);
    await expect(first).toHaveAttribute("data-session-state", "pending");
    expect(await words()).toEqual(original);
    if (action === "conflict") await a.evaluate(key => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name) {
        const raw = get.call(this, name);
        return raw && name === key ? JSON.stringify({ ...JSON.parse(raw), sync: "unreadable" }) : raw;
      };
    }, key);
    if (action === "quota") await refuseSaves(a, true);
    if (action === "unavailable") await a.evaluate(() => { Storage.prototype.getItem = () => { throw new DOMException("Denied", "SecurityError"); }; });
    if (action === "refine") await a.getByTestId("refine").fill("Keep my instruction");
    if (action === "type" || action === "type then reload") await typeAtEnd(a, "Try the draft below", " Still writing.");
    if (action === "reject" || action === "reject then reload") await a.getByTestId("reject").click();
    if (reload) {
      const typed = action === "type then reload", { id, revision } = JSON.parse(before);
      a.once("dialog", dialog => dialog.accept());
      await a.reload(); // B still holds the lock. Only real manuscript edits belong in the exit checkpoint.
      const exits = await b.evaluate(key => Object.keys(localStorage).filter(k => k.startsWith(`${key}:exit:`)).map(k => JSON.parse(localStorage.getItem(k)!)), key);
      expect(exits).toHaveLength(typed ? 1 : 0);
      if (typed) expect(exits[0]).toMatchObject({ markdown: expect.stringContaining(" Still writing."), sync: expect.any(String) });
      expect(await stored()).toBe(before);
      await b.evaluate(() => dispatchEvent(new Event("release-accept"))); // Recovery folds under the lock, not around it.
      await expect(first).toHaveAttribute("data-save-state", "saved");
      await expect(first).toHaveAttribute("data-revision", String(typed ? revision + 1 : revision));
      const draft = await a.evaluate(id => sessionStorage.getItem(`chiri:pending:${id}`), id);
      if (typed) {
        await expect(first).toContainText(" Still writing.");
        await expect(first).toContainText(" B's new sentence.");
        expect(draft).toBeNull();
      } else {
        expect(await words()).toEqual(await second.evaluate(el => (el as TiptapEditorHTMLElement).editor!.getJSON()));
        expect(draft).toBeNull();
      }
      if (!typed) expect(await stored()).toBe(before);
      else expect(JSON.parse(await stored()).markdown).toContain(" Still writing.");
      return;
    }
    if (action === "documents slip") {
      await a.keyboard.press("ControlOrMeta+o");
      await expect(a.getByRole("combobox", { name: copy["documents.find"] })).toBeFocused();
    }
    await b.evaluate(() => dispatchEvent(new Event("release-accept")));
    if (action === "quota" || action === "unavailable" || action === "conflict") {
      await expect(first).toHaveAttribute("data-save-state", action === "conflict" ? "conflict" : "unavailable");
      await expect(a.getByRole("banner").getByRole("alert")).toHaveText(copy[action === "conflict" ? "save.conflictClean" : "save.unavailable"]);
      await expect(first).toHaveAttribute("data-session-state", "pending");
      await expect(a.getByTestId("accept")).toBeDisabled();
      expect(await words()).toEqual(original);
      await typeAtEnd(a, "Try the draft below", " Kept after refusal.");
      await expect(first).toContainText(" Kept after refusal.");
      if (action === "conflict") {
        await a.keyboard.press("ControlOrMeta+z");
        expect(await words()).toEqual(original);
        a.once("dialog", dialog => dialog.accept());
        await a.reload(); // An edit undone after a definite refusal isn't a draft either.
        await expect(first).toHaveAttribute("data-save-state", "saved");
        await expect(first).toContainText(" B's new sentence.");
      }
    } else {
      await expect(first).toHaveAttribute("data-save-state", "saved");
      await expect(first).toHaveAttribute("data-session-state", action === "reject" || action === "documents slip" ? "idle" : "pending");
      if (action === "refine") await expect(a.getByTestId("refine")).toHaveValue("Keep my instruction");
    }
    if (action === "type") {
      const { revision, markdown } = JSON.parse(before);
      expect(JSON.parse(await stored())).toMatchObject({ revision: revision + 1,
        markdown: (markdown as string).replace("whole paragraph.", "whole paragraph. Still writing.") });
    } else if (action === "documents slip") {
      await expect(a.getByRole("combobox", { name: copy["documents.find"] })).toBeFocused();
      await a.keyboard.insertText("search, not an edit");
      await expect(a.getByRole("combobox", { name: copy["documents.find"] })).toHaveValue("search, not an edit");
      expect(await words()).not.toEqual(original);
      expect(JSON.parse(await stored()).revision).toBe(JSON.parse(before).revision + 1);
    } else expect(await stored()).toBe(before);
  });
}

test("a refinement whose own save fails keeps the suggestion and its words, and hands focus to the reason", async ({ page }) => {
  const editor = await open(page), refine = page.getByTestId("refine");
  await editor.locator(":scope > p").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  // Hold the storage lock so the edit is still saving when Refine is sent; that save then meets a full store.
  await page.evaluate(() => {
    void navigator.locks.request(`chiri:document:${localStorage.getItem("chiri:current-document")}`, () => new Promise<void>(resolve => addEventListener("release-save", () => resolve(), { once: true })));
  });
  await typeAtEnd(page, "Try the draft below", " Kept.");
  const sent: string[] = [];
  page.on("request", req => { if (req.url().endsWith("/api/suggestions")) sent.push(req.url()); });
  await refine.fill("shorter");
  await refine.press("Enter");
  await refuseSaves(page, true);
  await page.evaluate(() => dispatchEvent(new Event("release-save")));
  await expect(editor).toHaveAttribute("data-save-state", "unavailable");
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await expect(refine).toBeDisabled();
  await expect(refine).toHaveValue("shorter");
  await expect(page.getByTestId("save-blocked")).toBeFocused();
  expect(sent).toEqual([]);
  await refuseSaves(page, false);
  await typeAtEnd(page, "Try the draft below", " Again.");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expect(refine).toBeEnabled();
  await expect(refine).toHaveValue("shorter");
});

for (const [name, reach, action] of [
  ["a failed request", async (page: Page) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("prompt").fill("fail:GeneratorUnavailable");
    await page.getByTestId("prompt").press("Enter");
  }, "retry"],
  ["an out-of-date suggestion", async (page: Page) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(page.getByTestId("editor")).toHaveAttribute("data-session-state", "pending");
    await typeAtEnd(page, "seed shelf", " Changed.");
  }, "regenerate"],
] as const) {
  test(`while storage refuses saves, ${name} keeps its bar and says why until saving works`, async ({ page }) => {
    const editor = await open(page), why = page.getByText(copy["save.blocked"], { exact: true });
    await editor.locator(":scope > p").filter({ hasText: "seed shelf" }).click();
    await reach(page);
    await expect(editor).toHaveAttribute("data-session-state", action === "retry" ? "failed" : "stale");
    await refuseSaves(page, true);
    await typeAtEnd(page, "Try the draft below", " Kept.");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    await expect(page.getByTestId(action)).toBeDisabled();
    await expect(why).toBeVisible();
    await expect(page.getByTestId("dismiss")).toBeEnabled();
    await refuseSaves(page, false);
    await typeAtEnd(page, "Try the draft below", " Again.");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(page.getByTestId(action)).toBeEnabled();
    await expect(why).toHaveCount(0);
  });
}

for (const mode of ["blocked storage", "plain HTTP"]) {
  test(`${mode} at launch keeps an editable, unsaved session with working suggestions`, async ({ page }) => {
    await page.addInitScript(mode => {
      if (mode === "blocked storage") Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
      else {
        Object.defineProperty(navigator, "locks", { value: undefined });
        Object.defineProperty(crypto, "randomUUID", { value: undefined });
      }
    }, mode);
    await page.goto("/");
    const editor = page.getByTestId("editor");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    const warning = page.getByRole("banner").getByText("Can't save in this browser. Copy your text before leaving.");
    await expect(warning).toBeVisible();
    await editor.fill("We utilize very clear words.");
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await page.getByTestId("accept").click();
    await expect(editor).toHaveText("We use clear words.");
    await expect(editor).toHaveAttribute("data-revision", "2");
    await expect(warning).toBeVisible();
    expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
    if (mode === "plain HTTP") expect(await page.evaluate(() => localStorage.length)).toBe(0);
  });
}

test("the failed request explains an overlong document even when the selected paragraph is short", async ({ page }) => {
  const editor = await open(page);
  await editor.evaluate(el => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!;
    tiptap.commands.setContent(`Small paragraph.\n\n${"a".repeat(100000)}`, { contentType: "markdown" });
    tiptap.commands.setTextSelection(3);
  });
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(page.getByTestId("failure-message")).toHaveText("This document is too long for suggestions. The limit is 100,000 characters.");
  await expect(page.getByTestId("retry")).toHaveCount(0);
});

test("routine saves stay quiet for a screen reader; a save that fails is announced, and so, once, is saving working again", async ({ page }) => {
  await open(page);
  const header = page.getByRole("banner"), state = header.locator("[data-save]"), heard = header.getByRole("status");
  const stored = () => page.evaluate(() => localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`) ?? "");
  await typeAtEnd(page, "Leave a few seeds", " One");
  await expect.poll(stored).toContain(" One");
  await expect(state).toHaveText(copy["save.saved"]);
  // The masthead's one polite region says nothing of routine saves.
  await expect(heard).toHaveCount(1);
  await expect(heard).toHaveText("");
  await expect(header.getByRole("alert")).toHaveCount(0);
  await refuseSaves(page, true);
  await typeAtEnd(page, "Leave a few seeds", " two");
  await expect(header.getByRole("alert")).toHaveText(copy["save.unavailable"]);
  await expect(state).toHaveAttribute("role", "alert");
  await expect(heard).toHaveText("");
  // Saving works again: the polite region says so once, and the routine saves after it change nothing there.
  await refuseSaves(page, false);
  await typeAtEnd(page, "Leave a few seeds", " three");
  await expect(page.getByTestId("editor")).toHaveAttribute("data-save-state", "saved");
  await expect(header.getByRole("alert")).toHaveCount(0);
  await expect(heard).toHaveText(copy["save.saved"]);
  await heard.evaluate(region => new MutationObserver(records => Object.assign(window, { heardChanges: records.length }))
    .observe(region, { childList: true, characterData: true, subtree: true }));
  await typeAtEnd(page, "Leave a few seeds", " four");
  await expect.poll(stored).toContain(" four");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => (window as unknown as { heardChanges?: number }).heardChanges ?? 0)).toBe(0);
  await expect(heard).toHaveText(copy["save.saved"]);
});
