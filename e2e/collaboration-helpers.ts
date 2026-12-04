import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";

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

// What a writer sees of the writers here. The polite region says who came and left (outside the masthead, which keeps its one
// region for saving); the masthead's line holds the roster: this writer's own entry, a mark for each other writer with room, "+N".
export const presence = (page: Page) => page.getByTestId("presence");
export const line = (page: Page) => page.getByRole("banner").locator("[data-connection]");
export const roster = (page: Page) => page.getByRole("banner").getByRole("list", { name: copy["collab.writers"] });
export const mine = (page: Page) => roster(page).locator("li[data-own] > button");
// A pen for each other writer who has room: their mark in the ink, a button that goes to them.
export const pens = (page: Page) => roster(page).locator("li[data-other]:not([data-overflow]) > button");
export const more = (page: Page) => roster(page).locator("li[data-more]:not([data-overflow]) > button");
export const sentence = (page: Page) => line(page).locator("[data-alone]");
// How each browser prints a writer: a name, or the guest placeholder (numbered when more than one).
export const label = (page: Page) => mine(page).locator("bdi");

// Each change of the connection status, as a screen reader's polite region would hear it.
export async function listen(context: Pick<BrowserContext, "addInitScript">) {
  await context.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    let last = "";
    new MutationObserver(() => {
      const now = document.querySelector('[data-testid="presence"]')?.textContent ?? "";
      if (now !== last) heard.push(last = now);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}
export const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: string[] }).heard.filter(Boolean));
// This browser's writer has chosen a name (kept in storage as the name field does).
export const named = (name: string) => (context: Pick<BrowserContext, "addInitScript">) => context.addInitScript(name => localStorage.setItem("chiri:writer-name", name), name);
