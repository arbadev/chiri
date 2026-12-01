import { expect, test, type Page } from "@playwright/test";
import { MAX_INSTRUCTION_LENGTH } from "../src/domain/limits";

async function openDocument(page: Page, markdown: string) {
  await page.addInitScript(markdown => {
    if (localStorage.getItem("chiri:current-document")) return;
    const id = crypto.randomUUID();
    localStorage.setItem("chiri:current-document", id);
    localStorage.setItem(`chiri:document:${id}`, JSON.stringify({ id, revision: 0, markdown }));
  }, markdown);
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

test("Ask floats only for a selection; the shortcut also works at the cursor", async ({ page }) => {
  const editor = await openDocument(page, "# Notes\n\nWe utilize clear words.");
  const ask = page.getByTestId("ask"), prompt = page.getByTestId("prompt");
  await editor.getByText("Notes").dblclick();
  await expect(ask).toBeVisible();
  await editor.press("ArrowRight");
  await expect(ask).toBeHidden();
  await editor.getByText("Notes").dblclick();
  await editor.press("ControlOrMeta+k");
  await expect(prompt).toBeFocused();
  await prompt.press("Escape");
  await editor.getByText("We utilize clear words.").click();
  await expect(ask).toBeHidden();
  await editor.press("ControlOrMeta+k");
  await expect(prompt).toBeFocused();
  const limit = "x".repeat(MAX_INSTRUCTION_LENGTH);
  await prompt.fill(limit + "x");
  await expect(prompt).toHaveValue(limit);
  await page.getByTestId("quick-improve").click();
  const refine = page.getByTestId("refine");
  await refine.fill(limit + "x");
  await expect(refine).toHaveValue(limit);
});

for (const action of ["type", "paste"] as const) {
  test(`${action}: save only intentional links, including existing and explicit Markdown links`, async ({ page }) => {
    const existing = "[Read me](https://example.com/docs)";
    const text = " writing here.In order. Keep www.école.fr and mailto:local plain. See http://one.com https://two.com ftp://three.com www.four.com a@five.com and [notes](https://six.com) today.";
    const editor = await openDocument(page, `${existing}\n\nStart${text}\n\nStart`);
    const links = editor.locator("a");
    const parsed = ["http://one.com", "https://two.com", "ftp://three.com", "www.four.com", "a@five.com", "notes"];
    await expect(links).toHaveText(["Read me", ...parsed]);
    await expect(editor.getByRole("link", { name: "Read me" })).toHaveAttribute("href", "https://example.com/docs");
    await editor.getByText("Start", { exact: true }).click();
    await editor.press("End");
    if (action === "type") await editor.pressSequentially(text);
    else await editor.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
    }, text);
    const canonical = "Start writing here.In order. Keep www.école.fr and mailto:local plain. See [http://one.com](http://one.com) [https://two.com](https://two.com) [ftp://three.com](ftp://three.com) [www.four.com](http://www.four.com) [a@five.com](mailto:a@five.com) and [notes](https://six.com) today.";
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!));
    await expect(links).toHaveText(["Read me", ...parsed, ...parsed]);
    await expect.poll(stored).toMatchObject({ markdown: `${existing}\n\n${canonical}\n\n${canonical}` });
    const before = await stored();
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(links).toHaveText(["Read me", ...parsed, ...parsed]);
    expect(await stored()).toEqual(before);
  });
}
