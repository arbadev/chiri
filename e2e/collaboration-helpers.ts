import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";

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

// B's ordinary save succeeds; only the live edit that would have warned A is withheld.
export async function storedPassageWins(a: Page, b: Page, url: string, read: () => Promise<{ markdown: string; revision: number; sync: string }>) {
  await a.goto(url); await connected(a); await enter(a); await ask(a);
  await b.goto(url); await connected(b); await enter(b);
  await b.route("**/api/collaboration/**", route => route.request().method() === "POST" && route.request().postDataJSON().type === "update"
    ? route.fulfill({ json: { ok: true } }) : route.continue());
  await b.keyboard.press("Home");
  for (let i = 0; i < 3; i++) await b.keyboard.press("ArrowRight");
  for (let i = 0; i < 7; i++) await b.keyboard.press("Shift+ArrowRight");
  expect(await b.evaluate(() => getSelection()?.toString())).toBe("utilize");
  await b.keyboard.type("avoid");
  await expect.poll(async () => (await read()).markdown).toBe(original.replace("utilize", "avoid"));
  const winner = await read();
  const passage = () => editor(a).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.doc.firstChild!.textContent);
  expect(await passage()).toBe("we utilize maps.");
  await expect(editor(a)).toHaveAttribute("data-session-state", "pending");
  await a.keyboard.press("Control+Enter");
  await expect(editor(a)).not.toHaveAttribute("data-session-state", "pending");
  await expect(editor(a)).toHaveAttribute("data-save-state", "saved");
  expect(await read()).toEqual(winner);
  expect(await passage()).toBe("we avoid maps.");
  await expect(editor(a)).toHaveAttribute("data-session-state", "stale");
  await a.keyboard.press("Control+Enter");
  await expect(a.getByTestId("accept")).toBeDisabled();
  await expect(a.getByTestId("regenerate")).toBeEnabled();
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
