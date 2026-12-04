import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { Effect, Schema } from "effect";
import { SuggestionResponse } from "../src/adapters/inbound/http/contract";
import { applySuggestion } from "../src/domain/document";
import { copy } from "../src/adapters/inbound/editor/copy";
import { SuggestionRequest } from "../src/domain/request";
import { selectText } from "./select-text";

const source = "# Notes\n\nWe utilize very clear words. A second sentence stays.\n\nUnrelated ending.";
async function setup(page: Page, md = source, click = "We utilize very clear words.") {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }), md);
  await editor.getByText(click, { exact: false }).click();
  return editor;
}
const markdown = (editor: Locator) => editor.evaluate(el => {
  const editor = (el as TiptapEditorHTMLElement).editor!;
  return editor.state.doc.content.content.map(node => editor.markdown!.serialize(node.toJSON())).join("\n\n");
});
const prefix = (editor: Locator, text: string) => editor.evaluate((el, insert) => {
  const editor = (el as TiptapEditorHTMLElement).editor!;
  editor.view.dispatch(editor.state.tr.insertText(insert, 1));
}, text);
const state = (editor: Locator, name: string) => expect(editor).toHaveAttribute("data-session-state", name);
const request = (page: Page) => page.waitForRequest(req => req.url().endsWith("/api/suggestions"));

test("a scoped diff overlays byte-identical Markdown; Accept commits exactly the domain result and one undo restores it", async ({ page }) => {
  const editor = await setup(page);
  expect(await markdown(editor)).toBe(source);
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  await selectText(editor.getByText("We utilize very clear words.", { exact: false }), "utilize");
  await page.getByTestId("ask").click();
  await expect(page.getByTestId("prompt")).toBeFocused();
  const req = request(page);
  await page.getByTestId("quick-improve").click();
  const sent = await req;
  const input = Schema.decodeUnknownSync(SuggestionRequest)(sent.postDataJSON());
  const { suggestion } = Schema.decodeUnknownSync(SuggestionResponse)(await (await sent.response())!.json());
  expect(input.markdown).toBe(source);
  expect(input.markdown.slice(input.target.from, input.target.to)).toBe("We utilize very clear words. A second sentence stays.");
  await state(editor, "pending");
  await expect(editor.locator("del").first()).toBeVisible();
  await expect(editor.locator("ins").first()).toBeVisible();
  await expect(editor.getByText(suggestion.rationale)).toBeVisible();
  expect(await markdown(editor)).toBe(source);
  await expect(editor).toHaveAttribute("data-revision", String(input.baseRevision));
  const applied = Effect.runSync(applySuggestion({ id: input.documentId, revision: input.baseRevision, markdown: source }, suggestion));
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(editor).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Enter");
  await state(editor, "idle");
  await expect(editor).toHaveAttribute("data-revision", String(input.baseRevision + 1));
  expect(await markdown(editor)).toBe(applied.markdown);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await markdown(editor)).toBe(source);
  await expect(editor).toHaveAttribute("data-revision", String(input.baseRevision + 2));
});

test("refine sends the previous draft, reject writes nothing, and no change shows the demo rationale", async ({ page }) => {
  const editor = await setup(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(editor, "pending");
  const revision = await editor.getAttribute("data-revision");
  const req = request(page);
  await page.getByTestId("refine").fill("Shorter");
  await page.getByTestId("refine").press("Enter");
  const input = Schema.decodeUnknownSync(SuggestionRequest)((await req).postDataJSON());
  expect(input.history).toEqual([{ instruction: "/improve", replacement: "We use clear words. A second sentence stays." }]);
  expect(String(input.baseRevision)).toBe(revision);
  await state(editor, "pending");
  await page.getByTestId("reject").click();
  await state(editor, "idle");
  expect(await markdown(editor)).toBe(source);
  expect(await editor.getAttribute("data-revision")).toBe(revision);
  await editor.getByText("Unrelated ending.").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(editor, "failed");
  await expect(page.getByTestId("failure-message")).toHaveText("No change suggested.");
  await expect(editor.getByText(/an API key enables real suggestions/)).toBeVisible();
  await expect(editor.getByRole("alert")).toHaveCount(0);
  await page.getByTestId("dismiss").click();
  await state(editor, "idle");
});

for (const failure of ["noop", "fail:GeneratorRefused"]) {
  test(`after ${failure}, rephrasing keeps the mapped target and successful history, not the current caret`, async ({ page }) => {
    const editor = await setup(page);
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    const refine = page.getByTestId("refine");
    await refine.fill(failure);
    const first = request(page);
    await refine.press("Enter");
    const previous = (await first).postDataJSON();
    const field = page.getByRole("combobox", { name: copy["ask.placeholder"] });
    await expect(field).toHaveValue(failure);
    await editor.getByText("Unrelated ending.").click();
    await prefix(editor, "Shift ");
    await field.fill("Shorter");
    const retried = request(page);
    await field.press("Enter");
    const next = (await retried).postDataJSON();
    expect(next).toMatchObject({ instruction: "Shorter", history: previous.history, baseRevision: previous.baseRevision + 1 });
    expect(next.history).toHaveLength(1);
    expect(next.target.from).toBe(previous.target.from + 6);
    expect(next.markdown.slice(next.target.from, next.target.to)).toBe("We utilize very clear words. A second sentence stays.");
    await state(editor, "pending");
  });
}

test("parser-equivalent replacements are information, and formatted replacements match the preview on Accept", async ({ page }) => {
  const editor = await setup(page);
  let equivalent = true;
  await page.route("**/api/suggestions", async route => {
    const response = await route.fetch();
    const { suggestion } = Schema.decodeUnknownSync(SuggestionResponse)(await response.json());
    const replacement = equivalent ? `${suggestion.original}\n` : "A __better__ draft.";
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement } } });
  });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(page.getByTestId("failure-message")).toHaveText(copy.noChange);
  expect(await markdown(editor)).toBe(source);
  equivalent = false;
  await page.getByTestId("retry").click();
  await state(editor, "pending");
  await expect(editor.locator("ins strong")).toHaveText("better");
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  expect(await markdown(editor)).toBe("# Notes\n\nA **better** draft.\n\nUnrelated ending.");
});

test("Accept commits the two previewed lists even when canonical Markdown would reparse as one", async ({ page }) => {
  const editor = await setup(page);
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = Schema.decodeUnknownSync(SuggestionResponse)(await (await route.fetch()).json());
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement: "- Paper\n\n* Pencil" } } });
  });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(editor, "pending");
  await expect(editor.locator("ins ul")).toHaveText(["Paper", "Pencil"]);
  const revision = Number(await editor.getAttribute("data-revision"));
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  await expect(editor.locator(":scope > ul")).toHaveText(["Paper", "Pencil"]);
  expect(await markdown(editor)).toBe("# Notes\n\n- Paper\n\n- Pencil\n\nUnrelated ending.");
  await expect(editor).toHaveAttribute("data-revision", String(revision + 1));
});

test("after a structural accept and reload, requests and the next accept use the stored revision", async ({ page }) => {
  const editor = await setup(page, "# Field notes 📖\n\n> Write down the very important details.\n\n- Paper\n- A pencil", "Write down");
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = Schema.decodeUnknownSync(SuggestionResponse)(await (await route.fetch()).json());
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement: "- Note the very important details." } } });
  }, { times: 1 });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await page.getByTestId("accept").click();
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const accepted = "# Field notes 📖\n\n- Note the very important details.\n- Paper\n- A pencil";
  const record = () => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!));
  const before = await record();
  expect(before.markdown).toBe(accepted);
  expect(await markdown(editor)).toBe(accepted);
  await expect(editor.locator(":scope > ul")).toHaveCount(1);
  await page.reload();
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const reopened = await markdown(editor);
  expect(reopened).toBe(accepted);
  await expect(editor.locator(":scope > ul")).toHaveCount(1);
  expect(await record()).toEqual(before);
  await expect(editor).toHaveAttribute("data-revision", String(before.revision));
  await editor.getByText("Paper", { exact: true }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("prompt").fill("fail:GeneratorRateLimited");
  await page.getByTestId("prompt").press("Enter");
  await state(editor, "failed");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("retry")).toBeFocused();
  expect(await markdown(editor)).toBe(reopened);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+k");
  const sent = request(page);
  await page.getByTestId("quick-improve").click();
  const input = Schema.decodeUnknownSync(SuggestionRequest)((await sent).postDataJSON());
  const stored = () => page.evaluate(id => JSON.parse(localStorage.getItem(`chiri:document:${id}`)!), input.documentId);
  expect(await stored()).toMatchObject({ markdown: input.markdown, revision: input.baseRevision });
  await page.getByTestId("accept").click();
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  expect(await stored()).toMatchObject({ markdown: await markdown(editor), revision: input.baseRevision + 1 });
});

test("a generating rule stays marked when the caret leaves it", async ({ page }) => {
  const editor = await setup(page, "Before the break.\n\n---\n\nAfter the break.", "Before the break.");
  await editor.evaluate(el => {
    const editor = (el as TiptapEditorHTMLElement).editor!;
    editor.commands.setNodeSelection(editor.state.doc.firstChild!.nodeSize);
  });
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await hold; await route.abort(); });
  try {
    await page.keyboard.press("ControlOrMeta+k");
    const sent = request(page);
    await page.getByTestId("quick-improve").click();
    const input = Schema.decodeUnknownSync(SuggestionRequest)((await sent).postDataJSON());
    expect(input.markdown.slice(input.target.from, input.target.to)).toBe("---");
    await editor.getByText("After the break.").click();
    await state(editor, "generating");
    await expect(editor.locator("mark > hr")).toBeVisible();
    await expect(editor.locator("p mark")).toHaveCount(0);
    await page.getByTestId("cancel").click();
    await state(editor, "idle");
    await expect(editor.locator("mark")).toHaveCount(0);
  } finally { release(); }
});

test("Shift+Tab returns to a caret even when the document only holds a rule", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.setContent("---", { contentType: "markdown" }));
  await editor.locator("hr").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(editor).toBeFocused();
  await expect(editor.locator(".ProseMirror-gapcursor")).toHaveCSS("display", "block");
  await page.keyboard.press("Backspace");
  expect(await markdown(editor)).toBe("---");
  await state(editor, "prompting");
});

test("edits while prompting, in flight and pending use mapped blocks, never the old offsets or revision", async ({ page }) => {
  const editor = await setup(page);
  await page.keyboard.press("ControlOrMeta+k");
  await prefix(editor, "Longer ");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await hold; await route.continue(); }, { times: 1 });
  const first = request(page);
  await page.getByTestId("quick-improve").click();
  const sent = Schema.decodeUnknownSync(SuggestionRequest)((await first).postDataJSON());
  const original = "We utilize very clear words. A second sentence stays.";
  expect(sent.markdown).toBe(source.replace("# Notes", "# Longer Notes"));
  expect(sent.markdown.slice(sent.target.from, sent.target.to)).toBe(original);
  await state(editor, "generating");
  await expect(editor.locator("mark").first()).toBeVisible();
  await prefix(editor, "Again ");
  release();
  await state(editor, "pending");
  await expect(page.getByTestId("accept")).toBeEnabled();
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  const refined = request(page);
  await page.getByTestId("refine").fill("Shorter");
  await page.getByTestId("refine").press("Enter");
  const next = Schema.decodeUnknownSync(SuggestionRequest)((await refined).postDataJSON());
  expect(next.target.from).toBe(sent.target.from + "Again ".length);
  expect(next.markdown.slice(next.target.from, next.target.to)).toBe(original);
  expect(next.baseRevision).toBe(sent.baseRevision + 1);
  await state(editor, "pending");
  await prefix(editor, "Third ");
  await expect(editor).toHaveAttribute("data-save-state", "saving");
  await state(editor, "pending");
  await editor.evaluate(el => {
    const editor = (el as TiptapEditorHTMLElement).editor!, doc = editor.state.doc;
    const start = doc.firstChild!.nodeSize;
    editor.view.dispatch(editor.state.tr.delete(start, start + doc.child(1).nodeSize));
  });
  await state(editor, "idle");
  await expect(page.getByText(copy["stale.gone"])).toBeVisible();
  await expect(page.getByTestId("regenerate")).toHaveCount(0);
  await prefix(editor, "Fresh ");
  await expect(page.getByText(copy["stale.gone"])).toHaveCount(0);
});

test("retry after an edit sends current text and revision; every fake failure is actionable", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const editor = await setup(page);
  for (const [tag, message] of [
    ["GeneratorRateLimited", copy["error.rateLimited"]], ["GeneratorUnavailable", copy["error.unavailable"]],
    ["GeneratorRefused", copy["error.refused"]], ["InvalidGeneratorOutput", copy["error.invalidOutput"]],
    ["GeneratorMisconfigured", copy["error.misconfigured"]], ["noop", copy.noChange],
  ]) {
    await page.keyboard.press("ControlOrMeta+k");
    const field = page.getByTestId("prompt");
    await field.fill(tag === "noop" ? tag : `fail:${tag}`);
    const first = request(page);
    await field.press("Enter");
    const sent = Schema.decodeUnknownSync(SuggestionRequest)((await first).postDataJSON());
    await state(editor, "failed");
    await expect(page.getByTestId("failure-message")).toHaveText(message!);
    await expect(page.getByRole("combobox", { name: copy["ask.placeholder"] })).toHaveValue(tag === "noop" ? tag : `fail:${tag}`);
    if (tag === "GeneratorMisconfigured") {
      await expect(page.getByTestId("retry")).toHaveCount(0);
      await expect(page.getByTestId("dismiss")).toBeInViewport({ ratio: 1 });
    }
    else await expect(page.getByTestId("retry")).toBeEnabled();
    if (tag === "GeneratorRateLimited") {
      await prefix(editor, "Shift ");
      const retry = request(page);
      await page.getByTestId("retry").click();
      const next = Schema.decodeUnknownSync(SuggestionRequest)((await retry).postDataJSON());
      expect(next.target.from).toBe(sent.target.from + "Shift ".length);
      expect(next.markdown.slice(next.target.from, next.target.to)).toBe(sent.markdown.slice(sent.target.from, sent.target.to));
      expect(next.baseRevision).toBe(sent.baseRevision + 1);
      await state(editor, "failed");
    }
    await page.getByTestId("dismiss").press("Escape");
    await state(editor, "idle");
  }
});
