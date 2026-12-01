import { expect, test } from "@playwright/test";

for (const route of ["selection and Ask", "cursor and shortcut"]) {
  test(`a new writer gets a visible demo edit via ${route}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
    const draft = page.getByText(/^We are able to make use of the seed shelf/);
    if (route === "selection and Ask") {
      await draft.dblclick();
      await page.getByRole("button", { name: "Ask", exact: true }).click();
    } else {
      await draft.click();
      await page.keyboard.press("ControlOrMeta+k");
    }
    await page.getByRole("button", { name: "Improve" }).click();
    await expect(page.getByRole("deletion").first()).toBeVisible();
    await expect(page.getByRole("insertion").first()).toBeVisible();
  });
}
