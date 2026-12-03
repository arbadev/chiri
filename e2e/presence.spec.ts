import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";

// DSN-4: what a writer sees of another writer and of the connection, from two isolated browsers on one address.
const editor = (page: Page) => page.getByTestId("editor");
// The polite region that says who is here (outside the masthead, which keeps its one region for saving), and the masthead's line.
const presence = (page: Page) => page.getByTestId("presence");
const line = (page: Page) => page.getByRole("banner").locator("[data-connection]");
const joined = (name: string) => copy["collab.connected"].replace("{writers}", name);
const invite = (page: Page) => page.getByRole("button", { name: copy["collab.copyLink"], exact: true });
const left = (name: string) => `${name} left. ${copy["collab.connected.alone"]}`;
const slip = (page: Page) => page.getByRole("dialog", { name: copy["collab.writers"] });
const flag = (page: Page) => editor(page).locator(".writer-flag");
const attachment = (page: Page) => flag(page).evaluate(el => {
  const box = el.getBoundingClientRect(), pen = el.parentElement!.getBoundingClientRect();
  return { text: getComputedStyle(el, "::after").content, above: box.bottom - pen.top, attached: Math.min(Math.abs(box.left - pen.left), Math.abs(box.right - pen.right)), inside: box.left >= 0 && box.right <= innerWidth };
});
const markdown = "# Seed swap\n\nWe are able to make use of the shelf by the door.\n\nBring envelopes and a pencil.";

async function seed(context: BrowserContext, id: string, text = markdown) {
  await context.addInitScript(({ id, markdown }) => {
    const key = `chiri:document:${id}`;
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ id, markdown, revision: 0 }));
  }, { id, markdown: text });
}
// Each change of the connection status, as a screen reader's polite region would hear it.
async function listen(context: BrowserContext) {
  await context.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    let last = "";
    new MutationObserver(() => {
      const now = document.querySelector('[data-testid="presence"]')?.textContent ?? "";
      if (now !== last) heard.push(last = now);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}
// Chromium's offline mode fails every new request but leaves an open event stream alone. Drop the connection as a dead
// network does: offline, and the open stream ends with its error event, so the transport retries into the void.
async function trackStreams(context: BrowserContext) {
  await context.addInitScript(() => {
    const streams: EventSource[] = [];
    Object.assign(window, { streams });
    window.EventSource = class extends window.EventSource {
      constructor(...args: ConstructorParameters<typeof EventSource>) { super(...args); streams.push(this); }
    };
  });
}
async function drop(context: BrowserContext, page: Page) {
  await context.setOffline(true);
  await page.evaluate(() => { for (const stream of (window as unknown as { streams: EventSource[] }).streams) stream.dispatchEvent(new Event("error")); });
}
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: string[] }).heard.filter(Boolean));
const connected = (page: Page) => expect(editor(page)).toHaveAttribute("data-collab", "connected");
const name = (page: Page) => page.evaluate(() => localStorage.getItem("chiri:writer")!);
// Put the caret at the start of the first body paragraph with a click, then select a few characters with real keys.
async function selectWords(page: Page, count: number) {
  await editor(page).getByRole("paragraph").first().click({ position: { x: 2, y: 8 } });
  for (let i = 0; i < count; i++) await page.keyboard.press("Shift+ArrowRight");
}

test("the header names the other writer, their caret and name stay out of copy and assistive technology, and each change is heard once", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`;
  const first = await browser.newContext({ permissions: ["clipboard-read"] }), second = await browser.newContext();
  try {
    await seed(first, id, [markdown, ...Array(32).fill("An earlier entry.")].join("\n\n")); await listen(first);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    // Alone at the document's own address: the invitation shows, in the same line, after the status.
    await expect(line(a)).toHaveText(copy["collab.connected.alone"]);
    await expect(invite(a)).toHaveAccessibleDescription(copy["collab.connected.invite"]);
    await expect(presence(a)).toHaveText(copy["collab.connected.alone"]);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    const other = await name(b);
    expect([copy["collab.writer.blue"], copy["collab.writer.green"]]).toContain(other);
    await expect(presence(a)).toHaveText(joined(other));
    // With another writer here the invitation steps aside: two writers is what co-editing promises.
    await expect(line(a)).toHaveText(joined(other));
    await expect(presence(b)).toHaveText(joined(await name(a)));
    // The name is printed, not only coloured.
    await expect(line(a).locator(".writer-name")).toHaveText(other);

    await selectWords(b, 6);
    const caret = editor(a).locator(".writer-caret");
    await expect(caret).toHaveCount(1);
    await expect(caret).toHaveAttribute("data-writer", other);
    await expect(caret).toHaveAttribute("aria-hidden", "true");
    // An element of its own, never merged onto another decoration's.
    await expect(editor(a).locator("span.writer-selection")).toHaveText("We are");
    await expect(caret).toHaveCSS("display", "inline");
    await expect(flag(a)).toBeVisible();
    expect(await attachment(a)).toEqual({ text: `"${other}"`, above: 0, attached: 0, inside: true });
    await expect(flag(a)).toBeHidden();
    await expect(caret).toBeVisible();
    const pen = (await caret.boundingBox())!;
    await a.mouse.move(pen.x + pen.width / 2, pen.y + pen.height / 2);
    await expect(flag(a)).toBeVisible();
    await b.keyboard.press("Shift+ArrowRight"); await b.keyboard.press("Shift+ArrowRight");
    await expect(editor(a).locator("span.writer-selection")).toHaveText("We are a");
    await expect(caret).not.toHaveAttribute("data-pointed", "");
    await b.keyboard.press("Shift+ArrowLeft"); await b.keyboard.press("Shift+ArrowLeft");
    await expect(editor(a).locator("span.writer-selection")).toHaveText("We are");
    await expect(caret).not.toHaveAttribute("data-active", "");
    await expect(flag(a)).toBeVisible(); // The peer returned to the parked pointer; the 1.6s activity window is over.
    await a.mouse.wheel(0, 160); await expect.poll(() => a.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect(flag(a)).toBeHidden();
    await a.mouse.move(8, 8);
    await expect(flag(a)).toBeHidden();

    // Selecting everything and copying carries the words only, as plain text, as HTML and as the browser's own selection.
    await editor(a).getByRole("heading").click();
    await a.keyboard.press("ControlOrMeta+a");
    await a.keyboard.press("ControlOrMeta+c");
    const copied = await editor(a).evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      return [...await Promise.all(["text/plain", "text/html"].map(async type => (await item!.getType(type)).text())), getSelection()!.toString()];
    });
    for (const text of copied) {
      expect(text).toContain("We are able to make use of the shelf by the door.");
      expect(text).not.toContain(other);
    }
    // Assistive technology meets the writing and its words, not the other writer's caret or name.
    expect(await editor(a).ariaSnapshot()).not.toContain(other);

    await second.close();
    await expect(presence(a)).toHaveText(left(other));
    await expect(caret).toHaveCount(0);
    expect(await heard(a)).toEqual([copy["collab.connected.alone"], joined(other), left(other)]);
  } finally { await first.close(); await second.close().catch(() => {}); }
});

for (const prefix of ["# ", ""]) {
  test(`replacing a ${prefix ? "heading" : "paragraph"} beside a peer's end caret stores no untyped break`, async ({ browser, baseURL }) => {
    const id = randomUUID(), first = await browser.newContext(), second = await browser.newContext();
    try {
      await seed(first, id, `${prefix}Original words`);
      const a = await first.newPage(), b = await second.newPage();
      for (const page of [a, b]) { await page.goto(`${baseURL}/d/${id}`); await connected(page); }
      const block = (page: Page) => editor(page).getByRole(prefix ? "heading" : "paragraph");
      const end = async (page: Page) => {
        const point = await block(page).evaluate(el => {
          const { view } = (el.closest(".ProseMirror") as TiptapEditorHTMLElement).editor!;
          const box = view.coordsAtPos(view.posAtDOM(el, el.childNodes.length));
          return { x: box.left, y: (box.top + box.bottom) / 2 };
        });
        await page.mouse.click(point.x, point.y); await page.keyboard.press("End");
        await expect.poll(() => editor(page).evaluate(el => { const { $head } = (el as TiptapEditorHTMLElement).editor!.state.selection; return $head.parentOffset === $head.parent.content.size; })).toBe(true);
      };
      await end(b);
      await expect(block(a).locator(".writer-caret")).toHaveCount(1);
      await end(a); await a.keyboard.type(" here");
      const exact = async (words: string) => {
        for (const page of [a, b]) await expect.poll(() => editor(page).evaluate((el, id) => [
          (el as TiptapEditorHTMLElement).editor!.getMarkdown(), JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).markdown,
        ], id)).toEqual([prefix + words, prefix + words]);
      };
      await exact("Original words here");
      await end(b);
      await expect.poll(() => block(a).locator(".writer-caret").evaluate(el => el.previousSibling?.textContent)).toBe("Original words here");
      await end(a);
      await a.keyboard.press("Shift+Home");
      await expect.poll(() => a.evaluate(() => getSelection()?.toString())).toBe("Original words here");
      // One native text commit, as from an input method, rather than a stream of single ASCII key events.
      await a.keyboard.insertText("The new line"); await a.keyboard.press("!");
      await exact("The new line!");
    } finally { await first.close(); await second.close(); }
  });
}

test("a dropped connection says reconnecting, then offline, apart from the save state, hides the stale caret and lets the writer keep writing", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first); await trackStreams(first);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    const other = await name(b);
    await selectWords(b, 2);
    const caret = editor(a).locator(".writer-caret"), tint = editor(a).locator(".writer-selection");
    await expect(caret).toBeVisible();
    await expect(tint).toHaveText("We");
    const selectAllAtFullContrast = async () => {
      await a.keyboard.press("ControlOrMeta+a");
      expect(await a.evaluate(() => getSelection()?.toString())).toContain("We are able to make use of the shelf");
      const [overlap, nearby] = await tint.evaluate(mark => [mark, mark.parentElement!]
        .map(el => getComputedStyle(el, "::selection").backgroundColor));
      expect(overlap).toBe(nearby);
    };

    await editor(a).getByRole("paragraph").first().click();
    await drop(first, a);
    await expect(editor(a)).toHaveAttribute("data-collab", "reconnecting");
    await selectAllAtFullContrast();
    await expect(line(a)).toHaveText(copy["collab.reconnecting"]);
    await expect(line(a)).toHaveAttribute("data-connection", "reconnecting");
    await expect(caret).toHaveCount(1);
    await expect(caret).toBeHidden();
    // Writing goes on, and the save state speaks for itself, in its own element.
    await editor(a).getByRole("paragraph").last().click();
    await a.keyboard.press("ArrowDown");
    await a.keyboard.type(" Kept offline.");
    await expect(editor(a).getByRole("paragraph").last()).toHaveText("Bring envelopes and a pencil. Kept offline.");
    const save = a.getByRole("banner").locator("[data-save]");
    await expect(save).toHaveText(copy["save.saved"]);
    await expect(line(a)).not.toContainText(copy["save.saved"]);
    await expect(editor(a)).toHaveAttribute("data-collab", "offline", { timeout: 10_000 });
    await selectAllAtFullContrast();
    await expect(line(a)).toHaveText(copy["collab.offline"]);
    await expect(line(a)).toHaveAttribute("data-connection", "offline");

    await first.setOffline(false);
    await expect(editor(a)).toHaveAttribute("data-collab", "connected", { timeout: 20_000 });
    await expect(presence(a)).toHaveText(joined(other));
    await expect(editor(b).getByRole("paragraph").last()).toHaveText("Bring envelopes and a pencil. Kept offline.");
    expect(await heard(a)).toEqual([copy["collab.connected.alone"], joined(other), copy["collab.reconnecting"], copy["collab.offline"], joined(other)]);
  } finally { await first.close(); await second.close(); }
});

test("a guest waiting for the document is never told to keep writing, even when the connection drops", async ({ browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    await trackStreams(guest);
    const page = await guest.newPage(), id = randomUUID();
    await page.goto(`${baseURL}/d/${id}`);
    await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
    await expect(page.locator("[data-collab]")).toHaveAttribute("data-collab", "waiting");
    await expect(line(page)).toHaveCount(0);
    await expect(presence(page)).toHaveCount(0);
    // The transport has taken the drop once it tries the stream again, and fails.
    const dropped = page.waitForEvent("requestfailed", request => request.url().includes(`/api/collaboration/${id}`));
    await drop(guest, page);
    await dropped;
    await expect(page.locator("[data-collab]")).toHaveAttribute("data-collab", "waiting");
    await expect(page.getByRole("main").getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
    await expect(line(page)).toHaveCount(0);
    await expect(page.getByText(/Keep writing/)).toHaveCount(0);
  } finally { await guest.close(); }
});

test("a refused sheet with the writer's words to copy is never told to keep writing, while the room reports the drop", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, holder = await browser.newContext(), apart = await browser.newContext();
  try {
    await seed(holder, id);
    const a = await holder.newPage(); await a.goto(url); await connected(a);
    // This browser started the same address on its own, and cannot keep a backup of it: it may not switch to the shared copy.
    await apart.addInitScript(({ id }) => {
      localStorage.setItem(`chiri:document:${id}`, JSON.stringify({ id, markdown: "Private words.", revision: 0 }));
      const put = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) { if (key.includes(":backup:")) throw new DOMException("Full", "QuotaExceededError"); put.call(this, key, value); };
    }, { id });
    const page = await apart.newPage(); await page.goto(url);
    await expect(page.getByRole("heading", { name: copy["save.unavailable"] })).toBeVisible();
    // The room has taken the refusal as a lost connection, the state that would otherwise say "Keep writing".
    await expect(page.locator("[data-collab]")).toHaveAttribute("data-collab", /reconnecting|offline/);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("textbox")).toHaveValue("Private words.");
    await expect(line(page)).toHaveCount(0);
    await expect(presence(page)).toHaveText("");
    await expect(page.getByText(/Keep writing/)).toHaveCount(0);
  } finally { await holder.close(); await apart.close(); }
});

test("at the app's root address, where no link finds the document, there is no invitation", async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // With storage refused the document lives in this page only, at the root.
    await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } }));
    await page.goto(`${baseURL}/`);
    await connected(page);
    await expect(line(page)).toHaveText(copy["collab.connected.alone"]);
    expect(new URL(page.url()).pathname).toBe("/");
  } finally { await context.close(); }
});

test("Forward does not invite sharing the next document's address while this one is still on screen", async ({ context, page }) => {
  const b = randomUUID(), c = randomUUID(), alone = copy["collab.connected.alone"];
  await seed(context, b); await seed(context, c, "# Third");
  await page.goto(`/d/${b}`);
  await connected(page);
  await page.keyboard.press("ControlOrMeta+o");
  await page.getByRole("option", { name: /^Third/ }).click();
  await expect(page).toHaveURL(`/d/${c}`);
  await expect(editor(page).getByRole("heading")).toHaveText("Third");
  await page.goBack();
  await expect(page).toHaveURL(`/d/${b}`);
  await expect(line(page)).toHaveText(alone);
  await expect(invite(page)).toHaveAccessibleDescription(copy["collab.connected.invite"]);

  // Keep B's save in flight until asked to finish; the store then refuses it.
  const key = `chiri:document:${b}`;
  await page.evaluate(key => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, value) {
      if (k === key) throw new DOMException("Full", "QuotaExceededError");
      put.call(this, k, value);
    };
    void navigator.locks.request(key, () => new Promise<void>(resolve =>
      addEventListener("release-save", () => resolve(), { once: true })));
  }, key);
  await expect.poll(() => page.evaluate(async key => (await navigator.locks.query()).held!.some(lock => lock.name === key), key)).toBe(true);
  await editor(page).getByRole("paragraph").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Mine.");
  await page.goForward();
  await expect(page).toHaveURL(`/d/${c}`);
  await expect(editor(page).getByRole("heading")).toHaveText("Seed swap");
  await expect(editor(page)).toContainText("Mine.");
  await expect(line(page)).toHaveText(alone);
  await expect(invite(page)).toHaveCount(0);
  await page.evaluate(() => dispatchEvent(new Event("release-save")));
  const guard = page.getByRole("group", { name: copy["leave.unsaved"] });
  await expect(guard).toBeVisible();
  await expect(line(page)).toHaveText(alone);
  await expect(invite(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/d/${b}`);
  await expect(guard).toHaveCount(0);
  await page.keyboard.type(" Kept.");
  await expect(editor(page)).toContainText("Mine. Kept.");
  await expect(line(page)).toHaveText(alone);
  await expect(invite(page)).toHaveAccessibleDescription(copy["collab.connected.invite"]);
});

test("on a phone the full name meets the top of the other writer's caret without leaving the viewport", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, phone = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
  const first = await browser.newContext(phone), second = await browser.newContext(phone);
  try {
    await seed(first, id);
    const a = await first.newPage();
    await a.route("**/api/models", route => route.fulfill({ json: { provider: "Demo mode", default: "demo/first", models: [{ id: "demo/first", name: "First model" }, { id: "demo/second", name: "Second model" }] } }));
    await a.goto(url); await connected(a);
    await expect(a.getByRole("button", { name: "First model", exact: true })).toBeVisible();
    const masthead = () => a.getByRole("banner").evaluate(el => [el.clientHeight, document.documentElement.scrollWidth]);
    const solo = await masthead();
    const b = await second.newPage(); await b.goto(url); await connected(b);
    const other = await name(b);
    await expect(line(a)).toHaveText(joined(other));
    expect(await masthead()).toEqual(solo); expect(solo[1]).toBe(360);
    await editor(b).getByRole("paragraph").first().tap({ position: { x: 2, y: 8 } });
    await b.keyboard.press("Shift+ArrowRight");
    // The caret is rebuilt at each of their moves: once their selection has arrived, read the one in the page in one go.
    await expect(editor(a).locator("span.writer-selection")).toHaveText(markdown.split("\n\n")[1]!.slice(0, 1));
    await expect(flag(a)).toBeVisible();
    expect(await attachment(a)).toEqual({ text: `"${other}"`, above: 0, attached: 0, inside: true });
    await expect(flag(a)).toBeHidden();
    await expect(editor(a).locator(".writer-caret")).toBeVisible();
    const trigger = line(b).getByRole("button"), hit = (await trigger.boundingBox())!;
    // The final pixel of the full coarse target opens the field, not the title or the page underneath.
    await b.touchscreen.tap(hit.x + 5, hit.y + 43); await b.keyboard.type("W".repeat(16)); await b.keyboard.press("Enter");
    await editor(b).getByRole("paragraph").first().tap({ position: { x: 152, y: 8 } }); await b.keyboard.press("ArrowRight");
    await expect(flag(a)).toHaveAttribute("data-writer", "W".repeat(16));
    await expect(flag(a)).toBeVisible();
    expect(await flag(a).evaluate(el => {
      const box = el.getBoundingClientRect(), pen = el.parentElement!.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.bottom === pen.top && box.left <= pen.left && box.right >= pen.right && el.scrollWidth <= el.clientWidth;
    })).toBe(true);
  } finally { await first.close(); await second.close(); }
});

for (const width of [1280, 360]) {
  test(`Ask AI stays uncovered and in place beside another writer at ${width}px`, async ({ browser, baseURL }) => {
    const id = randomUUID(), url = `${baseURL}/d/${id}`, phone = width === 360;
    const options = { viewport: { width, height: 740 }, isMobile: phone, hasTouch: phone };
    const first = await browser.newContext(options), second = await browser.newContext(options);
    try {
      await seed(first, id);
      const a = await first.newPage(); await a.goto(url); await connected(a);
      const ask = a.getByTestId("ask");
      await selectWords(a, 5);
      await expect(ask).toBeVisible();
      const before = phone ? null : await ask.screenshot(), box = await ask.boundingBox();
      const b = await second.newPage(); await b.goto(url); await connected(b);
      await selectWords(b, 10);
      await expect(editor(a).locator("span.writer-selection")).toHaveText("We are abl");
      await selectWords(a, 5);
      await expect(ask).toBeVisible();
      await expect(line(a)).toHaveText(joined(await name(b)));
      await b.keyboard.press("Shift+ArrowRight"); await b.keyboard.press("Shift+ArrowLeft");
      await expect(editor(a).locator("span.writer-selection")).toHaveText("We are abl");
      await expect(flag(a)).toBeVisible();
      const sameLine = await editor(a).evaluate(root => {
        const caret = root.querySelector("p .writer-caret")!, label = caret.firstElementChild!.getBoundingClientRect();
        const ask = document.querySelector('[data-testid="ask"]')!, button = ask.getBoundingClientRect();
        return { attached: label.bottom === caret.getBoundingClientRect().top,
          overlaps: label.left < button.right && label.right > button.left && label.top < button.bottom && label.bottom > button.top,
          reachable: ask.contains(document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2)) };
      });
      expect(sameLine.attached && sameLine.reachable).toBe(true);
      expect(await ask.boundingBox()).toEqual(box);
      if (before) expect((await ask.screenshot()).equals(before)).toBe(true);
      else expect(sameLine.overlaps).toBe(false); // The entire active flag is outside the phone button, not merely pointer-transparent.
      await expect(flag(a)).toBeVisible();
      await ask.click();
      await expect(editor(a)).toHaveAttribute("data-session-state", "prompting");
      await a.keyboard.press("Escape");
      await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
    } finally { await first.close(); await second.close(); }
  });
}

test("a remote caret at either end of a passage leaves the pending proof and its reveal where they were", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, viewport = { width: 1280, height: 800 };
  const first = await browser.newContext({ viewport, reducedMotion: "reduce" }), second = await browser.newContext({ viewport });
  const passage = "We utilize very clear words.";
  try {
    await seed(first, id, ["# Field report", ...Array(28).fill("An unchanged entry from the day before."), passage].join("\n\n"));
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const target = (page: Page) => editor(page).getByText(passage, { exact: true });
    await expect(editor(a).locator(".writer-caret")).toHaveCount(0);
    const pending = async () => {
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      await a.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
      try {
        await target(a).click();
        await a.keyboard.press("ControlOrMeta+k");
        await a.getByTestId("quick-improve").click();
        await expect(editor(a)).toHaveAttribute("data-session-state", "generating");
        await a.mouse.move(32, 200);
        await a.mouse.wheel(0, -4000);
        await a.waitForFunction(() => scrollY === 0);
      } finally { release(); }
      await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
      await expect.poll(() => a.evaluate(() => scrollY)).toBeGreaterThan(0);
      return editor(a).evaluate(root => {
        const rects = (el: Element) => Array.from(el.getClientRects(), r => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
        return { y: scrollY, marks: Array.from(root.querySelectorAll("del, ins, mark"), el => el.textContent),
          boxes: [root.querySelector(".action-bar")!, ...root.querySelectorAll("del, ins, mark")].map(rects) };
      });
    };
    const baseline = await pending();
    expect(baseline.marks).toEqual(["utilize very", "use"]);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    await expect(line(a)).toHaveText(joined(await name(b)));
    const localHead = () => editor(b).evaluate(root => (root as TiptapEditorHTMLElement).editor!.state.selection.head);
    const remoteHead = () => editor(a).evaluate(root => {
      const mark = root.querySelector(".writer-caret");
      return mark && (root as TiptapEditorHTMLElement).editor!.view.posAtDOM(mark, 0);
    });
    for (const end of [true, false]) {
      await a.getByTestId("reject").click();
      await expect(editor(a)).toHaveAttribute("data-session-state", "idle");
      await target(b).click();
      const position = await target(b).evaluate((block, end) => {
        const { view } = (block.closest(".ProseMirror") as TiptapEditorHTMLElement).editor!;
        return view.posAtDOM(block, end ? block.childNodes.length : 0);
      }, end);
      if (end) await b.keyboard.press("End");
      else {
        // Home can scroll on a Mac. Wait for the editor to receive each native move before the next key.
        await expect.poll(localHead).toBeGreaterThan(position);
        for (let next = await localHead() - 1; next >= position; next--) {
          await b.keyboard.press("ArrowLeft");
          await expect.poll(localHead).toBe(next);
        }
      }
      await expect.poll(localHead).toBe(position);
      await expect.poll(remoteHead).toBe(position);
      const withCaret = await pending();
      await expect.poll(remoteHead).toBe(position);
      expect(withCaret.y).toBe(baseline.y);
      expect(withCaret.marks).toEqual(baseline.marks);
      expect(withCaret.boxes.map(box => box.length)).toEqual(baseline.boxes.map(box => box.length));
      for (const [i, box] of withCaret.boxes.entries()) for (const [j, rect] of box.entries()) {
        const before = baseline.boxes[i]![j]!;
        expect([rect.y, rect.height]).toEqual([before.y, before.height]);
        expect(Math.abs(rect.x - before.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.width - before.width)).toBeLessThanOrEqual(1);
      }
    }
  } finally { await first.close(); await second.close(); }
});

test("a writer sets a browser-only name, hears each rename once and clears it back to the automatic name", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    const original = await name(b), old = joined(original);
    await expect(presence(a)).toHaveText(old);
    // Naming myself after the other writer renumbers their label; report the new roster, not a fictitious rename.
    await b.getByRole("button", { name: "Theme" }).click(); await b.keyboard.press("Escape");
    await expect(editor(a).locator(".writer-caret")).toHaveCount(0);
    for (const value of [original, ""]) {
      await line(a).getByRole("button").click(); await expect(slip(a).getByLabel(copy["collab.name"])).toBeFocused();
      await a.keyboard.press("ControlOrMeta+a"); await a.keyboard.press("Backspace");
      if (value) await a.keyboard.type(value);
      await a.keyboard.press("Enter");
      await expect(line(a).locator(".writer-name")).toHaveText(value ? new RegExp(`^${original} \\([12]\\)$`) : original);
      await expect(presence(a)).toHaveText(await line(a).textContent() ?? "");
    }
    const labels = await heard(a);
    expect(labels).toHaveLength(4); expect(labels[0]).toBe(copy["collab.connected.alone"]); expect(labels[1]).toBe(old); expect(labels[3]).toBe(old);
    await a.getByRole("button", { name: "Theme" }).click(); await a.keyboard.press("Escape");
    await expect(editor(b).locator(".writer-caret")).toHaveCount(0);
    await editor(b).getByRole("paragraph").first().click(); await b.keyboard.press("End");
    const setName = async (value: string) => {
      await line(b).getByRole("button").click();
      const field = slip(b).getByLabel(copy["collab.name"]);
      await expect(field).toBeFocused();
      await b.keyboard.press("ControlOrMeta+a"); await b.keyboard.press("Backspace");
      if (value) await b.keyboard.type(value);
      await b.keyboard.press("Enter");
      await b.keyboard.press("ArrowLeft");
      await expect(editor(b)).toBeFocused();
    };
    const typed = "<b>Moss</b> very long name", kept = typed.slice(0, 16);
    await setName(typed);
    await expect(line(a).locator(".writer-name")).toHaveText(kept);
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", kept);
    await expect(line(a).locator("b")).toHaveCount(0);
    const renamed = `${original} is now ${kept}. ${joined(kept)}`;
    await expect(presence(a)).toHaveText(renamed);
    expect(await heard(a)).toEqual([...labels, renamed]);
    expect(await a.evaluate(() => localStorage.getItem("chiri:writer-name"))).toBeNull();
    await b.reload(); await connected(b);
    await editor(b).getByRole("paragraph").last().click(); await b.keyboard.press("End");
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", kept);
    await setName("  ");
    await expect(line(a)).toHaveText(joined(await name(b)));
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", await name(b));
    expect(await b.evaluate(() => localStorage.getItem("chiri:writer-name"))).toBeNull();
    const folio = line(b).getByRole("button"), hit = (await folio.boundingBox())!;
    await b.mouse.click(hit.x + 5, hit.y + 33); await b.keyboard.press("Tab");
    await expect(slip(b).getByRole("button", { name: copy["collab.keepName"] })).toBeFocused();
    await b.keyboard.press("Tab"); await expect(slip(b)).toBeHidden();
    expect(await b.evaluate(() => document.hasFocus())).toBe(false);
    await b.keyboard.press("Shift+Tab"); await expect(folio).toBeFocused();
  } finally { await first.close(); await second.close(); }
});

test("go to a writer by pointer and keyboard without moving the local insertion point; no caret means no jump", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, aContext = await browser.newContext(), bContext = await browser.newContext();
  try {
    await seed(aContext, id, ["# Seed swap", "My place.", ...Array(32).fill("An earlier entry."), "The other end."].join("\n\n"));
    const a = await aContext.newPage(); await a.goto(url); await connected(a);
    const b = await bContext.newPage(); await b.goto(url); await connected(b);
    const other = await name(b), trigger = line(a).getByRole("button"), mine = editor(a).getByRole("paragraph").first();
    await editor(b).getByRole("paragraph").last().click(); await b.keyboard.press("End");
    await mine.click(); await a.keyboard.press("End");
    const local = () => editor(a).evaluate(el => { const { anchor, head } = (el as TiptapEditorHTMLElement).editor!.state.selection; return [anchor, head]; });
    for (const by of ["pointer", "keyboard"]) {
      const position = await local();
      await expect(flag(a)).not.toBeInViewport();
      if (by === "pointer") await trigger.click();
      else {
        for (let i = 0; i < 10 && !(await trigger.evaluate(el => el === document.activeElement)); i++) await a.keyboard.press("Tab");
        await expect(trigger).toBeFocused(); await a.keyboard.press("Enter");
      }
      const go = slip(a).getByRole("button", { name: `Go to ${other}` });
      await expect(go).toBeFocused();
      if (by === "pointer") await go.click(); else await a.keyboard.press("Enter");
      await expect(flag(a)).toBeInViewport(); await expect(flag(a)).toBeVisible();
      expect(await local()).toEqual(position); await expect(editor(a)).toBeFocused();
      await a.keyboard.type("!"); // No click or focus call: the next key still goes to my original passage.
      await expect(mine).toHaveText(by === "pointer" ? "My place.!" : "My place.!!");
    }
    await a.keyboard.press("ControlOrMeta+k"); await a.keyboard.type("My question");
    const instruction = a.getByTestId("prompt");
    await expect(instruction).toHaveValue("My question");
    for (let i = 0; i < 16 && !(await trigger.evaluate(el => el === document.activeElement)); i++) await a.keyboard.press("Tab");
    await expect(trigger).toBeFocused(); await a.keyboard.press("Enter");
    await expect(slip(a).getByRole("button", { name: `Go to ${other}` })).toBeFocused(); await a.keyboard.press("Enter");
    await a.keyboard.type("?"); await expect(instruction).toHaveValue("My question?");
    await expect(mine).toHaveText("My place.!!"); await a.keyboard.press("Escape");
    const theme = a.getByRole("button", { name: "Theme" });
    await theme.click(); await a.keyboard.press("Escape"); await expect(theme).toBeFocused();
    await trigger.click(); await a.keyboard.press("Enter"); await a.keyboard.type("!");
    await expect(mine).toHaveText("My place.!!!");
    await a.keyboard.press("ControlOrMeta+k"); await a.keyboard.type("Keep this"); await expect(instruction).toHaveValue("Keep this");
    await a.keyboard.press("Tab"); await mine.click({ position: { x: 2, y: 8 } }); await a.keyboard.press("Home");
    const insertion = await local(); expect(insertion[0]).toBe(insertion[1]);
    await theme.click(); await expect(a.getByRole("radio", { checked: true })).toBeFocused();
    await a.keyboard.press("Tab"); await expect(trigger).toBeFocused(); await a.keyboard.press("Enter");
    await expect(slip(a).getByRole("button", { name: `Go to ${other}` })).toBeFocused(); await a.keyboard.press("Enter");
    expect(await local()).toEqual(insertion); await a.keyboard.type("+"); await expect(mine).toHaveText("+My place.!!!"); await expect(instruction).toHaveValue("Keep this");
    await a.keyboard.press("Escape");
    await b.getByRole("button", { name: "Theme" }).click(); await b.keyboard.press("Escape");
    await expect(editor(a).locator(".writer-caret")).toHaveCount(0);
    await trigger.click();
    const absent = slip(a).getByRole("button", { name: `${other} — no caret in the text` });
    await expect(absent).toBeDisabled(); await absent.hover();
    await expect(absent).toHaveCSS("cursor", "not-allowed"); await expect(absent).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const pos = await local(), y = await a.evaluate(() => scrollY), box = (await absent.boundingBox())!;
    await a.mouse.click(box.x + 10, box.y + box.height / 2); await a.keyboard.press("Escape");
    expect(await local()).toEqual(pos); expect(await a.evaluate(() => scrollY)).toBe(y);
  } finally { await aContext.close(); await bContext.close(); }
});

test("three browsers keep two identical names distinct and clean text advertised by a different client", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ viewport: { width: 360, height: 740 } })));
  try {
    const [one, two, three] = contexts as [BrowserContext, BrowserContext, BrowserContext];
    await seed(one, id);
    for (const ctx of [two, three]) await ctx.addInitScript(() => localStorage.setItem("chiri:writer-name", "Robin"));
    const [a, b, c] = await Promise.all([one.newPage(), two.newPage(), three.newPage()]);
    for (const p of [a, b, c]) { await p.goto(url); await connected(p); }
    for (const p of [a, b, c]) { await editor(p).getByRole("paragraph").nth(p === c ? 1 : 0).click(); await p.keyboard.press("End"); }
    const names = line(a).locator(".writer-name");
    await expect(names).toHaveText(["Robin (1)", "Robin (2)"]);
    await expect.poll(() => editor(a).locator(".writer-caret").evaluateAll(m => m.map(el => el.getAttribute("data-writer")).sort())).toEqual(["Robin (1)", "Robin (2)"]);
    const colors = await Promise.all([a, b, c].map(name));
    expect(new Set(colors).size).toBe(3);
    for (const page of [a, b, c]) await expect(line(page).locator(".writer-name")).toHaveCount(2);
    const height = await line(a).evaluate(el => el.closest("header")!.clientHeight);
    // A foreign client need not use our form: exercise the receiving boundary and a stationary keyed widget.
    const advertise = (value: string | number) => editor(c).evaluate((el, name) => {
      const extension = (el as TiptapEditorHTMLElement).editor!.extensionManager.extensions.find(e => e.name === "collaborationCaret")!;
      const awareness = extension.options.provider.awareness;
      awareness.setLocalStateField("user", { ...awareness.getLocalState().user, name });
    }, value);
    await advertise(" \u202e<b>Fern</b>\u0001abcdefghijklmnop ");
    const safe = "<b>Fern</b>abcde";
    await expect(names.filter({ hasText: safe })).toHaveText(safe);
    await expect(editor(a).locator(".writer-caret").last()).toHaveAttribute("data-writer", safe);
    await expect(line(a).locator("b")).toHaveCount(0);
    expect(await line(a).evaluate(el => el.closest("header")!.clientHeight)).toBe(height);
    await advertise(" \u0002 "); await expect(names.filter({ hasText: colors[2]! })).toHaveText(colors[2]!);
    await expect(editor(a).locator(".writer-caret").last()).toHaveAttribute("data-writer", colors[2]!);
    // This client still advertises a position, but the extension cannot paint an ill-typed user.
    await advertise(42); await expect(editor(a).locator(".writer-caret")).toHaveCount(1);
    await line(a).getByRole("button").click();
    await expect(slip(a).getByRole("button", { name: `${colors[2]} — no caret in the text` })).toBeDisabled();
    await a.keyboard.press("Escape");
  } finally { await Promise.all(contexts.map(ctx => ctx.close())); }
});

test("nothing of the other writer blinks or slides while they type", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, first = await browser.newContext({ reducedMotion: "no-preference" }), second = await browser.newContext();
  try {
    await seed(first, id);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    await editor(b).getByRole("paragraph").last().click();
    await b.keyboard.press("ArrowDown");
    const caret = editor(a).locator(".writer-caret");
    // The caret is rebuilt at each remote key and can be missing for a moment between the edit and the other writer's
    // new position: read the one in the page, in one synchronous evaluation, once there is one.
    const read = () => editor(a).evaluate(root => {
      const mark = root.querySelector(".writer-caret");
      if (!mark) return null;
      return {
        animated: document.getAnimations().filter(animation => {
          const target = (animation.effect as KeyframeEffect).target;
          return target?.matches(".writer-caret, .writer-selection") || target === document.querySelector("header [data-connection]");
        }).length,
        label: (() => { const flag = mark.firstElementChild!.getBoundingClientRect(), pen = mark.getBoundingClientRect(); return [flag.bottom - pen.top, Math.min(Math.abs(flag.left - pen.left), Math.abs(flag.right - pen.right))]; })(),
        moving: [getComputedStyle(mark).transitionDuration, getComputedStyle(mark.firstElementChild!).transitionDuration, getComputedStyle(mark.firstElementChild!).animationName],
      };
    });
    const sample = async () => {
      let now: Awaited<ReturnType<typeof read>> = null;
      await expect.poll(async () => (now = await read()) !== null).toBe(true);
      return now!;
    };
    await expect(caret).toHaveCount(1);
    const before = await sample();
    let typed = "";
    for (const key of " and string") {
      await b.keyboard.type(key);
      typed += key;
      await expect(editor(a).getByRole("paragraph").last()).toHaveText(`Bring envelopes and a pencil.${typed}`);
      const now = await sample();
      expect(now.animated).toBe(0);
      expect(now.moving).toEqual(["0s", "0s", "none"]);
      // The name follows the caret's very next position; it never lags or slides after a key.
      expect(now.label).toEqual(before.label);
    }
  } finally { await first.close(); await second.close(); }
});
