import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { themeKey, themes } from "../src/design/themes";
import { ask, heard, label, line, listen, mine, more, named, pens, presence, roster, sentence } from "./collaboration-helpers";

// DSN-4, DSN-5, DSN-8: what a writer sees of the other writers and of the connection, from isolated browsers on one address.
const editor = (page: Page) => page.getByTestId("editor");
const joined = (name: string) => copy["collab.connected"].replace("{writers}", name);
const arrived = (name: string, ...others: string[]) => `${copy["collab.joined"].replace("{writer}", name)} ${joined([name, ...others].join(" and "))}`;
const invite = (page: Page) => page.getByRole("button", { name: copy["collab.copyLink"], exact: true });
const left = (name: string) => `${copy["collab.left"].replace("{writer}", name)} ${copy["collab.connected.alone"]}`;
// The slip under this writer's own entry (their name) and the one under "+N" (everyone, with Go to).
const slip = (page: Page) => page.getByRole("dialog", { name: copy["collab.name"] });
const everyone = (page: Page) => page.getByRole("dialog", { name: copy["collab.writers"] });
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
const connected = (page: Page) => expect(editor(page)).toHaveAttribute("data-collab", "connected");
const name = (page: Page) => page.evaluate(() => localStorage.getItem("chiri:writer")!);
// Put the caret at the start of the first body paragraph with a click, then select a few characters with real keys.
async function selectWords(page: Page, count: number) {
  await editor(page).getByRole("paragraph").first().click({ position: { x: 2, y: 8 } });
  for (let i = 0; i < count; i++) await page.keyboard.press("Shift+ArrowRight");
}

test("each other writer is in the header with nothing opened; their caret and name stay out of copy and assistive technology, and each change is heard once", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = copy["collab.guest"];
  const first = await browser.newContext({ permissions: ["clipboard-read"] }), second = await browser.newContext();
  try {
    await seed(first, id, [markdown, ...Array(32).fill("An earlier entry.")].join("\n\n")); await listen(first); await named("Ana")(first);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    // Alone at the document's own address: this writer's entry says so, and the invitation shows in the same line.
    await expect(mine(a)).toHaveText("You as Ana");
    await expect(sentence(a)).toHaveText(copy["collab.connected.alone"]);
    await expect(invite(a)).toHaveAccessibleDescription(copy["collab.connected.invite"]);
    await expect(presence(a)).toHaveText(copy["collab.connected.alone"]);
    await expect(pens(a)).toHaveCount(0);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    // Nobody has named the other writer: a guest, not a person called after a colour. Their mark is in the header, nothing opened.
    await expect(pens(a)).toHaveCount(1);
    await expect(pens(a).locator("bdi")).toHaveText(guest);
    await expect(pens(a)).toHaveAttribute("data-unnamed", "");
    expect([copy["collab.writer.blue"], copy["collab.writer.green"]]).toContain(await name(b)); // The ink is remembered, never shown.
    await expect(presence(a)).toHaveText(arrived(guest));
    await expect(presence(b)).toHaveText(joined("Ana"));
    // With another writer here the invitation steps aside: two writers is what co-editing promises.
    await expect(sentence(a)).toHaveCount(0); await expect(invite(a)).toHaveCount(0);
    await expect(a.locator(":popover-open")).toHaveCount(0);
    // This writer sees themselves as the other browser prints them, and the other as a name they chose.
    await expect(label(b)).toHaveText(guest); await expect(pens(b).locator("bdi")).toHaveText("Ana");
    // The pen is in the writer's own ink and the name is printed, so colour is never alone.
    const [pen, ink] = await pens(a).evaluate((el, tone) => {
      const probe = document.createElement("i"); probe.style.color = `var(--writer-${tone})`; document.body.append(probe);
      const expected = getComputedStyle(probe).color; probe.remove();
      return [getComputedStyle(el, "::before").borderInlineStartColor, expected];
    }, (await name(b)).toLowerCase());
    expect(pen).toBe(ink);

    await selectWords(b, 6);
    const caret = editor(a).locator(".writer-caret");
    await expect(caret).toHaveCount(1);
    await expect(caret).toHaveAttribute("data-writer", guest);
    await expect(caret).toHaveAttribute("aria-hidden", "true");
    await expect(pens(a)).toHaveAttribute("aria-label", copy["collab.go"].replace("{writer}", guest));
    await expect(pens(a)).not.toHaveAttribute("aria-disabled", "true");
    // An element of its own, never merged onto another decoration's.
    await expect(editor(a).locator("span.writer-selection")).toHaveText("We are");
    await expect(editor(a).locator("span.writer-selection")).toHaveAttribute("data-writer", guest);
    await expect(caret).toHaveCSS("display", "inline");
    await expect(flag(a)).toBeVisible();
    expect(await attachment(a)).toEqual({ text: `"${guest}"`, above: 0, attached: 0, inside: true });
    await expect(flag(a)).toBeHidden();
    await expect(caret).toBeVisible();
    const pointer = (await caret.boundingBox())!;
    await a.mouse.move(pointer.x + pointer.width / 2, pointer.y + pointer.height / 2);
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
      expect(text).not.toContain(guest);
    }
    // Assistive technology meets the writing and its words, not the other writer's caret or name.
    expect(await editor(a).ariaSnapshot()).not.toContain(guest);

    await second.close();
    await expect(presence(a)).toHaveText(left(guest));
    await expect(caret).toHaveCount(0);
    await expect(pens(a)).toHaveCount(0);
    await expect(sentence(a)).toHaveText(copy["collab.connected.alone"]);
    expect(await heard(a)).toEqual([copy["collab.connected.alone"], arrived(guest), left(guest)]);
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
    await seed(first, id); await listen(first); await trackStreams(first); await named("Ana")(first);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    const other = copy["collab.guest"];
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
    await expect(roster(a)).toHaveCount(0); // Nobody is shown as present while the connection is down.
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
    await expect(roster(a)).toHaveCount(0);

    await first.setOffline(false);
    await expect(editor(a)).toHaveAttribute("data-collab", "connected", { timeout: 20_000 });
    await expect(presence(a)).toHaveText(joined(other));
    await expect(pens(a)).toHaveCount(1); // While the connection was down nobody was shown; the snapshot on rejoin brings them back.
    await expect(editor(b).getByRole("paragraph").last()).toHaveText("Bring envelopes and a pencil. Kept offline.");
    expect(await heard(a)).toEqual([copy["collab.connected.alone"], arrived(other), copy["collab.reconnecting"], copy["collab.offline"], joined(other)]);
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
    await expect(sentence(page)).toHaveText(copy["collab.connected.alone"]);
    await expect(mine(page)).toBeVisible();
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
  await expect(sentence(page)).toHaveText(alone);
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
  await expect(sentence(page)).toHaveText(alone);
  await expect(invite(page)).toHaveCount(0);
  await page.evaluate(() => dispatchEvent(new Event("release-save")));
  const guard = page.getByRole("group", { name: copy["leave.unsaved"] });
  await expect(guard).toBeVisible();
  await expect(sentence(page)).toHaveText(alone);
  await expect(invite(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/d/${b}`);
  await expect(guard).toHaveCount(0);
  await page.keyboard.type(" Kept.");
  await expect(editor(page)).toContainText("Mine. Kept.");
  await expect(sentence(page)).toHaveText(alone);
  await expect(invite(page)).toHaveAccessibleDescription(copy["collab.connected.invite"]);
});

test("on a phone the full name meets the top of the other writer's caret without leaving the viewport", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, phone = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
  const first = await browser.newContext(phone), second = await browser.newContext(phone);
  try {
    await seed(first, id); await named("Ana")(first);
    const a = await first.newPage();
    await a.route("**/api/models", route => route.fulfill({ json: { provider: "Demo mode", default: "demo/first", models: [{ id: "demo/first", name: "First model" }, { id: "demo/second", name: "Second model" }] } }));
    await a.goto(url); await connected(a);
    await expect(a.getByRole("button", { name: "First model", exact: true })).toBeVisible();
    const masthead = () => a.getByRole("banner").evaluate(el => [el.clientHeight, document.documentElement.scrollWidth]);
    const solo = await masthead();
    const b = await second.newPage(); await b.goto(url); await connected(b);
    const other = copy["collab.guest"];
    await expect(pens(a)).toHaveCount(1);
    await expect(pens(a).locator("bdi")).toHaveText(other);
    expect(await masthead()).toEqual(solo); expect(solo[1]).toBe(360);
    await editor(b).getByRole("paragraph").first().tap({ position: { x: 2, y: 8 } });
    await b.keyboard.press("Shift+ArrowRight");
    // The caret is rebuilt at each of their moves: once their selection has arrived, read the one in the page in one go.
    await expect(editor(a).locator("span.writer-selection")).toHaveText(markdown.split("\n\n")[1]!.slice(0, 1));
    await expect(flag(a)).toBeVisible();
    expect(await attachment(a)).toEqual({ text: `"${other}"`, above: 0, attached: 0, inside: true });
    await expect(flag(a)).toBeHidden();
    await expect(editor(a).locator(".writer-caret")).toBeVisible();
    // The final pixel of the full coarse target of this writer's own entry opens the field, not the title or the page underneath.
    const trigger = mine(b), hit = (await trigger.boundingBox())!;
    expect(hit.height).toBeLessThan(44); // The mark is compact to the eye; its target is the full 44px.
    await b.touchscreen.tap(hit.x + 5, hit.y + hit.height + (44 - hit.height) / 2 - 1);
    await expect(slip(b).getByLabel(copy["collab.name"])).toBeFocused();
    await b.keyboard.type("W".repeat(16)); await b.keyboard.press("Enter");
    await editor(b).getByRole("paragraph").first().tap({ position: { x: 152, y: 8 } }); await b.keyboard.press("ArrowRight");
    await expect(flag(a)).toHaveAttribute("data-writer", "W".repeat(16));
    await expect(pens(a).locator("bdi")).toHaveText("W".repeat(16));
    await expect(flag(a)).toBeVisible();
    expect(await flag(a).evaluate(el => {
      const box = el.getBoundingClientRect(), pen = el.parentElement!.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.bottom === pen.top && box.left <= pen.left && box.right >= pen.right && el.scrollWidth <= el.clientWidth;
    })).toBe(true);
    expect(await masthead()).toEqual(solo);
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
      await expect(pens(a)).toHaveCount(1);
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
    await expect(pens(a)).toHaveCount(1);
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

test("a name set in the writer's own entry reaches the other browser's header, caret flag and announcement without a reload; clearing it returns the guest", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = copy["collab.guest"], first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first); await named("Ana")(first);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    await expect(pens(a).locator("bdi")).toHaveText(guest);
    await expect(mine(b)).toContainText(copy["collab.addName"]); // Until a name is set, the entry invites one.
    await editor(b).getByRole("paragraph").first().click(); await b.keyboard.press("End");
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", guest);
    const setName = async (value: string) => {
      await mine(b).click();
      const field = slip(b).getByLabel(copy["collab.name"]);
      await expect(field).toBeFocused();
      await b.keyboard.press("ControlOrMeta+a"); await b.keyboard.press("Backspace");
      if (value) await b.keyboard.type(value);
      await b.keyboard.press("Enter");
      await b.keyboard.press("ArrowLeft"); // Back in the text with no click between: the next key is the manuscript's.
      await expect(editor(b)).toBeFocused();
    };
    const typed = "<b>Moss</b> very long name", kept = typed.slice(0, 16);
    await setName(typed);
    await expect(pens(a).locator("bdi")).toHaveText(kept);
    await expect(pens(a)).not.toHaveAttribute("data-unnamed", "");
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", kept);
    await expect(roster(a).locator("b")).toHaveCount(0); // Plain text, never markup.
    await expect(mine(b)).toHaveText(`You as ${kept}`); // No more invitation: the name is set.
    const renamed = `${guest} is now ${kept}. ${joined(kept)}`;
    await expect(presence(a)).toHaveText(renamed);
    expect(await heard(a)).toEqual([copy["collab.connected.alone"], arrived(guest), renamed]);
    expect(await a.evaluate(() => localStorage.getItem("chiri:writer-name"))).toBe("Ana"); // Each browser keeps its own.
    expect(await b.evaluate(() => localStorage.getItem("chiri:writer-name"))).toBe(kept);
    await b.reload(); await connected(b);
    await expect(label(b)).toHaveText(kept); // Kept for that browser.
    await editor(b).getByRole("paragraph").last().click(); await b.keyboard.press("End");
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", kept);
    await setName("  ");
    await expect(pens(a).locator("bdi")).toHaveText(guest);
    await expect(pens(a)).toHaveAttribute("data-unnamed", "");
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", guest);
    await expect(mine(b)).toContainText(copy["collab.addName"]);
    expect(await b.evaluate(() => localStorage.getItem("chiri:writer-name"))).toBeNull();
    // Tab out of the slip's last control closes it, and the writer's next Shift+Tab finds their entry again.
    const hit = (await mine(b).boundingBox())!;
    await b.mouse.click(hit.x + 5, hit.y + hit.height / 2); await b.keyboard.press("Tab");
    await expect(slip(b).getByRole("button", { name: copy["collab.keepName"] })).toBeFocused();
    await b.keyboard.press("Tab"); await expect(slip(b)).toBeHidden();
    await expect(pens(b)).toBeFocused(); // On to the next writer's mark, the slip closed behind it.
    await b.keyboard.press("Shift+Tab"); await expect(mine(b)).toBeFocused();
  } finally { await first.close(); await second.close(); }
});

test("naming yourself the same as the other writer numbers both and announces the new roster, not a rename; clearing the name takes the numbers away", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first); await named("Mina")(second);
    const a = await first.newPage(); await a.goto(url); await connected(a);
    const b = await second.newPage(); await b.goto(url); await connected(b);
    await expect(presence(a)).toHaveText(arrived("Mina"));
    const setName = async (value: string) => {
      await mine(a).click();
      await expect(slip(a).getByLabel(copy["collab.name"])).toBeFocused();
      await a.keyboard.press("ControlOrMeta+a"); await a.keyboard.press("Backspace");
      if (value) await a.keyboard.type(value);
      await a.keyboard.press("Enter");
    };
    await setName("Mina");
    // Both are Mina now. Each browser numbers them the same way: what this one prints for the other is how the other prints itself.
    await expect(pens(a).locator("bdi")).toHaveText(/^Mina \([12]\)$/); await expect(label(a)).toHaveText(/^Mina \([12]\)$/);
    const theirs = (await pens(a).locator("bdi").textContent())!, mineNow = (await label(a).textContent())!;
    expect(theirs).not.toBe(mineNow);
    await expect(label(b)).toHaveText(theirs); await expect(pens(b).locator("bdi")).toHaveText(mineNow);
    await expect(presence(a)).toHaveText(joined(theirs)); // The new roster is said, not a fictitious rename.
    // The caret flag and the selection carry the number the header prints, not the bare name.
    await selectWords(b, 3);
    await expect(editor(a).locator(".writer-caret")).toHaveAttribute("data-writer", theirs);
    await expect(editor(a).locator("span.writer-selection")).toHaveAttribute("data-writer", theirs);
    await setName("  ");
    await expect(editor(a).locator("span.writer-selection")).toHaveAttribute("data-writer", "Mina");
    await expect(pens(a).locator("bdi")).toHaveText("Mina"); await expect(label(a)).toHaveText(copy["collab.guest"]);
    await expect(presence(a)).toHaveText(joined("Mina"));
    const said = await heard(a);
    expect(said).toEqual([copy["collab.connected.alone"], arrived("Mina"), joined(theirs), joined("Mina")]);
    expect(said.join(" ")).not.toContain(" is now ");
  } finally { await first.close(); await second.close(); }
});

test("a writer names themselves from their own entry by keyboard: the first key goes in the field, Enter sets, Esc leaves a suggestion alone, and focus goes back where it came from", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, context = await browser.newContext();
  try {
    await seed(context, id);
    const a = await context.newPage(); await a.goto(url); await connected(a);
    const own = mine(a), paragraph = editor(a).getByRole("paragraph").first();
    const tabTo = async (target: Locator) => {
      for (let i = 0; i < 16 && !(await target.evaluate(el => el === document.activeElement)); i++) await a.keyboard.press("Tab");
      await expect(target).toBeFocused();
    };
    await expect(own).toContainText(copy["collab.addName"]);
    await paragraph.click({ position: { x: 2, y: 8 } }); // The start of the paragraph.
    await tabTo(own); await a.keyboard.press("Enter");
    const field = slip(a).getByLabel(copy["collab.name"]);
    await expect(field).toBeFocused(); // The slip took the writer's next key.
    await expect(field).toHaveAttribute("placeholder", copy["collab.guest"]);
    await a.keyboard.type("Mina"); await a.keyboard.press("Enter");
    await expect(own).toHaveText("You as Mina");
    await expect(slip(a)).toBeHidden();
    await a.keyboard.type("!"); // No click or focus call: the key goes to the passage the writer left.
    await expect(paragraph).toHaveText(/^!We are able/);
    // Esc closes the slip and leaves a pending suggestion where it was; focus goes back to the writer's entry.
    await ask(a);
    await tabTo(own); await a.keyboard.press("Enter"); await expect(field).toBeFocused();
    await expect(field).toHaveValue("Mina");
    await a.keyboard.type("x"); await a.keyboard.press("Escape");
    await expect(slip(a)).toBeHidden();
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
    await expect(own).toBeFocused();
    await expect(own).toHaveText("You as Mina"); // Escape set nothing.
    // Emptying the field returns the guest and the invitation.
    await a.keyboard.press("Enter"); await expect(field).toBeFocused();
    await a.keyboard.press("ControlOrMeta+a"); await a.keyboard.press("Backspace"); await a.keyboard.press("Enter");
    await expect(own).toContainText(copy["collab.addName"]);
    await expect(label(a)).toHaveText(copy["collab.guest"]);
    await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
  } finally { await context.close(); }
});

test("go to a writer by pointer and keyboard without moving the local insertion point; no caret means no jump", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, aContext = await browser.newContext(), bContext = await browser.newContext();
  try {
    await seed(aContext, id, ["# Seed swap", "My place.", ...Array(32).fill("An earlier entry."), "The other end."].join("\n\n")); await named("Ana")(aContext);
    const a = await aContext.newPage(); await a.goto(url); await connected(a);
    const b = await bContext.newPage(); await b.goto(url); await connected(b);
    const other = copy["collab.guest"], trigger = pens(a), own = editor(a).getByRole("paragraph").first();
    await editor(b).getByRole("paragraph").last().click(); await b.keyboard.press("End");
    await own.click(); await a.keyboard.press("End");
    const local = () => editor(a).evaluate(el => { const { anchor, head } = (el as TiptapEditorHTMLElement).editor!.state.selection; return [anchor, head]; });
    for (const by of ["pointer", "keyboard"]) {
      const position = await local();
      await expect(flag(a), `before going by ${by}`).not.toBeInViewport();
      await expect(trigger).toHaveAttribute("aria-label", `Go to ${other}`);
      if (by === "pointer") await trigger.click();
      else {
        for (let i = 0; i < 10 && !(await trigger.evaluate(el => el === document.activeElement)); i++) await a.keyboard.press("Tab");
        await expect(trigger).toBeFocused(); await a.keyboard.press("Enter");
      }
      await expect(flag(a)).toBeInViewport(); await expect(flag(a)).toBeVisible();
      expect(await local()).toEqual(position); await expect(editor(a)).toBeFocused();
      await a.keyboard.type("!"); // No click or focus call: the next key still goes to my original passage.
      await expect(own).toHaveText(by === "pointer" ? "My place.!" : "My place.!!");
    }
    await a.keyboard.press("ControlOrMeta+k"); await a.keyboard.type("My question");
    const instruction = a.getByTestId("prompt");
    await expect(instruction).toHaveValue("My question");
    for (let i = 0; i < 16 && !(await trigger.evaluate(el => el === document.activeElement)); i++) await a.keyboard.press("Tab");
    await expect(trigger).toBeFocused(); await a.keyboard.press("Enter");
    await a.keyboard.type("?"); await expect(instruction).toHaveValue("My question?");
    await expect(own).toHaveText("My place.!!"); await a.keyboard.press("Escape");
    const theme = a.getByRole("button", { name: "Theme" });
    await theme.click(); await a.keyboard.press("Escape"); await expect(theme).toBeFocused();
    await trigger.click(); await a.keyboard.type("!");
    await expect(own).toHaveText("My place.!!!");
    await a.keyboard.press("ControlOrMeta+k"); await a.keyboard.type("Keep this"); await expect(instruction).toHaveValue("Keep this");
    await a.keyboard.press("Tab"); await own.click({ position: { x: 2, y: 8 } }); await a.keyboard.press("Home");
    const insertion = await local(); expect(insertion[0]).toBe(insertion[1]);
    await theme.click(); await expect(a.getByRole("radio", { checked: true })).toBeFocused();
    await a.keyboard.press("Tab"); await expect(mine(a)).toBeFocused(); // Past the menu, the roster: this writer's own entry first.
    await a.keyboard.press("Tab"); await expect(trigger).toBeFocused(); await a.keyboard.press("Enter");
    expect(await local()).toEqual(insertion); await a.keyboard.type("+"); await expect(own).toHaveText("+My place.!!!"); await expect(instruction).toHaveValue("Keep this");
    await a.keyboard.press("Escape");
    await b.getByRole("button", { name: "Theme" }).click(); await b.keyboard.press("Escape");
    await expect(editor(a).locator(".writer-caret")).toHaveCount(0);
    // With no caret in the text the mark stays, names the writer and says so; it is not a button that does nothing silently.
    await expect(trigger).toHaveAttribute("aria-label", copy["collab.noCaret"].replace("{writer}", other));
    await expect(trigger).toHaveAttribute("aria-disabled", "true");
    await trigger.hover(); await expect(trigger).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(trigger).toHaveCSS("cursor", "not-allowed");
    const pos = await local(), y = await a.evaluate(() => scrollY);
    await trigger.click({ force: true }); await a.keyboard.press("Escape"); // Forced: Playwright waits for an aria-disabled control for ever.
    expect(await local()).toEqual(pos); expect(await a.evaluate(() => scrollY)).toBe(y);
  } finally { await aContext.close(); await bContext.close(); }
});

test("three browsers keep two identical names distinct and clean text advertised by a different client", async ({ browser, baseURL }) => {
  const id = randomUUID(), url = `${baseURL}/d/${id}`, guest = copy["collab.guest"], contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ viewport: { width: 360, height: 740 } })));
  try {
    const [one, two, three] = contexts as [BrowserContext, BrowserContext, BrowserContext];
    await seed(one, id); await named("Ana")(one);
    for (const ctx of [two, three]) await named("Robin")(ctx);
    const [a, b, c] = await Promise.all([one.newPage(), two.newPage(), three.newPage()]);
    for (const p of [a, b, c]) { await p.goto(url); await connected(p); }
    for (const p of [a, b, c]) { await editor(p).getByRole("paragraph").nth(p === c ? 1 : 0).click(); await p.keyboard.press("End"); }
    const names = pens(a).locator("bdi");
    await expect(names).toHaveText(["Robin (1)", "Robin (2)"]);
    await expect.poll(() => editor(a).locator(".writer-caret").evaluateAll(m => m.map(el => el.getAttribute("data-writer")).sort())).toEqual(["Robin (1)", "Robin (2)"]);
    // Each writer prints the other two as this one does, and themselves as the other two print them.
    await expect(label(b)).toHaveText(/^Robin \([12]\)$/); await expect(label(c)).toHaveText(/^Robin \([12]\)$/);
    expect(new Set([await label(b).textContent(), await label(c).textContent()])).toEqual(new Set(["Robin (1)", "Robin (2)"]));
    const colors = await Promise.all([a, b, c].map(name));
    expect(new Set(colors).size).toBe(3);
    for (const page of [a, b, c]) await expect(pens(page)).toHaveCount(2);
    const height = await line(a).evaluate(el => el.closest("header")!.clientHeight);
    // A foreign client need not use our form: exercise the receiving boundary and a stationary keyed widget.
    const advertise = (value: string | number) => editor(c).evaluate((el, name) => {
      const extension = (el as TiptapEditorHTMLElement).editor!.extensionManager.extensions.find(e => e.name === "collaborationCaret")!;
      const awareness = extension.options.provider.awareness;
      awareness.setLocalStateField("user", { ...awareness.getLocalState().user, name });
    }, value);
    await advertise(" ‮<b>Fern</b>\u0001abcdefghijklmnop ");
    const safe = "<b>Fern</b>abcde";
    await expect(names.filter({ hasText: safe })).toHaveText(safe);
    await expect(editor(a).locator(".writer-caret").last()).toHaveAttribute("data-writer", safe);
    await expect(roster(a).locator("b")).toHaveCount(0);
    expect(await line(a).evaluate(el => el.closest("header")!.clientHeight)).toBe(height);
    // A name that is nothing once cleaned is no name: the guest placeholder, and the ink is still theirs.
    await advertise(" \u0002 "); await expect(names.filter({ hasText: guest })).toHaveText(guest);
    await expect(editor(a).locator(".writer-caret").last()).toHaveAttribute("data-writer", guest);
    // This client still advertises a position, but the extension cannot paint an ill-typed user.
    await advertise(42); await expect(editor(a).locator(".writer-caret")).toHaveCount(1);
    await expect(pens(a).filter({ hasText: guest })).toHaveAttribute("aria-label", copy["collab.noCaret"].replace("{writer}", guest));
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

// DSN-8: the writers here are in the header all the time, in every theme, at both widths, each in their ink, in the one row.
// What the page paints of each mark, read once its fills have settled: the words and the pen against the header's own ground.
const look = (page: Page) => page.evaluate(async () => {
  const luminance = (color: string) => {
    // A mixed colour computes as color(srgb r g b) on 0 to 1; a plain one as rgb(r, g, b) on 0 to 255. Anything else is not read.
    if (!/^(rgb\(|color\(srgb )/.test(color)) throw new Error(`unread colour ${color}`);
    const scale = color.startsWith("color(") ? 1 : 255;
    const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map(v => Number(v) / scale).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  const header = document.querySelector("header")!, ground = getComputedStyle(header).backgroundColor;
  const buttons = [...header.querySelectorAll<HTMLElement>("ul li[data-own] > button, ul li[data-other]:not([data-overflow]) > button")];
  await Promise.all(buttons.flatMap(button => button.getAnimations({ subtree: true }).map(animation => animation.finished)));
  const ink = (tone: string) => {
    const probe = document.createElement("i"); probe.style.color = `var(--writer-${tone})`; document.body.append(probe);
    const colour = getComputedStyle(probe).color; probe.remove(); return colour;
  };
  return {
    height: header.clientHeight, width: document.documentElement.scrollWidth, open: document.querySelectorAll(":popover-open").length,
    rowHeight: header.querySelector("ul")!.getBoundingClientRect().height,
    marks: buttons.map(button => {
      const box = button.getBoundingClientRect(), pen = getComputedStyle(button, "::before");
      const words = [...button.querySelectorAll("*")].filter(el => !el.children.length && el.textContent?.trim());
      return {
        text: button.querySelector("bdi")!.textContent!, own: button.parentElement!.hasAttribute("data-own"), tone: button.dataset.tone!, unnamed: "unnamed" in button.dataset,
        top: Math.round(box.top), pen: pen.borderInlineStartColor, ink: ink(button.dataset.tone!), penRatio: ratio(pen.borderInlineStartColor, ground),
        wordsRatio: Math.min(...words.map(el => ratio(getComputedStyle(el).color, ground))),
      };
    }),
  };
});

for (const width of [1280, 360]) for (const theme of themes) {
  test(`${theme} at ${width}px: one, two and three other writers are each in the header, in their ink and in one row, with nothing opened`, async ({ browser, baseURL }) => {
    const id = randomUUID(), url = `${baseURL}/d/${id}`, phone = width === 360;
    const options = { viewport: { width, height: 740 }, isMobile: phone, hasTouch: phone };
    const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext(options)));
    try {
      await seed(contexts[0]!, id); await named("Mina")(contexts[1]!);
      for (const context of contexts) await context.addInitScript(([key, worn]) => { if (worn !== "system") localStorage.setItem(key!, worn!); }, [themeKey, theme]);
      const a = await contexts[0]!.newPage(); await a.goto(url); await connected(a);
      // Alone: the entry says so, in the new words, and the invitation is still offered with its scope.
      await expect(sentence(a)).toHaveText(copy["collab.connected.alone"]);
      await expect(invite(a)).toBeVisible();
      await expect(invite(a)).toHaveAccessibleDescription(copy["collab.connected.invite"]);
      const solo = await look(a);
      expect(solo.marks).toHaveLength(1);
      expect(solo.marks[0]).toMatchObject({ own: true, unnamed: true, text: copy["collab.guest"] });
      for (const [i, context] of contexts.slice(1).entries()) {
        const page = await context.newPage(); await page.goto(url); await connected(page);
        await expect(pens(a)).toHaveCount(i + 1);
        const now = await look(a), others = now.marks.filter(mark => !mark.own), own = now.marks.find(mark => mark.own)!;
        // Each of them by name or placeholder: Mina chose a name, the rest are guests, numbered once there is more than one.
        expect(others).toHaveLength(i + 1);
        expect(others.filter(mark => !mark.unnamed).map(mark => mark.text)).toEqual(["Mina"]);
        for (const guest of others.filter(mark => mark.unnamed)) expect(guest.text).toMatch(/^Guest \(\d\)$/);
        expect(others.filter(mark => mark.unnamed)).toHaveLength(i);
        if (i) expect(own.text).toMatch(/^Guest \(\d\)$/);
        // In their own colour: the pen is the ink of their tone, and the six inks stay distinct.
        for (const mark of now.marks) expect(mark.pen, `${mark.text}'s pen`).toBe(mark.ink);
        expect(new Set(now.marks.map(mark => mark.tone)).size).toBe(now.marks.length);
        // Readable: words 4.5:1 and the pen 3:1 against the header's ground, in this theme.
        for (const mark of now.marks) { expect(mark.wordsRatio, `${mark.text}'s words in ${theme}`).toBeGreaterThanOrEqual(4.5); expect(mark.penRatio, `${mark.text}'s pen in ${theme}`).toBeGreaterThanOrEqual(3); }
        // In the one row under the Chiri mark: the header never grows, the page never scrolls sideways, nothing is open.
        expect(new Set(now.marks.map(mark => mark.top)).size, "one row").toBe(1);
        expect(now.height).toBe(solo.height); expect(now.width).toBeLessThanOrEqual(width); expect(now.open).toBe(0);
        expect(now.rowHeight).toBeLessThanOrEqual(phone ? 44 : 34);
        await expect(sentence(a)).toHaveCount(0); await expect(invite(a)).toHaveCount(0);
      }
      // Every other writer's own browser shows this one back, and the writer with a name is the same in all three.
      await expect(pens(a).locator("bdi").first()).toHaveText("Mina");
    } finally { await Promise.all(contexts.map(context => context.close())); }
  });
}

for (const width of [1280, 360]) {
  test(`${width}px: writers with no room are one +N that opens the full list, and the header keeps its one row and its height`, async ({ browser, baseURL }) => {
    const id = randomUUID(), url = `${baseURL}/d/${id}`, phone = width === 360, total = phone ? 5 : 7;
    const options = { viewport: { width, height: 740 }, isMobile: phone, hasTouch: phone };
    const contexts = await Promise.all(Array.from({ length: total + 1 }, () => browser.newContext(options)));
    try {
      await seed(contexts[0]!, id);
      const names = contexts.slice(1).map((_, i) => `Writer number 0${i + 1}`);
      await Promise.all(contexts.slice(1).map((context, i) => named(names[i]!)(context)));
      const a = await contexts[0]!.newPage(); await a.goto(url); await connected(a);
      const solo = await look(a);
      const pages = [] as Page[];
      for (const context of contexts.slice(1)) { const page = await context.newPage(); await page.goto(url); await connected(page); pages.push(page); }
      await expect(roster(a).locator("li[data-other]")).toHaveCount(total);
      // Each writer's page has the caret in the text but the last, who leaves the manuscript: theirs is the row that cannot be gone to.
      await pages.at(-1)!.getByRole("button", { name: "Theme" }).click(); await pages.at(-1)!.keyboard.press("Escape");
      await expect(more(a)).toBeVisible();
      await expect(roster(a).locator("li[data-more]")).toHaveCount(1);
      const hidden = Number((await more(a).textContent())!.slice(1));
      expect(hidden).toBeGreaterThanOrEqual(1); await expect(pens(a)).toHaveCount(total - hidden);
      await expect(more(a)).toHaveAttribute("aria-label", copy["collab.more"].replace("{count}", String(hidden)));
      const now = await look(a);
      expect(now.height).toBe(solo.height); expect(now.width).toBeLessThanOrEqual(width);
      expect(new Set(now.marks.map(mark => mark.top)).size, "one row").toBe(1);
      expect(now.rowHeight).toBeLessThanOrEqual(phone ? 44 : 34);
      // On a phone every mark, this writer's own and "+N" included, has the full 44px target: its edges reach past the 28px the eye sees, and no other control takes them.
      if (phone) for (const reach of await a.evaluate(() => [...document.querySelectorAll<HTMLElement>("header ul > li:not([data-overflow]) > button")].map(button => {
        const box = button.getBoundingClientRect(), x = box.left + box.width / 2;
        return [box.height < 44, document.elementFromPoint(x, box.top - 7)?.closest("button") === button, document.elementFromPoint(x, box.bottom + 7)?.closest("button") === button];
      }))) expect(reach).toEqual([true, true, true]);
      // The full list: every other writer, in order, named, with the one that has a caret ready to be gone to.
      await more(a).click();
      await expect(everyone(a)).toBeVisible();
      await expect(everyone(a).getByRole("button")).toHaveCount(total);
      await expect(everyone(a).locator("button:disabled")).toHaveCount(1);
      await expect(everyone(a).getByRole("button", { name: `${names.at(-1)} — no caret in the text` })).toBeDisabled();
      await expect(everyone(a).getByRole("button", { name: `${names.at(-1)} — no caret in the text` })).toHaveCSS("cursor", "not-allowed");
      await expect(everyone(a).getByRole("button", { name: `Go to ${names[0]}` })).toBeFocused(); // The first writer who can be gone to.
      await a.keyboard.press("Escape");
      await expect(everyone(a)).toBeHidden(); await expect(more(a)).toBeFocused(); // Back on the control that opened it.
      await a.keyboard.press("Enter"); await expect(everyone(a)).toBeVisible();
      await a.keyboard.press("Enter"); // Go to the first writer.
      await expect(everyone(a)).toBeHidden();
      const gone = editor(a).locator(`.writer-flag[data-writer="${names[0]}"]`);
      await expect(gone).toBeVisible(); await expect(gone).toBeInViewport();
      await expect(editor(a)).toBeFocused(); // The writer's keys go back to the manuscript.
    } finally { await Promise.all(contexts.map(context => context.close())); }
  });
}
