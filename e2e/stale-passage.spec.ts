import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { Effect, Schema } from "effect";
import { SuggestionResponse } from "../src/adapters/inbound/http/contract";
import { copy } from "../src/adapters/inbound/editor/copy";
import { applySuggestion, carrySuggestion } from "../src/domain/document";
import { Document, Revision } from "../src/domain/model";
import { SuggestionRequest } from "../src/domain/request";
import { selectText } from "./select-text";

const passage = "We utilize very clear words. A second sentence stays.";
const source = `# Notes\n\nFirst paragraph above.\n\n${passage}\n\nUnrelated ending.`;
const above = "First paragraph above.";

const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!) as unknown)
  .then(Schema.decodeUnknownSync(Document));
const state = (editor: Locator, name: string) => expect(editor).toHaveAttribute("data-session-state", name);
const requested = (page: Page) => page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
const decode = (body: unknown) => Schema.decodeUnknownSync(SuggestionRequest)(body);
// Each mark with the top-level block it sits in: equal fingerprints mean the same words in the same passage.
const marks = (editor: Locator) => editor.locator("del, ins").evaluateAll(nodes => nodes.map(node =>
  [node.tagName, node.textContent, node.closest("[data-testid=editor] > *")?.textContent]));
const caret = (editor: Locator, text: string, offset = 0) => editor.evaluate((el, { text, offset }) => {
  const tiptap = (el as TiptapEditorHTMLElement).editor!;
  let at = -1;
  tiptap.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isTextblock && node.textContent.includes(text)) at = pos + 1 + node.textContent.indexOf(text) + offset;
    return at < 0;
  });
  tiptap.commands.setTextSelection(at);
  tiptap.view.focus();
}, { text, offset });
const paste = (editor: Locator, text: string) => editor.evaluate((el, text) => {
  const data = new DataTransfer();
  data.setData("text/plain", text);
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, text);
const markdown = (editor: Locator) => editor.evaluate(el => {
  const tiptap = (el as TiptapEditorHTMLElement).editor!;
  return tiptap.state.doc.content.content.map(node => tiptap.markdown!.serialize(node.toJSON())).join("\n\n");
});

async function setup(page: Page, md = source) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }), md);
  await expect.poll(async () => (await stored(page)).markdown).toBe(md);
  return editor;
}

async function hold(page: Page) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  return release;
}

async function improve(page: Page, editor: Locator) {
  await editor.getByText(passage).click();
  await page.keyboard.press("ControlOrMeta+k");
  const sent = requested(page);
  await page.getByTestId("quick-improve").click();
  return sent;
}

const suggestionOf = async (sent: ReturnType<typeof requested>) =>
  Schema.decodeUnknownSync(SuggestionResponse)(await (await (await sent).response())!.json()).suggestion;

async function outOfDate(page: Page, editor: Locator) {
  await state(editor, "stale");
  await expect(page.getByTestId("accept")).toBeDisabled();
  await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.notice"]);
  await expect(page.getByTestId("regenerate")).toBeVisible();
  await expect(page.getByTestId("dismiss")).toBeVisible();
}

test("typing in another block keeps a pending suggestion; Accept applies the preview on top and one undo takes back only that", async ({ page }) => {
  const editor = await setup(page);
  const suggestion = await suggestionOf(improve(page, editor));
  await state(editor, "pending");
  const before = await marks(editor), base = await stored(page);
  await editor.getByText("Unrelated ending.").click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" Thanks.");
  const typed = { ...base, markdown: source.replace("Unrelated ending.", "Unrelated ending. Thanks."), revision: Revision.make(base.revision + 1) };
  await expect.poll(() => stored(page)).toEqual(typed);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await state(editor, "pending");
  expect(await marks(editor)).toEqual(before);
  await expect(page.getByTestId("accept")).toBeEnabled();
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  await expect(editor.getByText(suggestion.rationale)).toBeVisible();
  const from = typed.markdown.indexOf(passage);
  const accepted = Effect.runSync(Effect.flatMap(carrySuggestion(suggestion, typed, { from, to: from + passage.length }), carried => applySuggestion(typed, carried)));
  expect(accepted.markdown).toBe(typed.markdown.replace(passage, suggestion.replacement));
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  await expect(editor.getByText(suggestion.replacement, { exact: true })).toBeVisible();
  await expect.poll(() => stored(page)).toEqual(accepted);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => stored(page)).toEqual({ ...typed, revision: accepted.revision + 1 });
});

test("a request on an empty line marks that line while working; Cancel leaves it and the record alone", async ({ page }) => {
  const editor = await setup(page, "Before\n\n\n\nAfter"), record = await stored(page), release = await hold(page);
  try {
    await editor.locator(":scope > p").nth(1).click();
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("prompt").fill("Label the jars");
    const sent = requested(page);
    await page.getByTestId("prompt").press("Enter");
    expect(decode((await sent).postDataJSON()).target).toEqual({ from: 8, to: 8, emptyLine: true });
    await state(editor, "generating");
    await expect(editor.locator("mark > p")).toHaveText("");
    await expect(page.getByRole("group", { name: copy["suggestion.group"] })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor.locator("mark > p")).toHaveText("");
    await page.getByTestId("cancel").click();
    await state(editor, "idle");
    await expect(editor).toBeFocused();
    expect(await stored(page)).toEqual(record);
  } finally { release(); }
});

test("a real click on an unmarked empty paragraph puts typed words on that line", async ({ page }) => {
  const editor = await setup(page, "Before\n\n\n\nAfter"), line = editor.locator(":scope > p").nth(1);
  const box = (await line.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await line.evaluate(p => p.contains(getSelection()?.anchorNode ?? null))).toBe(true);
  await page.keyboard.insertText("Mine.");
  await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\nMine.\n\nAfter");
});

test("typing one's own text on the empty line closes its unsent idea instead of switching to an edit", async ({ page }) => {
  const editor = await setup(page, "Before\n\n\n\nAfter"), sent: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.url()); });
  await editor.locator(":scope > p").nth(1).click();
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("prompt").fill("Draft a label");
  const marked = editor.locator("mark > p"), box = (await marked.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await marked.evaluate(p => p.contains(getSelection()?.anchorNode ?? null))).toBe(true);
  await page.keyboard.insertText("Mine.");
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\nMine.\n\nAfter");
  expect(sent).toEqual([]);
});

test("writing above a marker-backed empty line carries its insertion; filling that line makes it stale, deleting it closes it", async ({ page }) => {
  const editor = await setup(page, "Before\n\n\n\n&nbsp;\n\nAfter"), blank = editor.locator(":scope > p").nth(2);
  await blank.click();
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("prompt").fill("Label the jars");
  await page.getByTestId("prompt").press("Enter");
  await state(editor, "pending");
  await editor.locator(":scope > p").nth(1).click();
  await page.keyboard.insertText("Mine");
  await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\nMine\n\n\n\nAfter");
  await state(editor, "pending");
  await expect(editor.locator(":scope > p:nth-child(2) + ins")).toHaveText("Demo: Label the jars");
  await blank.click();
  await page.keyboard.insertText("X");
  await outOfDate(page, editor);
  await page.keyboard.press("Backspace");
  await outOfDate(page, editor);
  await page.keyboard.press("Backspace");
  await state(editor, "idle");
  await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
  await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\nMine\n\nAfter");
});

test("retrying a failed refinement of an empty line retains its draft after a neighbouring marker changes", async ({ page }) => {
  const editor = await setup(page, "Before\n\n\n\n&nbsp;\n\nAfter");
  await editor.locator(":scope > p").nth(2).click();
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("prompt").fill("Label the seed jars");
  await page.getByTestId("prompt").press("Enter");
  await state(editor, "pending");
  await page.route("**/api/suggestions", route => route.fulfill({ status: 503, body: "" }), { times: 1 });
  await page.getByTestId("refine").fill("shorter");
  await page.getByTestId("refine").press("Enter");
  await state(editor, "failed");
  await editor.locator(":scope > p").nth(1).click();
  await page.keyboard.insertText("Mine");
  await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\nMine\n\n\n\nAfter");
  const sent = requested(page);
  await page.getByTestId("retry").click();
  const { history, target } = decode((await sent).postDataJSON());
  expect(history).toEqual([{ instruction: "Label the seed jars", replacement: "Demo: Label the seed jars" }]);
  expect(target).toEqual({ from: 14, to: 14, emptyLine: true });
  await state(editor, "pending");
  await expect(editor.locator("ins")).toHaveText("Demo: Label the");
});

test("retrying a failed writing idea on newly typed words uses the edit's passage-gone rule", async ({ page }) => {
  const editor = await setup(page, "Before\n\n\n\nAfter"), passage = editor.locator(":scope > p").nth(1);
  await page.route("**/api/suggestions", route => route.fulfill({ status: 503, body: "" }), { times: 1 });
  await passage.click();
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("prompt").fill("Label the jars");
  await page.getByTestId("prompt").press("Enter");
  await state(editor, "failed");
  await expect(page.getByRole("combobox", { name: copy["ask.rephrase"] })).toHaveValue("Label the jars");
  const box = (await passage.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await passage.evaluate(p => p.contains(getSelection()?.anchorNode ?? null))).toBe(true);
  await page.keyboard.insertText("X");
  await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\nX\n\nAfter");
  const release = await hold(page), sent = requested(page);
  try {
    await page.getByTestId("retry").click();
    expect(decode((await sent).postDataJSON()).target).toEqual({ from: 8, to: 9 });
    await state(editor, "generating");
    await page.keyboard.press("Shift+Tab");
    await expect(editor).toBeFocused();
    expect(await editor.evaluate(el => { const s = (el as TiptapEditorHTMLElement).editor!.state.selection.$head; return [s.parent.textContent, s.parentOffset]; })).toEqual(["X", 1]);
    await page.keyboard.press("Backspace");
    await expect.poll(async () => (await stored(page)).markdown).toBe("Before\n\n\n\nAfter");
    await state(editor, "idle");
    await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
  } finally { release(); }
});

for (const inFlight of [true, false]) for (const limit of ["canonical", "raw"]) {
  test(`typing elsewhere that consumes the last unit of ${limit} insertion room makes a ${inFlight ? "generating" : "pending"} draft out of date`, async ({ page }) => {
    // Two ordered lists gain a separator; filling the first of two blanks removes the next one's storage marker.
    const suffix = limit === "canonical" ? "\n\nNote.\n\n1. Intro\n\n" : "\n\nNote.\n\nBefore\n\n\n\n&nbsp;\n\nAfter";
    const replacement = "1. " + "x".repeat(19_997), extra = limit === "canonical" ? "[//]: #\n\n".length : 0;
    const source = "p".repeat(100_000 - replacement.length - extra - suffix.length) + suffix;
    const editor = await setup(page, source);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/suggestions", async route => {
      const { suggestion } = await (await route.fetch()).json();
      await held;
      await route.fulfill({ json: { suggestion: { ...suggestion, replacement } } });
    }, { times: 1 });
    try {
      await editor.locator(":scope > p").filter({ hasText: /^$/ }).first().click();
      await editor.press("ControlOrMeta+k");
      await page.getByTestId("prompt").fill("An ordered list");
      await page.getByTestId("prompt").press("Enter");
      await state(editor, "generating");
      if (!inFlight) { release(); await state(editor, "pending"); }
      await editor.getByText("Note.", { exact: true }).click();
      await page.keyboard.press("End");
      await page.keyboard.insertText("X");
      release();
      await outOfDate(page, editor);
      await expect.poll(async () => (await stored(page)).markdown).toBe(source.replace("Note.", "Note.X"));
    } finally { release(); }
  });
}

test("typing in another block while the co-author works still lands the reply as pending", async ({ page }) => {
  const editor = await setup(page);
  const release = await hold(page), sent = improve(page, editor);
  await state(editor, "generating");
  await caret(editor, above, above.length);
  await page.keyboard.insertText(" More.");
  const typed = source.replace(above, `${above} More.`);
  await expect.poll(async () => (await stored(page)).markdown).toBe(typed);
  release();
  const suggestion = await suggestionOf(sent);
  await state(editor, "pending");
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  for (const [, , block] of await marks(editor)) expect(block).toContain("clear words");
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).markdown).toBe(typed.replace(passage, suggestion.replacement));
});

for (const [name, edit] of [
  ["typing inside it", async (page: Page, editor: Locator) => { await caret(editor, "clear words"); await page.keyboard.insertText("plain "); }],
  ["joining it to the paragraph above", async (page: Page, editor: Locator) => { await caret(editor, passage); await page.keyboard.press("Backspace"); }],
  ["joining the paragraph below to it", async (page: Page, editor: Locator) => { await caret(editor, "Unrelated ending."); await page.keyboard.press("Backspace"); }],
  ["splitting it", async (page: Page, editor: Locator) => { await caret(editor, "A second"); await page.keyboard.press("Enter"); }],
] as const) {
  test(`${name} makes a pending suggestion out of date`, async ({ page }) => {
    const editor = await setup(page);
    await improve(page, editor);
    await state(editor, "pending");
    await edit(page, editor);
    await outOfDate(page, editor);
  });

  test(`${name} while the co-author works lands the reply out of date`, async ({ page }) => {
    const editor = await setup(page);
    const release = await hold(page), sent = improve(page, editor);
    await state(editor, "generating");
    await edit(page, editor);
    release();
    await sent;
    await outOfDate(page, editor);
  });
}

test("a new bullet list two blocks above flips the passage's list marker, so its suggestion goes out of date at once", async ({ page }) => {
  const editor = await setup(page, "Intro.\n\n- one\n\n* two\n\nEnd.");
  await page.route("**/api/suggestions", route => {
    const { documentId, baseRevision, markdown, target, instruction, history } = decode(route.request().postDataJSON());
    return route.fulfill({ json: { suggestion: { id: "bullets", documentId, baseRevision, target, original: markdown.slice(target.from, target.to),
      replacement: "* three", rationale: "Renames the item.", instruction, history } } });
  }, { times: 1 });
  await caret(editor, "two");
  await page.keyboard.press("ControlOrMeta+k");
  const sent = requested(page);
  await page.getByTestId("quick-improve").click();
  const request = decode((await sent).postDataJSON());
  expect(request.markdown.slice(request.target.from, request.target.to)).toBe("* two");
  await state(editor, "pending");
  await caret(editor, "Intro.");
  await page.keyboard.type("- ");
  await outOfDate(page, editor);
  await expect.poll(async () => (await stored(page)).markdown).toBe("- Intro.\n\n* one\n\n- two\n\nEnd.");
});

test("a double Accept while an edit elsewhere is still saving applies the suggestion once", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const last = `# Notes\n\n${above}\n\n${passage}`;
  const editor = await setup(page, last);
  const suggestion = await suggestionOf(improve(page, editor));
  await state(editor, "pending");
  const base = await stored(page);
  // Hold the draft's storage lock, so the edit is still saving when both clicks land.
  await page.evaluate(key => {
    void navigator.locks.request(key, () => new Promise<void>(resolve => window.addEventListener("release-save", () => resolve(), { once: true })));
  }, `chiri:document:${base.id}`);
  await caret(editor, above, above.length);
  await page.keyboard.insertText(" More.");
  await page.getByTestId("accept").dblclick();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.evaluate(() => window.dispatchEvent(new Event("release-save")));
  await state(editor, "idle");
  const accepted = last.replace(above, `${above} More.`).replace(passage, suggestion.replacement);
  await expect.poll(() => stored(page)).toEqual({ ...base, markdown: accepted, revision: base.revision + 2 });
  expect(await markdown(editor)).toBe(accepted);
  expect(errors).toEqual([]);
});

test("typing just above a pending passage renders at most the passage, never the document", async ({ page }) => {
  const editor = await setup(page);
  await improve(page, editor);
  await state(editor, "pending");
  const renders = await editor.evaluate((el, above) => {
    const tiptap = (el as TiptapEditorHTMLElement).editor!, manager = tiptap.markdown!;
    const render = manager.renderNodeToMarkdown;
    let calls = 0, end = -1;
    tiptap.state.doc.forEach((node, pos) => { if (node.textContent === above) end = pos + node.nodeSize - 1; });
    manager.renderNodeToMarkdown = function (...args) { calls++; return render.apply(this, args); };
    try { tiptap.view.dispatch(tiptap.state.tr.insertText(" More.", end)); } finally { manager.renderNodeToMarkdown = render; }
    return calls;
  }, above);
  // The lone-target check may render the passage itself; the document waits for the next save.
  expect(renders).toBeLessThanOrEqual(1);
  await state(editor, "pending");
});

for (const outOfDateFirst of [false, true]) {
  test(`deleting a ${outOfDateFirst ? "stale" : "pending"} passage closes the suggestion with the notice`, async ({ page }) => {
    const editor = await setup(page);
    await improve(page, editor);
    await state(editor, "pending");
    if (outOfDateFirst) {
      await caret(editor, "clear words");
      await page.keyboard.insertText("plain ");
      await state(editor, "stale");
    }
    await editor.evaluate(el => {
      const tiptap = (el as TiptapEditorHTMLElement).editor!;
      tiptap.state.doc.forEach((node, pos) => {
        if (node.textContent.endsWith("A second sentence stays.")) tiptap.commands.setTextSelection({ from: pos + 1, to: pos + node.nodeSize - 1 });
      });
      tiptap.view.focus();
    });
    await page.keyboard.press("Backspace");
    await state(editor, "idle");
    await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
    await expect(page.getByTestId("regenerate")).toHaveCount(0);
  });
}

test("typing and pasting above a pending passage, then undoing both, keep its marks on its words and Accept on its text", async ({ page }) => {
  const editor = await setup(page);
  const suggestion = await suggestionOf(improve(page, editor));
  await state(editor, "pending");
  const before = await marks(editor);
  await caret(editor, above, above.length);
  await page.keyboard.insertText(" More.");
  await paste(editor, "Pasted one.\n\nPasted two.");
  await expect.poll(() => markdown(editor)).toBe(source.replace(above, `${above} More.\n\nPasted one.\n\nPasted two.`));
  await state(editor, "pending");
  expect(await marks(editor)).toEqual(before);
  for (let undo = 0; undo < 3 && await markdown(editor) !== source; undo++) await page.keyboard.press("ControlOrMeta+z");
  expect(await markdown(editor)).toBe(source);
  await state(editor, "pending");
  expect(await marks(editor)).toEqual(before);
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).markdown).toBe(source.replace(passage, suggestion.replacement));
});

test("a block proposed at the start of a passage stays with it when paragraphs are pasted just above", async ({ page }) => {
  const editor = await setup(page);
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = Schema.decodeUnknownSync(SuggestionResponse)(await (await route.fetch()).json());
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement: `Added first.\n\n${suggestion.original}` } } });
  }, { times: 1 });
  await improve(page, editor);
  await state(editor, "pending");
  await expect(editor.locator("ins")).toHaveText(["Added first."]);
  await caret(editor, above, above.length);
  await paste(editor, "Pasted one.\n\nPasted two.");
  await state(editor, "pending");
  const blocks = () => editor.locator(":scope > *").evaluateAll(nodes => nodes.map(node => node.textContent));
  expect((await blocks()).slice(1, 6)).toEqual([above, "Pasted one.", "Pasted two.", "Added first.", passage]);
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).markdown).toBe(source.replace(above, `${above}\n\nPasted one.\n\nPasted two.\n\nAdded first.`));
});

test("a proposal that continues the list above renumbers its preview when the writer adds an item there", async ({ page }) => {
  const editor = await setup(page, "1. a\n2. b\n3. c\n\nFourth thing.");
  await page.route("**/api/suggestions", route => {
    const { documentId, baseRevision, markdown, target, instruction, history } = decode(route.request().postDataJSON());
    return route.fulfill({ json: { suggestion: { id: "listed", documentId, baseRevision, target, original: markdown.slice(target.from, target.to),
      replacement: "1. Fourth thing.", rationale: "Continues the list.", instruction, history } } });
  }, { times: 1 });
  await caret(editor, "Fourth thing.");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(editor, "pending");
  await expect(editor.locator("ins ol")).toHaveAttribute("start", "4");
  await caret(editor, "c", 1);
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("added");
  await state(editor, "pending");
  await expect(editor.locator("ins ol")).toHaveAttribute("start", "5");
  await page.getByTestId("accept").click();
  await state(editor, "idle");
  await expect.poll(async () => (await stored(page)).markdown).toBe("1. a\n2. b\n3. c\n4. added\n5. Fourth thing.");
});

test("a proposal that joins the bullet list above keeps its drawn preview when that list grows", async ({ page }) => {
  const editor = await setup(page, "- a\n\nNew para.");
  await page.route("**/api/suggestions", route => {
    const { documentId, baseRevision, markdown, target, instruction, history } = decode(route.request().postDataJSON());
    return route.fulfill({ json: { suggestion: { id: "bulleted", documentId, baseRevision, target, original: markdown.slice(target.from, target.to),
      replacement: "- New item.", rationale: "Lists it.", instruction, history } } });
  }, { times: 1 });
  await caret(editor, "New para.");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(editor, "pending");
  const drawn = await editor.locator("ins").elementHandle();
  await caret(editor, "a", 1);
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("b");
  await expect(editor.locator(":scope > ul li")).toHaveText(["a", "b"]);
  await state(editor, "pending");
  // A redraw would replace the insertion's element and replay its arrival.
  expect(await drawn!.evaluate(element => element.isConnected)).toBe(true);
});

test("Refine after an edit above sends the current document, its revision and the passage where it is now, keeping the focus", async ({ page }) => {
  const editor = await setup(page), focused = "utilize very clear words. A second";
  await selectText(editor.getByText(passage), focused);
  await page.getByTestId("ask").click();
  const first = requested(page);
  await page.getByTestId("quick-improve").click();
  const sent = decode((await first).postDataJSON());
  await state(editor, "pending");
  const focus = () => editor.locator("[data-selection-focus]").allTextContents().then(parts => parts.join(""));
  expect(await focus()).toBe(focused);
  await caret(editor, above, above.length);
  await page.keyboard.insertText(" More.");
  const typed = source.replace(above, `${above} More.`);
  await expect.poll(async () => (await stored(page)).markdown).toBe(typed);
  const current = await stored(page);
  await state(editor, "pending");
  expect(await focus()).toBe(focused);
  const next = requested(page);
  await page.getByTestId("refine").fill("Shorter");
  await page.getByTestId("refine").press("Enter");
  const input = decode((await next).postDataJSON());
  expect(input).toMatchObject({ markdown: typed, baseRevision: current.revision, focus: focused });
  expect(input.target.from).toBe(sent.target.from + " More.".length);
  expect(input.markdown.slice(input.target.from, input.target.to)).toBe(passage);
  expect(input.history).toHaveLength(1);
  await state(editor, "pending");
});

test("Regenerate after edits inside and then above the passage sends the current document, its revision and the passage where it is now", async ({ page }) => {
  const editor = await setup(page);
  await selectText(editor.getByText(passage), "utilize");
  await page.getByTestId("ask").click();
  const first = requested(page);
  await page.getByTestId("quick-improve").click();
  const sent = decode((await first).postDataJSON());
  await state(editor, "pending");
  await caret(editor, passage, passage.length);
  await page.keyboard.insertText(" Indeed.");
  await state(editor, "stale");
  await caret(editor, above, above.length);
  await page.keyboard.insertText(" More.");
  const typed = source.replace(above, `${above} More.`).replace(passage, `${passage} Indeed.`);
  await expect.poll(async () => (await stored(page)).markdown).toBe(typed);
  const current = await stored(page);
  expect(await editor.locator("[data-selection-focus]").allTextContents()).toEqual(["utilize"]);
  const next = requested(page);
  await page.getByTestId("regenerate").click();
  const input = decode((await next).postDataJSON());
  expect(input).toMatchObject({ markdown: typed, baseRevision: current.revision, focus: "utilize", history: [] });
  expect(input.target.from).toBe(sent.target.from + " More.".length);
  expect(input.markdown.slice(input.target.from, input.target.to)).toBe(`${passage} Indeed.`);
  await state(editor, "pending");
});
