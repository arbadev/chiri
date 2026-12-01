import { expect, test } from "@playwright/test";
import { selectText } from "./select-text";

for (const route of ["selection and Ask", "cursor and shortcut"]) {
  test(`a new writer can improve, refine twice, accept and undo via ${route}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
    const editor = page.getByTestId("editor");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    const revision = Number(await editor.getAttribute("data-revision"));
    const paragraph = editor.getByRole("paragraph").filter({ hasText: "seed shelf" });
    const original = await paragraph.innerText();
    const preview = () => paragraph.evaluate(p => {
      const copy = p.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("del").forEach(deletion => deletion.remove());
      return copy.textContent!;
    });
    const selected = route === "selection and Ask";
    if (selected) {
      await selectText(paragraph, "A number of");
      await page.getByRole("button", { name: "Ask AI", exact: true }).click();
    } else {
      await paragraph.click();
      await page.keyboard.press("ControlOrMeta+k");
    }
    await page.getByRole("button", { name: "Improve" }).click();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await expect(paragraph.getByRole("deletion").first()).toBeVisible();
    await expect(paragraph.getByRole("insertion").filter({ hasText: "Several" })).toBeVisible();
    const improved = await preview();
    if (selected) expect(improved).toBe(original.replace("A number of", "Several"));

    const refine = page.getByTestId("refine");
    await refine.fill("shorter");
    await refine.press("Enter");
    await expect.poll(preview).not.toContain("small paper bags");
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    const shortened = await preview();
    expect(shortened.length).toBeLessThan(improved.length);
    if (selected) await expect(paragraph.getByRole("deletion")).toHaveText(["A number of", "in small paper bags"]);

    await refine.fill("more formal");
    await refine.press("Enter");
    await expect.poll(preview).toContain(selected ? "neighbors have contributed" : "adjacent to the kitchen door");
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    const formal = await preview();
    expect(formal).not.toBe(shortened);
    await expect(editor).toHaveAttribute("data-revision", String(revision));
    await page.getByTestId("accept").click();
    await expect(editor).toHaveAttribute("data-session-state", "idle");
    await expect(paragraph).toHaveText(formal);
    await expect(editor).toHaveAttribute("data-revision", String(revision + 1));
    await editor.press("ControlOrMeta+z");
    await expect(paragraph).toHaveText(original);
    await expect(editor).toHaveAttribute("data-revision", String(revision + 2));
  });
}
