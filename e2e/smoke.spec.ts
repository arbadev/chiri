import { expect, test } from "@playwright/test";

test("the writing surface loads without browser errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  const response = await page.goto("/");
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole("banner").getByText("Chiri", { exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("heading")).toHaveCount(0);
  await expect(page.getByRole("main")).toBeVisible();
  expect(errors).toEqual([]);
});
