import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";

export const editor = (page: Page) => page.getByTestId("editor");
export const connected = (page: Page) => expect(editor(page)).toHaveAttribute("data-collab", "connected");
export const original = "we utilize maps.\n\nother words.";
export async function seed(context: Pick<BrowserContext, "addInitScript">, id: string, markdown = original) {
  await context.addInitScript(({ id, markdown }) => {
    const key = `chiri:document:${id}`;
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ id, markdown, revision: 0 }));
  }, { id, markdown });
}
export async function enter(page: Page) {
  if (!await editor(page).evaluate(el => el === document.activeElement)) await page.keyboard.press("Tab");
  await expect(editor(page)).toBeFocused();
}
export async function ask(page: Page) {
  await page.keyboard.press("Control+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveAttribute("data-session-state", "pending");
}

export async function pair(a: Page, guest: BrowserContext, baseURL: string | undefined, markdown = original) {
  const id = randomUUID(), url = `${baseURL}/d/${id}`;
  await seed(a.context(), id, markdown);
  await a.goto(url); await connected(a); await enter(a);
  const b = await guest.newPage(); await b.goto(url); await connected(b); await expect(editor(b)).toBeFocused();
  return { a, b };
}

// B types steadily; `typing` tells whether it is still at it.
export function steadily(b: Page, words: string) {
  let typing = true;
  const done = b.keyboard.type(words, { delay: 80 }).finally(() => { typing = false; });
  return { done, typing: () => typing };
}
export const marks = (page: Page) => editor(page).locator("del, ins").evaluateAll(nodes => nodes.map(node =>
  [node.tagName, node.textContent, node.closest("[data-testid=editor] > *")?.textContent]));
export const asked = (page: Page) => {
  const sent: { instruction: string; markdown: string; target: { from: number; to: number }; history: unknown[] }[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.postDataJSON()); });
  return sent;
};
