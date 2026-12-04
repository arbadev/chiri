import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { copy } from "../src/adapters/inbound/editor/copy";
import { connected, editor, heard, listen, named, pens, presence, seed } from "./collaboration-helpers";

// DSN-8: a writer stays in the others' headers for as long as their page is open and connected, also while their window is
// hidden or covered. Two things used to take them out. y-protocols forgets a peer that has renewed nothing for 30 s, and a
// hidden window runs its timers once a minute; and a hidden page gave its event stream up, so the relay said it had left.
// Now the relay alone says who is connected, and a hidden page keeps its stream while its browser holds at most four.
const guest = copy["collab.guest"], alone = copy["collab.connected.alone"];
const arrived = `${copy["collab.joined"].replace("{writer}", guest)} ${copy["collab.connected"].replace("{writers}", guest)}`;
const left = `${copy["collab.left"].replace("{writer}", guest)} ${alone}`;
const url = (baseURL: string | undefined, id: string) => `${baseURL}/d/${id}`;
// A page that reports itself hidden or shown, as the browser does when a window is covered or comes back.
const hide = (page: Page) => page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
const show = (page: Page) => page.evaluate(() => { Reflect.deleteProperty(document, "hidden"); document.dispatchEvent(new Event("visibilitychange")); });
// Every event stream this page opens, to tell a kept stream from one that was closed and opened again.
const track = (context: Pick<BrowserContext, "addInitScript">) => context.addInitScript(() => {
  const streams: EventSource[] = [];
  Object.assign(window, { streams });
  window.EventSource = class extends window.EventSource {
    constructor(...args: ConstructorParameters<typeof EventSource>) { super(...args); streams.push(this); }
  };
});
const opened = (page: Page) => page.evaluate(() => (window as unknown as { streams: EventSource[] }).streams.map(stream => stream.readyState));
const text = (page: Page) => editor(page).evaluate(el => el.textContent);

// Normal Playwright contexts force every page to look visible. Attach without that override to the test browser's own
// temporary profile, so that covering a tab with another fires the browser's own visibilitychange.
const test = base.extend<{ tabs: BrowserContext }>({
  tabs: async ({ browser, playwright }, provide) => {
    const cdp = await browser.newBrowserCDPSession();
    const { arguments: args } = await cdp.send("Browser.getBrowserCommandLine");
    const profile = args.find(arg => arg.startsWith("--user-data-dir="))!.slice("--user-data-dir=".length);
    const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
    const native = await playwright.chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true });
    try { await provide(native.contexts()[0]!); } finally { await native.close(); }
  },
});
test.use({ channel: "chromium", launchOptions: { args: ["--remote-debugging-port=0", "--enable-automation"] } });

test("a peer that renews nothing for 45 s while its stream is open stays in the header, and nothing is said", async ({ browser, baseURL }) => {
  const id = randomUUID(), first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first); await named("Ana")(first);
    // The window of the second writer is covered: its timers run late or not at all, while its stream stays open.
    await first.clock.install();
    const a = await first.newPage(), b = await second.newPage();
    await a.goto(url(baseURL, id)); await connected(a); await b.goto(url(baseURL, id)); await connected(b);
    await expect(pens(a)).toHaveCount(1);
    const listed = await a.evaluate(async id => (await (await fetch(`/api/collaboration/${id}?client=1`, { headers: { Accept: "application/json" } })).json()).presence.length, id);
    expect(listed).toBe(2); // The relay lists both writers: the connection is open.
    // This window's clock jumps 45 s; its own check then runs once, renews this writer's presence and would have forgotten the peer.
    const renewed = a.waitForRequest(request => request.method() === "POST" && request.url().includes(`/api/collaboration/${id}`) && request.postDataJSON().type === "presence");
    const before = await a.evaluate(() => Date.now());
    await a.clock.fastForward(45_000);
    expect((await a.evaluate(() => Date.now())) - before).toBeGreaterThanOrEqual(45_000);
    await renewed;
    await expect(pens(a)).toHaveCount(1);
    await expect(pens(a).locator("bdi")).toHaveText(guest);
    expect(await heard(a)).toEqual([alone, arrived]); // The peer neither left nor came back.
  } finally { await first.close(); await second.close(); }
});

test("a hidden page keeps its stream: the other writer still sees it, it still receives their edits, and shown again it neither reconnects nor says it joined twice", async ({ browser, baseURL }) => {
  const id = randomUUID(), first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first); await named("Ana")(first); await listen(second); await track(second);
    const a = await first.newPage(), b = await second.newPage();
    await a.goto(url(baseURL, id)); await connected(a); await b.goto(url(baseURL, id)); await connected(b);
    await expect(pens(a)).toHaveCount(1);
    await expect(presence(b)).toHaveText(copy["collab.connected"].replace("{writers}", "Ana"));
    const streams = (await opened(b)).length; // A guest's first stream gave way to the room's when it adopted the copy.
    await hide(b);
    await expect(editor(b)).toHaveAttribute("data-collab", "connected"); // Hiding is not a lost connection.
    expect((await opened(b)).slice(streams - 1)).toEqual([1]); // The stream it has is open, and no other was made.
    // The other writer types; the hidden page applies it as it arrives.
    await editor(a).getByRole("paragraph").first().click({ position: { x: 2, y: 8 } }); await a.keyboard.type("Typed while hidden. ");
    await expect.poll(() => text(b)).toContain("Typed while hidden. ");
    await expect(pens(a)).toHaveCount(1); // And the writer is still there for them.
    await show(b);
    await expect(editor(b)).toContainText("Typed while hidden. ");
    await a.keyboard.type("More. ");
    await expect.poll(() => text(b)).toContain("More. ");
    expect((await opened(b)).slice(streams - 1)).toEqual([1]); // The same stream throughout.
    expect(await heard(a)).toEqual([alone, arrived]);
    expect(await heard(b)).toEqual([copy["collab.connected"].replace("{writers}", "Ana")]); // Nothing was announced again.
  } finally { await first.close(); await second.close(); }
});

test("with four other pages already holding streams, a hidden page gives its own up, so the browser keeps two connections free; shown again it comes back", async ({ browser, baseURL }) => {
  const id = randomUUID(), first = await browser.newContext(), second = await browser.newContext();
  try {
    await seed(first, id); await listen(first); await named("Ana")(first); await track(second);
    // Four other Chiri pages of this browser hold a stream each (their locks), as five or more pages would.
    await second.addInitScript(() => { for (let i = 0; i < 4; i++) void navigator.locks.request(`chiri:stream:other-${i}`, () => new Promise(() => {})); });
    const a = await first.newPage(), b = await second.newPage();
    await a.goto(url(baseURL, id)); await connected(a); await b.goto(url(baseURL, id)); await connected(b);
    await expect(pens(a)).toHaveCount(1);
    await hide(b);
    await expect(editor(b)).toHaveAttribute("data-collab", "reconnecting");
    await expect(pens(a)).toHaveCount(0); // The relay says it left: the limit of the rule, which the specification states.
    await show(b);
    await connected(b);
    await expect(pens(a)).toHaveCount(1);
    expect(await heard(a)).toEqual([alone, arrived, left, arrived]);
  } finally { await first.close(); await second.close(); }
});

test("a tab covered by another tab of the same browser (the browser's own visibility) stays in the other writer's header", async ({ tabs, browser, baseURL }) => {
  const id = randomUUID(), viewer = await browser.newContext();
  try {
    await seed(viewer, id); await listen(viewer); await named("Ana")(viewer); await track(tabs);
    const a = await viewer.newPage(); await a.goto(url(baseURL, id)); await connected(a);
    const b = await tabs.newPage(); await b.bringToFront(); await b.goto(url(baseURL, id)); await connected(b);
    await expect(pens(a)).toHaveCount(1);
    const streams = (await opened(b)).length;
    const cover = await tabs.newPage(); await cover.bringToFront(); await cover.goto("about:blank");
    await expect.poll(() => b.evaluate(() => document.hidden)).toBe(true);
    await editor(a).getByRole("paragraph").first().click({ position: { x: 2, y: 8 } }); await a.keyboard.type("Seen from a covered tab. ");
    await expect.poll(() => text(b)).toContain("Seen from a covered tab. ");
    await expect(pens(a)).toHaveCount(1);
    expect((await opened(b)).slice(streams - 1)).toEqual([1]);
    await b.bringToFront();
    await expect.poll(() => b.evaluate(() => document.hidden)).toBe(false);
    await expect(editor(b)).toHaveAttribute("data-collab", "connected");
    expect((await opened(b)).slice(streams - 1)).toEqual([1]);
    expect(await heard(a)).toEqual([alone, arrived]);
    await cover.close();
  } finally { await viewer.close(); }
});
