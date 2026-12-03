import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";

const title = "Trail notes";
const original = "We utilize local maps. Bring a compass.";
const improved = "We use local maps. Bring a compass.";
const markdown = (paragraph: string) => `# ${title}\n\n${paragraph}`;
const revision = 7;
const record = (id: string, paragraph: string, rev: number) => ({ id, markdown: markdown(paragraph), revision: rev });

test.use({
  serviceWorkers: "block",
  // Chromium follows redirects outside route handlers; keep non-local hosts unreachable.
  launchOptions: { args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] },
  storageState: async ({ baseURL }, provide) => {
    const id = randomUUID(); // Independent manuscripts must not share a relay room.
    await provide({ cookies: [], origins: [{ origin: new URL(baseURL!).origin, localStorage: [
      { name: "chiri:current-document", value: id },
      { name: `chiri:document:${id}`, value: JSON.stringify(record(id, original, revision)) },
    ] }] });
  },
});

const editor = (page: Page) => page.getByTestId("editor");
const state = (page: Page, value: string) => expect(editor(page)).toHaveAttribute("data-session-state", value);

async function saved(page: Page, paragraph: string, rev: number) {
  await expect(editor(page)).toHaveAttribute("data-save-state", "saved");
  await expect(editor(page)).toHaveAttribute("data-revision", String(rev));
  const document = await page.evaluate(() => {
    const current = localStorage.getItem("chiri:current-document");
    return JSON.parse(localStorage.getItem(`chiri:document:${current}`) ?? "null") as unknown;
  });
  // Every save writes its time into the record; the seeded revision was written by main and has none.
  const id = new URL(page.url()).pathname.slice(3);
  expect(document).toEqual({ ...record(id, paragraph, rev), sync: expect.any(String), ...(rev !== revision && { savedAt: expect.any(Number) }) });
}

test.beforeEach(async ({ context, page }) => {
  const provider = (url: URL) => /(^|\.)(anthropic\.com|openrouter\.ai)\.?$/i.test(url.hostname);
  await context.route(provider, route => route.abort());
  context.on("request", request => {
    const url = new URL(request.url());
    if (provider(url)) test.abort(`Unexpected browser request to ${url.hostname}`);
  });
  await page.goto("/");
  await expect(page.getByRole("banner").getByText(copy["demo.badge"], { exact: true })).toBeVisible();
  await saved(page, original, revision);
  await editor(page).getByText(original, { exact: true }).click({ clickCount: 3 });
  await page.getByTestId("ask").click();
});

async function ask(page: Page, instruction: string) {
  const prompt = page.getByTestId("prompt");
  await prompt.fill(instruction);
  await prompt.press("Enter");
}

async function pending(page: Page, paragraph = original, rev = revision) {
  await state(page, "pending");
  await expect(editor(page).getByRole("insertion").first()).toBeVisible();
  await expect(editor(page).getByRole("deletion").first()).toBeVisible();
  expect(await editor(page).evaluate(el => (el as TiptapEditorHTMLElement).editor?.getMarkdown())).toBe(markdown(paragraph));
  await saved(page, paragraph, rev);
}

test("accept saves only the proposed edit; one undo restores the whole draft", async ({ page }) => {
  await ask(page, "Improve");
  await pending(page);
  await page.getByTestId("accept").click();
  await state(page, "idle");
  await saved(page, improved, revision + 1);
  await editor(page).press("ControlOrMeta+z");
  await saved(page, original, revision + 2);
});

test("reject removes the diff without saving a new revision", async ({ page }) => {
  await ask(page, "Improve");
  await pending(page);
  await page.getByTestId("reject").click();
  await state(page, "idle");
  await expect(editor(page).getByRole("insertion")).toHaveCount(0);
  await expect(editor(page).getByText(original, { exact: true })).toBeVisible();
  await saved(page, original, revision);
});

test("a shorter second draft replaces the first proposal on the same paragraph", async ({ page }) => {
  await ask(page, "Improve");
  await pending(page);
  const removedSentence = editor(page).getByRole("deletion").filter({ hasText: "Bring" });
  await expect(removedSentence).toHaveCount(0);
  await page.getByTestId("refine").fill("shorter");
  await page.getByTestId("refine").press("Enter");
  await expect(removedSentence).toBeVisible();
  await pending(page);
  await page.getByTestId("accept").click();
  await saved(page, "We use local maps.", revision + 1);
});

test("regenerate keeps what I typed while the first diff was pending", async ({ page }) => {
  await ask(page, "Improve");
  await pending(page);
  // Click the trailing edge, clear of the earlier double-click in the editor’s 500 ms multi-click window.
  await editor(page).getByRole("paragraph").filter({ hasText: "compass" }).click({ position: { x: await editor(page).evaluate(el => el.clientWidth - 8), y: 8 } });
  await page.keyboard.press("End");
  const addition = " Pack water.";
  await page.keyboard.insertText(addition);
  await state(page, "stale");
  await expect(page.getByTestId("accept")).toBeDisabled();
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await saved(page, original + addition, revision + 1);
  await page.getByTestId("regenerate").click();
  await pending(page, original + addition, revision + 1);
  await page.getByTestId("accept").click();
  await saved(page, improved + addition, revision + 2);
});

test("a temporary failure leaves my draft intact; retry reaches the fake", async ({ page }) => {
  await page.route("/api/suggestions", route => route.fulfill({ status: 429, json: {
    error: { _tag: "GeneratorRateLimited", message: "Rate limited" },
  } }), { times: 1 });
  await ask(page, "Improve");
  await state(page, "failed");
  await expect(page.getByTestId("failure-message")).toHaveText(copy["error.rateLimited"]);
  await saved(page, original, revision);
  await page.getByTestId("retry").click();
  await pending(page);
  await page.getByTestId("accept").click();
  await saved(page, improved, revision + 1);
});

for (const [instruction, message] of [["fail:GeneratorRefused", copy["error.refused"]], ["noop", copy.noChange]] as const) {
  test(`${instruction} explains why there is no edit and preserves the draft`, async ({ page }) => {
    await ask(page, instruction);
    await state(page, "failed");
    await expect(page.getByTestId("failure-message")).toHaveText(message);
    await page.getByTestId("dismiss").click();
    await state(page, "idle");
    await saved(page, original, revision);
  });
}

test("reopening an accepted draft restores its text, identity and revision", async ({ page }) => {
  await ask(page, "Improve");
  await pending(page);
  await page.getByTestId("accept").click();
  await saved(page, improved, revision + 1);
  await page.reload();
  await state(page, "idle");
  await expect(editor(page).getByRole("heading", { name: title })).toBeVisible();
  await expect(editor(page).getByText(improved, { exact: true })).toBeVisible();
  await saved(page, improved, revision + 1);
});
