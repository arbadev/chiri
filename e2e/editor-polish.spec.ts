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
    const editor = await openDocument(page, `${existing}\n\nStart`);
    await expect(editor.getByRole("link", { name: "Read me" })).toHaveAttribute("href", "https://example.com/docs");
    await editor.getByText("Start").click();
    await editor.press("End");
    const text = " writing here.In order to see http://one.com https://two.com mailto:a@three.com www.four.com and [notes](https://five.com) today.";
    if (action === "type") await editor.pressSequentially(text);
    else await editor.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
    }, text);
    const expected = `${existing}\n\nStart writing here.In order to see [http://one.com](http://one.com) [https://two.com](https://two.com) [mailto:a@three.com](mailto:a@three.com) [www.four.com](http://www.four.com) and [notes](https://five.com) today.`;
    await expect.poll(() => page.evaluate(() => {
      const id = localStorage.getItem("chiri:current-document");
      return JSON.parse(localStorage.getItem(`chiri:document:${id}`)!).markdown;
    })).toBe(expected);
    await page.reload();
    await expect(editor.getByRole("link", { name: "notes", exact: true })).toHaveAttribute("href", "https://five.com");
  });
}
