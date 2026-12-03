import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { rolldown } from "rolldown";
import { request as suggestion } from "../tests/fixtures/eng-2";

declare global { interface Window { relayTest: typeof import("./collaboration-transport-client") } }

// Normal Playwright contexts force all pages to appear visible. Attach without that override
// to the test browser's own temporary profile, so switching tabs fires native visibilitychange.
const test = base.extend<{ tabsContext: BrowserContext }>({
  tabsContext: async ({ browser, playwright }, provide) => {
    const cdp = await browser.newBrowserCDPSession();
    const { arguments: args } = await cdp.send("Browser.getBrowserCommandLine");
    const profile = args.find(arg => arg.startsWith("--user-data-dir="))!.slice("--user-data-dir=".length);
    const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
    const native = await playwright.chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true });
    try { await provide(native.contexts()[0]!); } finally { await native.close(); }
  },
});
test.use({ channel: "chromium", launchOptions: { args: ["--remote-debugging-port=0", "--enable-automation"] } });
test("eight tabs on one origin: the foreground writer still syncs and receives a demo suggestion", async ({ tabsContext, baseURL }) => {
  test.setTimeout(60_000);
  const build = await rolldown({ input: fileURLToPath(new URL("./collaboration-transport-client.ts", import.meta.url)), platform: "browser" });
  const { output } = await build.generate({ format: "iife", name: "relayTest" });
  await build.close();
  const id = randomUUID(), tabs: Page[] = [];
  let refusedFirst = false;
  const state = (page: Page) => page.evaluate(() => window.relayTest.state());
  for (let i = 0; i < 8; i++) {
    const tab = await tabsContext.newPage();
    tabs.push(tab);
    await tab.bringToFront();
    if (i) await expect.poll(() => tabs[i - 1]!.evaluate(() => document.hidden)).toBe(true);
    await tab.goto(baseURL!);
    await tab.addScriptTag({ content: output[0].code });
    // A native EventSource stops retrying on 503. The adapter must open the next one itself.
    if (!i) await tab.route(`**/api/collaboration/${id}?*`, route => { refusedFirst = true; return route.fulfill({ status: 503 }); }, { times: 1 });
    await tab.evaluate(id => window.relayTest.connect(id), id);
    await expect.poll(() => state(tab)).toMatchObject({ joins: 1, reconnects: 0 });
    if (!i) {
      expect(refusedFirst).toBe(true);
      await tab.evaluate(() => window.relayTest.type("shared", true));
    }
  }
  const front = tabs[7]!, first = tabs[0]!;
  expect(await first.evaluate(() => document.hidden)).toBe(true);
  expect(await front.evaluate(() => document.hidden)).toBe(false);
  const response = await fetch(`${baseURL}/api/collaboration/${id}?client=42`, { signal: AbortSignal.timeout(10_000) });
  const remote = response.body!.getReader();
  try {
    expect(new TextDecoder().decode((await remote.read()).value)).toContain("event: hello");
    await front.evaluate(() => window.relayTest.type(" edit"));
    expect(new TextDecoder().decode((await remote.read()).value)).toContain("event: update");
    const result = await front.evaluate(async body => {
      const response = await fetch("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return response.json();
    }, suggestion);
    expect(result.suggestion).toMatchObject({ original: suggestion.markdown.slice(suggestion.target.from, suggestion.target.to) });
    await first.bringToFront();
    await expect.poll(() => state(first)).toEqual({ joins: 2, reconnects: 1, text: "shared edit" });
  } finally { await remote.cancel(); }
});
