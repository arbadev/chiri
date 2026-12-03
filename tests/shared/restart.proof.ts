import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { copy } from "../../src/adapters/inbound/editor/copy";
import { storedHistory } from "./history";

const editor = (page: Page) => page.getByTestId("editor");
const type = async (page: Page, token: string) => {
  await editor(page).locator("p").last().click(); await page.keyboard.press("End"); await page.keyboard.type(` ${token}`);
};

function disposableStack(baseURL: string) {
  const project = process.env.SHARED_RESTART_PROJECT, url = new URL(baseURL);
  if (!project || !/^[a-z0-9][a-z0-9_-]*$/.test(project) || project === "chiri" || url.hostname !== "127.0.0.1" || !url.port || url.port === "3000") {
    throw Error("Restart proof requires an explicitly named disposable Compose project on a non-default loopback port");
  }
  const compose = (...args: string[]) => execFileSync("docker", ["compose", "-p", project, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  // Do not stop anything until the server under test is proved to belong to the named project.
  expect(compose("port", "chiri", url.port).trim()).toBe(url.host);
  return compose;
}

for (const service of ["chiri", "db"]) for (const writers of [1, 2]) {
  test(`pending words reach the store without input after ${service} returns (${writers} writer${writers > 1 ? "s" : ""})`, async ({ page, browser, request, baseURL }) => {
    const compose = disposableStack(baseURL!), id = randomUUID(), previous = "Before the outage.", words = "My offline sentence.";
    expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: previous } })).status()).toBe(201);
    const peer = writers === 2 ? await browser.newPage({ baseURL: baseURL! }) : null;
    try {
      for (const writer of peer ? [page, peer] : [page]) {
        await writer.goto(`/d/${id}`); await expect(editor(writer)).toHaveAttribute("data-collab", "connected");
      }
      await page.keyboard.press("Tab"); await expect(editor(page)).toBeFocused(); await page.keyboard.press("Meta+ArrowRight");
      const before = await storedHistory(request, id);
      compose("stop", service);
      try {
        await page.keyboard.type(` ${words}`); await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
        await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.sharedUnavailable"]);
        expect.soft(await page.getByRole("button", { name: "Retry save" }).isVisible()).toBe(true);
        expect(await page.evaluate(id => JSON.parse(sessionStorage.getItem(`chiri:shared-pending:${id}`)!).markdown, id)).toBe(`${previous} ${words}`);
      } finally { compose("start", service); }
      // After the last key, only the store can confirm the revision. A reconnected relay or another writer is not proof.
      await expect.poll(async () => (await request.get(`/api/documents/${id}`).catch(() => null))?.status()).toBe(200);
      await expect(editor(page)).toHaveAttribute("data-save-state", "saved");
      const stored = await storedHistory(request, id);
      expect(stored).toMatchObject({ lineage: before.lineage, markdown: `${previous} ${words}` });
      expect(stored.revision).toBeGreaterThan(before.revision);
      await expect(editor(page)).toHaveAttribute("data-revision", String(stored.revision));
      await expect(page.getByRole("banner").getByRole("alert")).toHaveCount(0);
      if (peer) await expect(editor(peer)).toHaveText(stored.markdown);
    } finally { await peer?.close(); }
  });
}

test("two writers recover one stored history across separate app and database restarts", async ({ page: a, browser, request, baseURL }) => {
  test.slow(); // 13.0 s on the quiet host, including five seconds disconnected and three container starts.
  const compose = disposableStack(baseURL!);
  const id = randomUUID();
  expect((await request.post("/api/documents", { data: { id, revision: 0, markdown: "# Restart proof\n\nStart." } })).status()).toBe(201);
  const isolated = await browser.newContext({ baseURL: baseURL! });
  try {
    const b = await isolated.newPage(), pages = [a, b];
    const open = async (page: Page) => {
      await page.goto(`/d/${id}`);
      await expect(editor(page)).toHaveAttribute("data-collab", "connected");
      await expect(editor(page)).toHaveAttribute("data-save-state", "saved");
    };
    for (const page of pages) await open(page);
    const { lineage } = await storedHistory(request, id);
    const tokens = ["ALPHA1", "BRAVO1"];
    const converged = async () => {
      for (const page of pages) for (const token of tokens) await expect(editor(page)).toContainText(token);
      for (const page of pages) await expect(editor(page)).toHaveAttribute("data-save-state", "saved");
      const stored = await storedHistory(request, id);
      expect(stored.lineage).toBe(lineage);
      for (const token of tokens) expect(stored.markdown.split(token)).toHaveLength(2);
      for (const page of pages) await expect(editor(page).locator("p")).toHaveText(stored.markdown.split("\n\n")[1]!);
      return stored;
    };
    await type(a, tokens[0]!); await type(b, tokens[1]!);
    let last = await converged();
    for (const service of ["chiri", "db"] as const) {
      compose("stop", service);
      try {
        const edits = service === "chiri" ? ["ALPHA2", "BRAVO2"] : ["ALPHA3", "BRAVO3"];
        tokens.push(...edits); await type(a, edits[0]!); await type(b, edits[1]!);
        for (const page of pages) await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable", { timeout: 15_000 });
        if (service === "chiri") {
          for (const page of pages) {
            await expect(editor(page)).toHaveAttribute("data-collab", "offline", { timeout: 15_000 });
            await expect(page.getByRole("banner").locator("[data-connection]")).toHaveText(copy["collab.offline"]);
            await expect(page.getByTestId("presence")).toHaveText(copy["collab.offline"]);
            await expect(page.getByRole("banner").getByRole("alert")).toHaveText(copy["save.sharedUnavailable"]);
          }
          tokens.push("ECHO2", "FOXTROT2"); await type(a, "ECHO2"); await type(b, "FOXTROT2");
        } else { await expect(editor(a)).toContainText("BRAVO3"); await expect(editor(b)).toContainText("ALPHA3"); }
      } finally { compose("start", service); }
      await expect.poll(async () => (await request.get(`/api/documents/${id}`).catch(() => null))?.status()).toBe(200);
      for (const page of pages) await expect(editor(page)).toHaveAttribute("data-collab", "connected", { timeout: 30_000 });
      if (service === "db") { tokens.push("ALPHA4"); await type(a, "ALPHA4"); } // Next edit retries the refused save.
      const next = await converged();
      expect(next.revision).toBeGreaterThan(last.revision); last = next;
      const guest = await browser.newPage({ baseURL: baseURL! }); // No checkpoint and no prior visit.
      try { await open(guest); await expect(editor(guest).locator("p")).toHaveText(last.markdown.split("\n\n")[1]!); }
      finally { await guest.close(); }
    }
    for (const page of pages) await page.close();
    compose("restart", "chiri"); // Empty relay: only the server's stored record can restore this document.
    await expect.poll(async () => (await request.get(`/api/documents/${id}`).catch(() => null))?.status()).toBe(200);
    const fresh = await browser.newPage({ baseURL: baseURL! });
    try {
      await open(fresh); await expect(editor(fresh).locator("p")).toHaveText(last.markdown.split("\n\n")[1]!);
      expect(await storedHistory(request, id)).toEqual(last);
      await expect(editor(fresh)).toHaveAttribute("data-revision", String(last.revision));
    } finally { await fresh.close(); }
  } finally { await isolated.close(); }
});
