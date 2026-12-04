import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { readFileSync } from "node:fs";

// docs/user-journey.md is the reference. Each step below is titled by its own sentence there, so a failure names the step that broke.
// Everything a step's sentence tells the writer to do happens inside that step, in the document's order.
const journey = readFileSync(new URL("../docs/user-journey.md", import.meta.url), "utf8");
function step(id: string, body: () => Promise<void>) {
  const line = journey.split("\n").find(line => line.startsWith(`- **${id}** `));
  if (!line) throw new Error(`${id} is not a step of docs/user-journey.md`);
  return test.step(line.replace(`- **${id}**`, id), body);
}

const seedShelf = "We are able to make use of the seed shelf by the kitchen door this spring. A number of neighbors have left beans and peas in small paper bags. Take a handful in order to start a row of your own.";
const items = ["Write the variety on the bag.", "Leave a few seeds for the next person."];
const outOfDate = "This passage changed since the suggestion was made.";
const gone = "The text this suggestion was for is gone.";
const cannotSave = "Can't save in this browser. Copy your text before leaving.";
/** The sample stage 8 shows, read from the document so the walk pastes what the writer is told to paste. */
const notes = /````markdown\n([\s\S]+?)\n````/.exec(journey)![1]!;
/** The long text J7.10 and J7.11 tell the writer to paste: this repository's SPEC.md. Those steps need it between about
 * 33,400 and 99,000 characters: once over 20,000 and under 100,000, three times over 100,000. */
// Exercise the passage limit independently of the document limit, even as the spec grows.
const spec = readFileSync(new URL("../SPEC.md", import.meta.url), "utf8").slice(0, 80_000);

/** The stored draft. The journey promises its text and revision; the record's save time is not part of the journey. */
const draft = (page: Page) => page.evaluate(() => {
  const { id, revision, markdown } = JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!);
  return { id: id as string, revision: revision as number, markdown: markdown as string };
});
const state = (editor: Locator, name: string) => expect(editor).toHaveAttribute("data-session-state", name);
const seed = (editor: Locator) => editor.getByRole("paragraph").filter({ hasText: "seed shelf by" });
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString());

async function open(page: Page) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  return editor;
}

/** Send an instruction from the keyboard: Ctrl/⌘ K, the words, Enter. */
async function send(page: Page, instruction: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(instruction);
  await page.keyboard.press("Enter");
}

/** How far down a block the middle of its nth line is, from the block's own line height. */
const lineY = (block: Locator, line: number) => block.evaluate((el, line) => parseFloat(getComputedStyle(el).lineHeight) * (line + 0.5), line);
/** Put the cursor in a block without selecting. Each use takes its own line: the editor reads two quick clicks on one spot as a double-click. */
const caret = async (block: Locator, line = 0) => block.click({ position: { x: 4, y: await lineY(block, line) } });
/** Put the cursor after a block's last word with a click past it; the End key does not move the cursor on every platform. */
async function caretAtEnd(block: Locator, nth = 0) {
  const { width, height } = (await block.boundingBox())!;
  await block.click({ position: { x: width - 3 - 20 * nth, y: height - 3 } });
}

/** Where some words of a plain block are on screen: just inside the first letter and the last. */
async function span(block: Locator, words: string) {
  await block.scrollIntoViewIfNeeded();
  return block.evaluate((el, words) => {
    const text = el.firstChild!, at = text.textContent!.indexOf(words), range = document.createRange();
    const letter = (offset: number) => { range.setStart(text, offset); range.setEnd(text, offset + 1); return range.getBoundingClientRect(); };
    const first = letter(at), last = letter(at + words.length - 1);
    return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
  }, words);
}

/** Select words the way a writer does: drag the mouse across them. */
async function drag(page: Page, block: Locator, words: string) {
  const { x1, y1, x2, y2 } = await span(block, words);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => selected(page)).toBe(words);
}

/** Select one word with a double-click on its middle. */
async function doubleClick(page: Page, block: Locator, word: string) {
  const { x1, x2, y1 } = await span(block, word);
  await page.mouse.dblclick((x1 + x2) / 2, y1);
  await expect.poll(() => selected(page)).toBe(word);
}

/** Hold the next request so a state in mid-request can be seen. The reply stays the demo's own: release(true) delivers it, release(false) drops it. */
async function hold(page: Page) {
  let release!: (deliver: boolean) => void;
  const held = new Promise<boolean>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { if (await held) await route.continue(); else await route.abort(); }, { times: 1 });
  return release;
}

/** Script the next reply, only for what the demo cannot produce: a long reason, a link. */
const script = (page: Page, change: { replacement?: string; rationale?: string }) => page.route("**/api/suggestions", async route => {
  const response = await route.fetch(), { suggestion } = await response.json();
  await route.fulfill({ response, json: { suggestion: { ...suggestion, ...change } } });
}, { times: 1 });

/** Give a control that should stay away two frames to turn up, before asserting it did not. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** Let arrival animations finish, so that one evaluation reads final boxes and colours. */
const settled = (editor: Locator) => editor.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => null))));

/** A test cannot reach the system clipboard: hand the editor the paste a browser would, and read back what a copy would carry. */
const paste = (editor: Locator, plain: string, flavours: Record<string, string> = {}) => editor.evaluate((el, { plain, flavours }) => {
  const data = new DataTransfer();
  data.setData("text/plain", plain);
  for (const [type, value] of Object.entries(flavours)) data.setData(type, value);
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, { plain, flavours });
const copied = (editor: Locator) => editor.evaluate(el => {
  const data = new DataTransfer();
  el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
  return data.getData("text/plain");
});

/** The paragraph as it would read once accepted: without its struck-through words. */
const preview = (paragraph: Locator) => paragraph.evaluate(el => {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("del").forEach(removed => removed.remove());
  return copy.textContent;
});

test("Stage 1: open it", async ({ page }) => {
  const header = page.getByRole("banner"), editor = page.getByTestId("editor");
  await step("J1.1", async () => {
    await page.goto("/");
    const mark = header.getByText("Chiri", { exact: true });
    await expect(mark).toBeVisible();
    // The app's insertion mark, cut out of a rounded square in the theme's pen.
    expect(await mark.evaluate(el => getComputedStyle(el, "::before").maskImage)).toContain("data:image/svg+xml");
    await expect(header.getByText("A shelf for spare seeds", { exact: true })).toBeVisible();
    await expect(header.getByText("Demo mode", { exact: true })).toBeVisible();
    await expect(header.getByText("Saved", { exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: "Theme", exact: true })).toBeVisible();
  });
  await step("J1.2", async () => {
    await expect(editor.getByRole("heading", { level: 1 })).toHaveText("A shelf for spare seeds");
    await expect(editor.locator(":scope > p")).toHaveText([
      "Select A number of below and choose Ask AI, then Improve. Or press Ctrl/⌘ K in any paragraph and type / for the commands.", seedShelf,
    ]);
    await expect(editor.getByRole("listitem")).toHaveText(items);
  });
});

test("Stage 2: write", async ({ page }) => {
  const editor = await open(page), header = page.getByRole("banner"), lastItem = editor.getByRole("listitem").last();
  const enter = () => page.keyboard.press("Enter");
  await step("J2.1", async () => {
    // Keep every word the save state shows from here on: “Saving…” lasts a third of a second.
    await header.locator("[data-save]").evaluate(el => {
      const seen = [el.textContent];
      new MutationObserver(() => seen.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
      Object.assign(window, { seen });
    });
    await caretAtEnd(lastItem);
    await page.keyboard.type(" Thanks.");
    await expect(lastItem).toHaveText(`${items[1]} Thanks.`);
    await expect.poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen.join(" → "))).toMatch(/^Saved → Saving… → (.* → )?Saved$/);
    await expect.poll(async () => (await draft(page)).markdown).toMatch(/- Leave a few seeds for the next person\. Thanks\.$/);
  });
  await step("J2.2", async () => {
    const before = await draft(page);
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(lastItem).toHaveText(`${items[1]} Thanks.`);
    await expect(editor).toHaveAttribute("data-revision", String(before.revision));
    expect(await draft(page)).toEqual(before);
  });
  await step("J2.3", async () => {
    await editor.getByRole("heading", { level: 1 }).click({ clickCount: 3 });
    await page.keyboard.type("Seed notes");
    await expect(header.getByText("Seed notes", { exact: true })).toBeVisible();
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Backspace");
    await expect(header.getByText("Untitled document", { exact: true })).toBeVisible();
    await page.keyboard.press("Backspace");
    await expect(editor.getByRole("heading")).toHaveCount(0);
    await expect(header.getByText("Untitled document", { exact: true })).toBeVisible();
  });
  await step("J2.4", async () => {
    await caretAtEnd(lastItem, 1);
    await enter();
    await enter();
    for (const line of ["# Trip", "- paper", "1. walk", "> Watch the sky.", "```"]) {
      await page.keyboard.type(line);
      await enter();
      if (line !== "# Trip" && line !== "```") await enter();
    }
    await page.keyboard.type("const n = 2");
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.keyboard.type("**two** *one* `tea`");
    await expect(editor.locator(":scope > h1")).toHaveText("Trip");
    await expect(editor.locator(":scope > ul").last().getByRole("listitem")).toHaveText("paper");
    await expect(editor.locator(":scope > ol").getByRole("listitem")).toHaveText("walk");
    await expect(editor.locator(":scope > blockquote")).toHaveText("Watch the sky.");
    await expect(editor.locator(":scope > pre > code")).toHaveText("const n = 2");
    const words = editor.locator(":scope > p").last();
    await expect(words.locator("strong")).toHaveText("two");
    await expect(words.locator("em")).toHaveText("one");
    await expect(words.locator("code")).toHaveText("tea");
    await expect(header.getByText("Untitled document", { exact: true })).toBeVisible();
    await expect(header.getByText("Trip", { exact: true })).toHaveCount(0);
    await expect.poll(async () => (await draft(page)).markdown.split("\n\n").slice(-6).join("\n\n"))
      .toBe("# Trip\n\n- paper\n\n1. walk\n\n> Watch the sky.\n\n```\nconst n = 2\n```\n\n**two** *one* `tea`");
  });
});

test("Stage 3: ask", async ({ page }) => {
  const editor = await open(page), ask = page.getByTestId("ask"), prompt = page.getByTestId("prompt");
  const bar = page.locator(".action-bar"), marked = editor.locator("mark"), header = page.getByRole("banner");
  const start = await draft(page);
  await step("J3.1", async () => {
    await caret(seed(editor));
    await expect(editor).toBeFocused();
    await frames(page);
    await expect(ask).toBeHidden();
    await drag(page, seed(editor), "A number of");
    await expect(ask).toBeVisible();
    await expect(ask).toHaveAccessibleName("Ask AI");
    await expect(ask.locator("kbd")).toBeVisible();
    await expect(ask.locator("kbd")).toHaveText("Ctrl/⌘ K");
    await expect(ask).toHaveAttribute("title", "Suggest an edit to this passage, focused on your selection (Ctrl/⌘ K)");
    await expect.poll(() => ask.evaluate(el => {
      const button = el.getBoundingClientRect(), words = getSelection()!.getRangeAt(0).getClientRects()[0]!;
      const sheet = el.closest("main")!.getBoundingClientRect(), text = document.querySelector('[data-testid="editor"]')!.getBoundingClientRect();
      return button.left > text.right && button.right < sheet.right - 1 && Math.abs((button.top + button.bottom - words.top - words.bottom) / 2) <= 1;
    })).toBe(true);
  });
  await step("J3.2", async () => {
    await ask.click();
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveAttribute("placeholder", "What to change? / for commands");
    await expect(bar.getByRole("button")).toHaveText(["Ask", "Improve", "Shorten", "Tone", /^Cancel/]);
    const sendButton = bar.getByRole("button", { name: "Ask", exact: true });
    await expect(sendButton).toBeDisabled();
    await page.keyboard.type("x");
    await expect(sendButton).toBeEnabled();
    await page.keyboard.press("Backspace");
    await expect(sendButton).toBeDisabled();
    await expect.poll(async () => (await marked.allTextContents()).join("")).toBe(seedShelf);
    await expect(marked.first()).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const words = editor.locator("[data-selection-focus]");
    await expect(words).toHaveText("A number of");
    await expect(words).toHaveCSS("border-bottom-style", "solid");
    await settled(editor);
    expect(await bar.evaluate(el => el.getBoundingClientRect().top >= document.querySelector('[data-testid="editor"] > p:has(mark)')!.getBoundingClientRect().bottom)).toBe(true);
  });
  await step("J3.3", async () => {
    const closed = async () => {
      await state(editor, "idle");
      await expect(bar).toHaveCount(0);
      await expect(marked).toHaveCount(0);
      await expect(ask).toBeVisible();
      expect(await selected(page)).toBe("A number of");
      expect(await draft(page)).toEqual(start);
    };
    await page.getByTestId("cancel").click();
    await closed();
    await ask.click();
    await expect(prompt).toBeFocused();
    await page.keyboard.press("Escape");
    await closed();
  });
  const release = await hold(page);
  try {
    await step("J3.4", async () => {
      await ask.click();
      await page.keyboard.type("Improve");
      await page.keyboard.down("Enter");
      await state(editor, "generating");
      await expect(bar).toBeFocused();
      await expect(bar).toHaveCSS("outline-style", "solid");
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
      await expect(seed(editor)).toHaveText(seedShelf);
      expect(await editor.evaluate(el => {
        const { doc, selection } = (el as TiptapEditorHTMLElement).editor!.state;
        return doc.textBetween(selection.from, selection.to);
      })).toBe("A number of");
      await expect(bar.getByRole("status")).toHaveText("Working on it…");
      await expect(page.getByTestId("cancel")).toBeVisible();
    });
    await step("J3.5", async () => {
      const stopped = page.waitForEvent("requestfailed", request => request.url().endsWith("/api/suggestions"));
      await page.keyboard.press("Escape");
      expect((await stopped).failure()?.errorText).toBe("net::ERR_ABORTED");
      await state(editor, "idle");
      await expect(bar).toHaveCount(0);
      await expect(editor.locator("ins, del, mark")).toHaveCount(0);
      await expect(seed(editor)).toHaveText(seedShelf);
      expect(await draft(page)).toEqual(start);
    });
  } finally { release(false); }
  await step("J3.6", async () => {
    await caret(seed(editor), 2);
    await expect(ask).toBeHidden();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(prompt).toBeFocused();
    await expect(marked).toHaveText(seedShelf);
    await expect(editor.locator("[data-selection-focus]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await editor.getByText(items[0]!).click();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(marked).toHaveText(items);
    await page.keyboard.press("Escape");
    // The starter note has no quote: write one, two paragraphs long, to see that the whole of it is the passage.
    await caretAtEnd(editor.getByRole("listitem").last());
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("> Share what grows.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Label the jar.");
    await expect(editor.locator("blockquote p")).toHaveText(["Share what grows.", "Label the jar."]);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(marked).toHaveText(["Share what grows.", "Label the jar."]);
    await page.keyboard.press("Escape");
    await state(editor, "idle");
  });
  await step("J3.7", async () => {
    const sent: string[] = [];
    page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.url()); });
    const notice = header.getByText("Nothing to edit here. Put the cursor in some text, or select a few words.");
    await caretAtEnd(seed(editor));
    await page.keyboard.press("Enter");
    await expect(editor.locator(":scope > p").nth(2)).toHaveText("");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveAccessibleName("What to write? / for commands");
    await expect(bar.getByRole("button")).toHaveText(["Ask", /^Cancel/]);
    await expect(marked).toBeVisible();
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await expect(bar).toHaveCount(0);
    await expect(editor).toBeFocused();
    // The empty heading still explains why; editing or moving clears its notice.
    await page.keyboard.type("# ");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(notice).toBeVisible();
    await page.keyboard.press("ArrowUp");
    await expect(notice).toBeHidden();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(notice).toBeVisible();
    await page.keyboard.type("x");
    await expect(notice).toBeHidden();
    await expect(editor.locator(":scope > h1").last()).toHaveText("x");
    expect(sent).toEqual([]);
  });
  let onEmpty: Awaited<ReturnType<typeof draft>>;
  await step("J3.8", async () => {
    await page.keyboard.press("Enter");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    onEmpty = await draft(page);
    await send(page, "Label the seed jars");
    await state(editor, "pending");
    await expect(editor.locator("ins > p")).toHaveText("Demo: Label the seed jars");
    await expect(editor.locator("del")).toHaveCount(0);
    await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode wrote a placeholder from your idea.");
    expect(await draft(page)).toEqual(onEmpty);
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await expect(editor).toBeFocused();
    expect(await draft(page)).toEqual(onEmpty);
  });
  await step("J3.9", async () => {
    await send(page, "Label the seed jars");
    await state(editor, "pending");
    await expect(page.getByTestId("refine")).toBeFocused();
    await page.keyboard.type("as a list");
    await page.keyboard.press("Enter");
    await expect(editor.locator("ins li")).toHaveText("Demo: Label the seed jars");
    expect(await draft(page)).toEqual(onEmpty);
    await page.getByTestId("accept").click();
    await state(editor, "idle");
    // Adjacent bullet lists use different markers to keep the starter's two items in their own list.
    const oldList = items.map(item => `- ${item}`).join("\n"), separateList = items.map(item => `* ${item}`).join("\n");
    await expect.poll(async () => (await draft(page)).markdown).toBe(onEmpty.markdown.replace(`\n\n\n\n${oldList}`, `\n\n- Demo: Label the seed jars\n\n${separateList}`));
    await editor.press("ControlOrMeta+z");
    await expect.poll(async () => (await draft(page)).markdown).toBe(onEmpty.markdown);
  });
  await step("J3.10", async () => {
    await editor.locator(":scope > p").filter({ hasText: /^$/ }).first().click();
    await send(page, "noop");
    await state(editor, "failed");
    const rephrase = page.getByRole("combobox", { name: "Rephrase your request" });
    await expect(rephrase).toHaveValue("noop");
    await rephrase.fill("Label the jars");
    await page.getByTestId("retry").click();
    await expect(editor.locator("ins > p")).toHaveText("Demo: Label the jars");
    await page.getByTestId("reject").click();
    await state(editor, "idle");
    expect((await draft(page)).markdown).toBe(onEmpty.markdown);
  });
  await step("J3.11", async () => {
    await expect(editor).toBeFocused();
    await expect(ask).toBeVisible();
    await expect(ask).not.toHaveClass(/\bprimary\b/);
    await page.keyboard.press("Tab");
    await expect(ask).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveAccessibleName("What to write? / for commands");
    await page.keyboard.press("Escape");
    await expect(editor).toBeFocused();
    await expect(ask).toBeVisible();
  });
  const list = page.getByRole("listbox", { name: "Commands" }), options = list.getByRole("option");
  const lines = (text: RegExp) => editor.locator(":scope > p").filter({ hasText: text });
  await step("J3.12", async () => {
    const before = (await draft(page)).markdown;
    await page.keyboard.type("/");
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue("/");
    await expect(list.getByRole("group", { name: "Write" }).getByRole("option")).toHaveText([/^Continue/, /^Summary/, /^Outline/]);
    for (const option of await options.all()) await expect(option).toContainText("Needs an API key");
    await page.keyboard.type("zz");
    await expect(page.locator("p").filter({ hasText: "No command is called /zz. Enter sends your words as they are." })).toBeVisible();
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await page.keyboard.type("q");
    await expect(lines(/^q$/)).toHaveCount(1);
    await page.keyboard.press("Backspace");
    await expect.poll(async () => (await draft(page)).markdown).toBe(before);
  });
  await step("J3.13", async () => {
    await page.keyboard.type("//");
    await state(editor, "idle");
    await expect(lines(/^\/$/)).toHaveCount(1);
    await page.keyboard.press("Backspace");
    await expect(lines(/^\/$/)).toHaveCount(0);
  });
  await step("J3.14", async () => {
    await drag(page, seed(editor), "A number of");
    await page.keyboard.type("/");
    await expect(prompt).toBeFocused();
    await expect(editor.locator("[data-selection-focus]")).toHaveText("A number of");
    await expect(list.getByRole("group", { name: "Edit" }).getByRole("option")).toHaveText([/^Improve/, /^Shorten/, /^Proofread/, /^Expand/]);
    await expect(list.getByRole("group", { name: "Tone" }).getByRole("option")).toHaveCount(4);
    await expect(list.getByRole("group", { name: "Shape and language" }).getByRole("option")).toHaveText([/^Bullets/, /^Translate/]);
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.type("sh");
    await expect(options).toHaveText([/^Shorten/]);
    await page.keyboard.press("Enter");
    await state(editor, "pending");
    await expect(editor.locator("del").filter({ hasText: "in small paper bags" })).toHaveCount(1);
    await page.keyboard.type("/for");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("refine")).toHaveValue("/formal ");
    await page.keyboard.type("keep it short");
    await page.keyboard.press("Enter");
    await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: used more formal wording.");
    await expect(editor.locator("del").filter({ hasText: /^left$/ })).toHaveCount(1);
    await expect(editor.locator("ins").filter({ hasText: /^contributed$/ })).toHaveCount(1);
    await page.keyboard.press("Escape");
    await state(editor, "idle");
  });
  await step("J3.15", async () => {
    await drag(page, seed(editor), "A number of");
    await ask.click();
    await bar.getByRole("button", { name: "Tone", exact: true }).click();
    const tones = page.locator(":popover-open").getByRole("button");
    await expect(tones).toHaveText([/^Formal/, /^Friendly/, /^Confident/, /^Plain/]);
    await expect(tones.first()).not.toContainText("Needs an API key");
    for (const i of [1, 2, 3]) await expect(tones.nth(i)).toContainText("Needs an API key");
    await tones.first().click();
    await state(editor, "pending");
    await expect(editor.locator("del").filter({ hasText: /^left$/ })).toHaveCount(1);
    await expect(editor.locator("ins").filter({ hasText: /^contributed$/ })).toHaveCount(1);
    await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: used more formal wording.");
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    expect((await draft(page)).markdown).toContain(seedShelf);
  });
});

test("Stage 4: read the change", async ({ page }) => {
  const editor = await open(page), bar = page.locator(".action-bar"), reason = page.locator("#suggestion-reason");
  const removed = editor.getByRole("deletion"), added = editor.getByRole("insertion");
  const start = await draft(page);
  await step("J4.1", async () => {
    await drag(page, seed(editor), "A number of");
    await page.getByTestId("ask").click();
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    await expect(removed).toHaveText("A number of");
    await expect(added).toHaveText("Several");
    await settled(editor);
    const marks = await seed(editor).evaluate(el => {
      const look = (mark: Element) => {
        const { textDecorationLine, backgroundColor } = getComputedStyle(mark), [red, green, blue] = backgroundColor.match(/\d+/g)!.map(Number);
        return { line: textDecorationLine, warm: red! > green! && red! > blue!, green: green! > red! && green! > blue! };
      };
      const struck = el.querySelector("del")!;
      return { removed: look(struck), added: look(el.querySelector("ins")!), addedFollows: struck.nextElementSibling?.tagName };
    });
    expect(marks).toEqual({ removed: { line: "line-through", warm: true, green: false }, added: { line: "underline", warm: false, green: true }, addedFollows: "INS" });
    await expect(reason).toHaveText("Demo mode: tightened the wording.");
    await expect(page.getByTestId("refine")).toBeFocused();
    await expect(page.getByTestId("refine")).toHaveAttribute("placeholder", "Refine: shorter, more formal…");
    await expect(page.getByTestId("refine")).toHaveAttribute("enterkeyhint", "send");
    for (const [name, hint] of [["Accept", "Ctrl/⌘ Enter"], ["Reject", "Esc"]] as const) {
      const printed = bar.getByRole("button", { name, exact: true }).locator("kbd");
      await expect(printed).toBeVisible();
      await expect(printed).toHaveText(hint);
    }
  });
  await step("J4.2", async () => {
    await expect(removed).toHaveCount(1);
    await expect(added).toHaveCount(1);
    expect(await preview(seed(editor))).toBe(seedShelf.replace("A number of", "Several"));
  });
  await step("J4.3", async () => {
    await page.getByTestId("reject").click();
    await state(editor, "idle");
    await caret(seed(editor));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    await expect(removed).toHaveText(["are able to make use of", "A number of", "in order"]);
    await expect(added).toHaveText(["can use", "Several"]);
  });
  await step("J4.4", async () => {
    await expect(page.getByRole("banner").getByText("Saved", { exact: true })).toBeVisible();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(editor).toHaveAttribute("data-revision", String(start.revision));
    expect(await draft(page)).toEqual(start);
  });
  await step("J4.5", async () => {
    const long = "Tightened three wordy phrases so the invitation reads plainly, and kept every detail about the shelf, the beans and the paper bags just as you wrote them.";
    const place = async () => {
      await settled(editor);
      return bar.evaluate(el => {
        const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
        const why = box("#suggestion-reason"), accept = box('[data-testid="accept"]'), reject = box('[data-testid="reject"]');
        return { above: why.bottom <= accept.top, beside: why.top >= accept.top && why.bottom <= accept.bottom && why.right <= accept.left, pair: Math.abs(accept.top - reject.top) < 1 };
      });
    };
    await page.keyboard.press("Escape");
    await script(page, { rationale: long });
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(reason).toHaveText(long);
    expect(await place()).toEqual({ above: true, beside: false, pair: true });
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(reason).toHaveText("Demo mode: tightened the wording.");
    expect(await place()).toEqual({ above: false, beside: true, pair: true });
  });
});

test("Stage 5: decide", async ({ page }) => {
  const editor = await open(page), reason = page.locator("#suggestion-reason"), saved = page.getByRole("banner").getByText("Saved", { exact: true });
  const removed = editor.getByRole("deletion"), added = editor.getByRole("insertion");
  const formal = seedShelf.replace("A number of neighbors have left beans and peas in small paper bags", "Several neighbors have contributed beans and peas");
  const start = await draft(page);
  const askToImprove = async () => {
    await page.getByTestId("ask").click();
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
  };
  const refine = async (word: string) => {
    await expect(page.getByTestId("refine")).toBeFocused();
    await page.keyboard.type(word);
    await page.keyboard.press("Enter");
  };
  await step("J5.1", async () => {
    await drag(page, seed(editor), "A number of");
    await askToImprove();
    await expect(removed).toHaveText("A number of");
    await refine("shorter");
    await expect(removed).toHaveText(["A number of", "in small paper bags"]);
    await expect(added).toHaveText("Several");
    await expect(reason).toHaveText("Demo mode: trimmed a closing phrase.");
    await state(editor, "pending");
    expect(await draft(page)).toEqual(start);
  });
  await step("J5.2", async () => {
    await refine("more formal");
    await expect(removed).toHaveText(["A number of", "left", "in small paper bags"]);
    await expect(added).toHaveText(["Several", "contributed"]);
    await expect(reason).toHaveText("Demo mode: used more formal wording.");
    await state(editor, "pending");
    expect(await preview(seed(editor))).toBe(formal);
    expect(await draft(page)).toEqual(start);
  });
  await step("J5.3", async () => {
    await page.getByTestId("accept").click();
    await state(editor, "idle");
    await expect(seed(editor)).toHaveText(formal);
    await expect(editor.locator("ins, del, .action-bar")).toHaveCount(0);
    await expect.poll(() => draft(page)).toEqual({ ...start, revision: start.revision + 1, markdown: start.markdown.replace(seedShelf, formal) });
    await expect(saved).toBeVisible();
  });
  await step("J5.4", async () => {
    await page.keyboard.press("ControlOrMeta+z");
    await expect(seed(editor)).toHaveText(seedShelf);
    await expect.poll(() => selected(page)).toBe("A number of");
    await expect.poll(() => draft(page)).toEqual({ ...start, revision: start.revision + 2 });
    await expect(saved).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(() => draft(page)).toEqual({ ...start, revision: start.revision + 3, markdown: start.markdown.replace(seedShelf, formal) });
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => draft(page)).toEqual({ ...start, revision: start.revision + 4 });
    await expect.poll(() => selected(page)).toBe("A number of");
  });
  await step("J5.5", async () => {
    // Undo restored the selection; starting a drag inside selected text is drag-and-drop in Chromium.
    await page.keyboard.press("ArrowRight");
    await drag(page, seed(editor), "A number of");
    await askToImprove();
    await page.getByTestId("reject").click();
    await state(editor, "idle");
    await expect(editor.locator("ins, del, .action-bar")).toHaveCount(0);
    await expect(seed(editor)).toHaveText(seedShelf);
    expect(await draft(page)).toEqual({ ...start, revision: start.revision + 4 });
    expect(await selected(page)).toBe("A number of");
    await expect(page.getByTestId("ask")).toBeVisible();
  });
  await step("J5.6", async () => {
    await askToImprove();
    await expect(removed).toHaveText("A number of");
    const release = await hold(page);
    try {
      await refine("shorter");
      await state(editor, "generating");
      const stopped = page.waitForEvent("requestfailed", request => request.url().endsWith("/api/suggestions"));
      await page.keyboard.press("Escape");
      expect((await stopped).failure()?.errorText).toBe("net::ERR_ABORTED");
    } finally { release(false); }
    await state(editor, "pending");
    await expect(removed).toHaveText("A number of");
    await expect(added).toHaveText("Several");
    await expect(page.getByTestId("accept")).toBeEnabled();
    await expect(editor).toBeFocused();
    await expect.poll(() => selected(page)).toBe("");
    expect(await draft(page)).toEqual({ ...start, revision: start.revision + 4 });
    await caretAtEnd(seed(editor)); await page.keyboard.type(" Edited.");
    await state(editor, "stale");
    await page.keyboard.press("ControlOrMeta+k"); await page.keyboard.press("Shift+Tab");
    const end = await hold(page);
    try {
      await page.keyboard.type("shorter"); await page.keyboard.press("Enter");
      await state(editor, "generating"); await page.keyboard.press("Escape");
      await state(editor, "idle"); await expect(editor).toBeFocused();
    } finally { end(false); }
  });
  await step("J5.7", async () => {
    const edited = await draft(page);
    await drag(page, seed(editor), "A number of");
    await askToImprove();
    await refine("Improve");
    await state(editor, "failed");
    await expect(page.getByTestId("failure-message")).toHaveText("No further change. Your earlier suggestion is still here.");
    await expect(removed).toHaveText("A number of");
    await expect(added).toHaveText("Several");
    await expect(page.getByTestId("accept")).toHaveCount(0);
    await expect(page.getByTestId("dismiss")).toHaveText(/^Back to suggestion/);
    await page.keyboard.press("Escape");
    await state(editor, "pending");
    await expect(page.getByTestId("accept")).toBeEnabled();
    await expect(editor).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("refine")).toBeFocused();
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    expect(await draft(page)).toEqual(edited);
  });
});

test("Stage 6: keep writing", async ({ page }) => {
  const editor = await open(page), bar = page.locator(".action-bar"), lastItem = editor.getByRole("listitem").last();
  const accept = page.getByTestId("accept"), removed = editor.getByRole("deletion"), added = editor.getByRole("insertion");
  const firstDraft = ["are able to make use of", "A number of", "in order"];
  const improveParagraph = async (line: number) => {
    await caret(seed(editor), line);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
  };
  /** Type in the seed-shelf paragraph at the start of one of its lines. */
  const typeInPassage = async (line: number, words: string) => {
    await caret(seed(editor), line);
    await page.keyboard.type(words);
  };
  const isOutOfDate = async () => {
    await state(editor, "stale");
    await expect(bar.getByTestId("stale-notice")).toHaveText(outOfDate);
    await expect(page.getByRole("main").locator('[role="status"][aria-live="polite"]')).toHaveText(outOfDate);
    await expect(accept).toBeDisabled();
    await expect(page.getByTestId("regenerate")).toHaveText("Regenerate");
    await expect(page.getByTestId("dismiss")).toHaveText(/^Dismiss/);
  };
  await step("J6.1", async () => {
    await improveParagraph(0);
    await state(editor, "pending");
    await expect(removed).toHaveText(firstDraft);
    await caretAtEnd(lastItem);
    await page.keyboard.type(" Thanks.");
    await expect(lastItem).toHaveText(`${items[1]} Thanks.`);
    await expect.poll(async () => (await draft(page)).markdown).toMatch(/next person\. Thanks\.$/);
    await state(editor, "pending");
    await expect(accept).toBeEnabled();
    await expect(removed).toHaveText(firstDraft);
    await expect(removed.first()).toHaveCSS("text-decoration-style", "solid");
    await typeInPassage(0, "Today ");
    await isOutOfDate();
    await expect(bar.getByTestId("refine")).toHaveAccessibleDescription(outOfDate);
    await expect(removed.first()).toHaveCSS("text-decoration-style", "dashed");
    await expect(added.first()).toHaveCSS("text-decoration-style", "dashed");
    await expect.poll(async () => (await draft(page)).markdown).toContain("Today We are able to make use of");
  });
  await step("J6.2", async () => {
    const typed = await draft(page), asked = page.waitForRequest(request => request.url().endsWith("/api/suggestions"));
    await page.getByTestId("regenerate").click();
    expect((await asked).postDataJSON()).toMatchObject({ markdown: typed.markdown, baseRevision: typed.revision });
    await state(editor, "pending");
    await expect(accept).toBeEnabled();
    await expect(removed).toHaveText(firstDraft);
    await expect(removed.first()).toHaveCSS("text-decoration-style", "solid");
    await expect(added.first()).toHaveCSS("text-decoration-style", "solid");
    expect(await draft(page)).toEqual(typed);
  });
  await step("J6.3", async () => {
    await typeInPassage(1, "Again ");
    await isOutOfDate();
    await page.getByTestId("dismiss").click();
    await state(editor, "idle");
    await expect(editor.locator("ins, del, .action-bar")).toHaveCount(0);
    await expect(lastItem).toHaveText(`${items[1]} Thanks.`);
    await expect(seed(editor)).toContainText("Today We are able");
    await expect(seed(editor)).toContainText("Again ");
  });
  await step("J6.4", async () => {
    const release = await hold(page);
    try {
      await improveParagraph(2);
      await state(editor, "generating");
      await typeInPassage(0, "Later ");
    } finally { release(true); }
    await isOutOfDate();
    await expect(removed).toHaveText(firstDraft);
    await page.keyboard.press("Escape");
    await state(editor, "idle");
  });
  await step("J6.5", async () => {
    await improveParagraph(1);
    await state(editor, "pending");
    await seed(editor).click({ clickCount: 3, position: { x: 4, y: await lineY(seed(editor), 2) } });
    await page.keyboard.press("Backspace");
    await state(editor, "idle");
    await expect(bar).toHaveCount(0);
    const line = page.getByRole("main").getByTestId("stale-notice");
    await expect(line).toHaveText(gone);
    expect(await line.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('[data-testid="editor"]')!.getBoundingClientRect().top)).toBe(true);
    await page.keyboard.press("ArrowDown");
    await expect(line).toBeVisible();
    await page.keyboard.type("New words.");
    await expect(line).toHaveCount(0);
  });
});

test("Stage 7: when it cannot help", async ({ page, context }) => {
  const editor = await open(page), bar = page.locator(".action-bar"), why = bar.locator("#suggestion-reason");
  const message = page.getByTestId("failure-message"), field = page.getByTestId("refine"), again = page.getByTestId("retry");
  const start = await draft(page);
  /** A failure says its sentence, keeps the instruction in the field and leaves the text alone. */
  const fails = async (instruction: string, sentence: string) => {
    await send(page, instruction);
    await state(editor, "failed");
    await expect(message).toHaveText(sentence);
    await expect(bar.getByRole("alert")).toBeVisible();
    await expect(field).toHaveValue(instruction);
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await expect(bar).toHaveCount(0);
  };
  await step("J7.1", async () => {
    await editor.getByText(items[0]!).click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "failed");
    await expect(message).toHaveText("No change suggested.");
    await expect(why).toHaveText("Demo mode has no suggestion for this text; an API key enables real suggestions.");
    await expect(field).toHaveValue("/improve");
    await expect(again).toHaveText("Try again");
    await expect(again).toBeEnabled();
    await expect(page.getByTestId("dismiss")).toHaveText(/^Dismiss/);
    await page.getByTestId("dismiss").click();
    await state(editor, "idle");
    await expect(bar).toHaveCount(0);
    expect(await draft(page)).toEqual(start);
  });
  await step("J7.2", async () => {
    const { x2, y2 } = await span(seed(editor), "A number of");
    await page.mouse.dblclick(x2 - 3, y2);
    await expect.poll(() => selected(page)).toBe("of");
    await page.getByTestId("ask").click();
    await page.getByTestId("quick-improve").click();
    await state(editor, "failed");
    await expect(message).toHaveText("No change suggested.");
    await expect(why).toHaveText("That text appears more than once here. Select a few more words.");
    await close();
  });
  await step("J7.3", async () => {
    await caret(seed(editor));
    await send(page, "noop");
    await state(editor, "failed");
    await expect(message).toHaveText("No change suggested.");
    await expect(field).toHaveValue("noop");
    await field.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Improve");
    await page.keyboard.press("Enter");
    await state(editor, "pending");
    await expect(seed(editor).getByRole("insertion")).toHaveText(["can use", "Several"]);
    await close();
  });
  await step("J7.4", async () => {
    await fails("fail:GeneratorUnavailable", "Couldn't reach the model. Try again.");
    const resent = page.waitForRequest(request => request.url().endsWith("/api/suggestions"));
    await again.click();
    const request = await resent;
    expect(request.postDataJSON()).toMatchObject({ instruction: "fail:GeneratorUnavailable" });
    expect((await request.response())!.ok()).toBe(false);
    await state(editor, "failed");
    await expect(message).toHaveText("Couldn't reach the model. Try again.");
    await close();
  });
  await step("J7.5", async () => {
    await fails("fail:GeneratorRateLimited", "The model is busy. Try again in a moment.");
    await expect(again).toBeEnabled();
    await close();
  });
  await step("J7.6", async () => {
    await fails("fail:GeneratorRefused", "The model declined this request. Try a different instruction.");
    await expect(again).toBeEnabled();
    await field.fill("Improve");
    await again.click();
    await state(editor, "pending");
    await expect(seed(editor).getByRole("insertion")).toHaveText(["can use", "Several"]);
    expect(await draft(page)).toEqual(start);
    await close();
  });
  await step("J7.7", async () => {
    await fails("fail:InvalidGeneratorOutput", "The suggestion came back unreadable. Try again.");
    await expect(again).toBeEnabled();
    await close();
  });
  await step("J7.8", async () => {
    await fails("fail:GeneratorMisconfigured", "Suggestions aren't working with this setup. Check the provider name, the key, the model and the provider credit in .env.local, then restart.");
    await expect(again).toHaveCount(0);
    await expect(bar.getByRole("button", { name: "Ask", exact: true })).toBeDisabled();
    await close();
    expect(await draft(page)).toEqual(start);
  });
  await step("J7.9", async () => {
    const removed = editor.getByRole("deletion"), firstDraft = ["are able to make use of", "A number of", "in order"];
    await caret(seed(editor), 1);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    await expect(removed).toHaveText(firstDraft);
    await field.click();
    await page.keyboard.type("fail:GeneratorUnavailable");
    await page.keyboard.press("Enter");
    await state(editor, "failed");
    await expect(message).toHaveText("Couldn't reach the model. Try again.");
    await expect(removed).toHaveText(firstDraft);
    await expect(page.getByTestId("dismiss")).toHaveText(/^Back to suggestion/);
    await page.getByTestId("dismiss").click();
    await state(editor, "pending");
    await expect(page.getByTestId("accept")).toBeEnabled();
    await expect(why).toHaveText("Demo mode: tightened the wording.");
    await expect(removed).toHaveText(firstDraft);
    await expect(editor).toBeFocused();
    await page.getByTestId("reject").click();
    await state(editor, "idle");
    await expect(bar).toHaveCount(0);
    expect(await draft(page)).toEqual(start);
  });
  await step("J7.10", async () => {
    await caretAtEnd(editor.getByRole("listitem").last());
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await paste(editor, spec);
    await expect.poll(async () => (await draft(page)).markdown.length).toBeGreaterThan(20_000 + start.markdown.length);
    expect((await draft(page)).markdown.length).toBeLessThan(100_000);
    await page.keyboard.press("ControlOrMeta+a");
    expect((await selected(page)).length).toBeGreaterThan(20_000);
    await fails("Improve", "That selection can't be sent. Try a smaller one.");
    await expect(again).toHaveCount(0);
    await close();
    await caret(seed(editor));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    await expect(editor.getByRole("deletion")).toHaveText(["are able to make use of", "A number of", "in order"]);
    await close();
  });
  await step("J7.11", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    for (let pasted = 0; pasted < 3; pasted++) await paste(editor, spec);
    await expect.poll(async () => (await draft(page)).markdown.length).toBeGreaterThan(100_000);
    await fails("Improve", "This document is too long for suggestions. The limit is 100,000 characters.");
    await expect(again).toHaveCount(0);
    await close();
  });
  await step("J7.12", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await paste(editor, start.markdown);
    await expect.poll(async () => (await draft(page)).markdown).toBe(start.markdown);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const instruction = "Keep the practical details. ".repeat(18) + "Do not change the dates or the unit prices.";
    await page.evaluate(text => navigator.clipboard.writeText(text), instruction);
    await caret(seed(editor));
    await page.keyboard.press("ControlOrMeta+k");
    for (const [name, tag] of [["prompt", "prompting"], ["refine", "pending"]] as const) {
      const input = page.getByTestId(name), warning = "47 characters over the 500-character limit.";
      await page.keyboard.press("ControlOrMeta+v");
      await page.keyboard.press("Enter");
      await state(editor, tag);
      await expect(input).toHaveValue(instruction);
      await expect(input).toHaveAccessibleDescription(new RegExp(warning));
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Improve");
      await expect(page.getByRole("alert").filter({ hasText: warning })).toHaveCount(0);
      const posted = page.waitForRequest(request => request.url().endsWith("/api/suggestions") && request.method() === "POST");
      await page.keyboard.press("Enter");
      expect((await posted).postDataJSON().instruction).toBe("Improve");
      if (name === "prompt") await expect(page.getByTestId("refine")).toBeFocused();
    }
  });
});

test("Stage 8: Markdown in and out", async ({ page, context }) => {
  const editor = await open(page), paragraph = editor.locator(":scope > p").first();
  // The root shows the note at its own address; a click on a link must not leave it.
  const address = new URL(page.url()).pathname;
  const opened: string[] = [];
  context.on("page", tab => opened.push(tab.url()));
  /** The sample is on the sheet as blocks, and a save made after `since` holds it as the same Markdown. */
  const becomesNotes = async (since: number) => {
    await expect(editor.locator(":scope > h1")).toHaveText("Field notes");
    await expect(paragraph.locator("strong")).toHaveText("two");
    await expect(paragraph.getByRole("link", { name: "a map" })).toHaveAttribute("href", "https://example.org/map");
    await expect(editor.locator(":scope > ul > li")).toHaveText(["Paper", "Pencil"]);
    await expect(editor.locator(":scope > ol > li")).toHaveText(["Walk", "Rest"]);
    await expect(editor.locator(":scope > blockquote")).toHaveText("Watch the sky in order to plan.");
    await expect(editor.locator(":scope > pre > code")).toHaveText("const n = 2");
    await expect.poll(async () => { const { revision, markdown } = await draft(page); return revision > since && markdown; }).toBe(notes);
  };
  await step("J8.1", async () => {
    const { revision } = await draft(page);
    await editor.press("ControlOrMeta+a");
    await paste(editor, notes);
    await becomesNotes(revision);
  });
  await step("J8.2", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await expect(editor).toHaveText("");
    await expect.poll(async () => (await draft(page)).markdown).not.toBe(notes);
    const { revision } = await draft(page);
    const coloured = `<pre>${notes.split("\n").map(line => `<span style="color:#800080">${line}</span>`).join("\n")}</pre>`;
    await paste(editor, notes, { "text/html": coloured, "vscode-editor-data": JSON.stringify({ mode: "markdown" }) });
    await becomesNotes(revision);
  });
  await step("J8.3", async () => {
    await doubleClick(page, paragraph, "Bring");
    await expect.poll(() => copied(editor)).toBe("Bring");
    await paragraph.locator("strong").dblclick();
    await expect.poll(() => copied(editor)).toBe("**two**");
  });
  await step("J8.4", async () => {
    await editor.locator(":scope > h1").click({ clickCount: 3 });
    await expect.poll(() => copied(editor)).toBe("# Field notes");
    await page.keyboard.press("ControlOrMeta+a");
    await expect.poll(() => copied(editor)).toBe(notes);
    expect((await draft(page)).markdown).toBe(notes);
  });
  await step("J8.5", async () => {
    await editor.locator(":scope > pre > code").click({ clickCount: 3 });
    await expect.poll(() => copied(editor)).toBe("const n = 2");
  });
  await step("J8.6", async () => {
    await caretAtEnd(paragraph);
    await page.keyboard.type(" www.example.org ");
    await expect(paragraph.getByRole("link", { name: "www.example.org" })).toHaveAttribute("href", "http://www.example.org");
    await paste(editor, "https://example.org/trail");
    await expect(paragraph.getByRole("link", { name: "https://example.org/trail" })).toHaveAttribute("href", "https://example.org/trail");
    await doubleClick(page, paragraph, "Bring");
    await paste(editor, "https://example.org/pack");
    await expect(paragraph.getByRole("link", { name: "Bring" })).toHaveAttribute("href", "https://example.org/pack");
    await paragraph.getByRole("link", { name: "a map" }).click();
    await expect.poll(() => page.evaluate(() => { const at = getSelection()!; return at.isCollapsed && at.anchorNode?.parentElement?.closest("a")?.textContent; })).toBe("a map");
    await expect.poll(async () => (await draft(page)).markdown.split("\n\n")[1])
      .toBe("[Bring](https://example.org/pack) **two** bottles and [a map](https://example.org/map). [www.example.org](http://www.example.org) [https://example.org/trail](https://example.org/trail)");
    expect(opened).toEqual([]);
    expect(new URL(page.url()).pathname).toBe(address);
  });
  await step("J8.7", async () => {
    const quote = editor.locator(":scope > blockquote");
    await quote.click();
    await script(page, { replacement: "> Watch [the sky](https://example.org/sky) to plan." });
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    const suggested = quote.locator("ins a");
    await expect(suggested).toHaveText("the sky");
    await expect(suggested).not.toHaveAttribute("href");
    await suggested.click();
    await state(editor, "pending");
    await page.getByTestId("accept").click();
    await state(editor, "idle");
    await expect(quote.getByRole("link", { name: "the sky" })).toHaveAttribute("href", "https://example.org/sky");
    await expect.poll(async () => (await draft(page)).markdown).toContain("> Watch [the sky](https://example.org/sky) to plan.");
    expect(opened).toEqual([]);
    expect(new URL(page.url()).pathname).toBe(address);
  });
});

test("Stage 9: saving and tabs", async ({ page, context }) => {
  test.slow(); // This walk includes several real reloads and saves across tabs.
  // These tabs meet only on disk. Disabling EventSource keeps Chromium's HTTP cache on across reloads; routing disables it.
  await context.addInitScript(() => { Object.defineProperty(window, "EventSource", { value: undefined }); });
  await page.clock.install();
  const passSaveDelay = () => context.clock.fastForward(300); // Run the real debounce; only J9.2 must leave before it fires.
  const editor = await open(page), lastItem = editor.getByRole("listitem").last();
  const start = await draft(page);
  const typeAtEnd = async (tab: Page, words: string, nth = 0) => {
    await caretAtEnd(tab.getByTestId("editor").getByRole("listitem").last(), nth);
    await tab.keyboard.type(words);
  };
  /** Neither the button nor the shortcut asks: with no bar to take it, the next key lands in the text instead. */
  const cannotAsk = async (tab: Page, key: string) => {
    const item = tab.getByTestId("editor").getByRole("listitem").first();
    await item.dblclick();
    await expect.poll(() => selected(tab)).not.toBe("");
    await frames(tab);
    await expect(tab.getByTestId("ask")).toBeHidden();
    await tab.keyboard.press("ControlOrMeta+k");
    await tab.keyboard.type(key);
    await expect(item).toContainText(key);
    await expect(tab.locator(".action-bar")).toHaveCount(0);
    await state(tab.getByTestId("editor"), "idle");
  };
  await step("J9.1", async () => {
    await caret(seed(editor));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    await expect(editor.getByRole("insertion")).toHaveText(["can use", "Several"]);
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await state(editor, "idle");
    await expect(seed(editor)).toHaveText(seedShelf);
    await expect(editor.locator("ins, del, .action-bar")).toHaveCount(0);
    expect(await draft(page)).toEqual(start);
  });
  await step("J9.2", async () => {
    // With time stopped the save that follows typing by 300 ms cannot run: only the save on leaving can keep these words.
    await page.clock.pauseAt(Date.now() + 60_000);
    await typeAtEnd(page, " Kept.");
    await expect(page.getByRole("banner").getByText("Saving…", { exact: true })).toBeVisible();
    expect(await draft(page)).toEqual(start);
    await page.reload();
    await page.clock.resume(); // Straight after the reload: the reloaded page opens its draft from a timer.
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(lastItem).toHaveText(`${items[1]} Kept.`);
    expect((await draft(page)).markdown).toMatch(/next person\. Kept\.$/);
  });
  let reopened: Page;
  await step("J9.3", async () => {
    const second = await context.newPage(), other = await open(second);
    await typeAtEnd(page, " One.");
    await passSaveDelay();
    await expect.poll(async () => (await draft(page)).markdown).toMatch(/Kept\. One\.$/);
    await typeAtEnd(second, " Two.");
    await passSaveDelay();
    await expect(other).toHaveAttribute("data-save-state", "saved");
    await second.keyboard.press("ControlOrMeta+k");
    await expect(second.getByTestId("prompt")).toBeFocused();
    await second.keyboard.press("Escape");
    const merged = (await draft(second)).markdown;
    for (const token of [" One.", " Two."]) expect(merged.split(token)).toHaveLength(2);
    const asked: string[] = [];
    second.once("dialog", dialog => { asked.push(dialog.type()); void dialog.accept(); });
    await second.reload();
    await expect(other).toHaveAttribute("data-save-state", "saved");
    expect((await draft(second)).markdown).toBe(merged);
    expect(asked).toEqual([]);
    const mergedItem = await other.getByRole("listitem").last().innerText();
    await second.close();
    reopened = await context.newPage();
    await expect((await open(reopened)).getByRole("listitem").last()).toHaveText(mergedItem);
  });
  await step("J9.4", async () => {
    for (const without of ["storage", "a secure address"]) {
      const tab = await context.newPage();
      await tab.addInitScript(without => {
        if (without === "storage") Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
        else for (const [owner, name] of [[navigator, "locks"], [crypto, "randomUUID"]] as const) Object.defineProperty(owner, name, { value: undefined });
      }, without);
      await tab.goto("/");
      const sheet = tab.getByTestId("editor"), warning = tab.getByRole("banner").getByRole("alert");
      await expect(sheet).toHaveAttribute("data-save-state", "unavailable");
      await expect(warning).toHaveText(cannotSave);
      await typeAtEnd(tab, " Here.");
      await expect(sheet.getByRole("listitem").last()).toHaveText(/person\..* Here\.$/);
      await caret(seed(sheet));
      await tab.keyboard.press("ControlOrMeta+k");
      await tab.getByTestId("quick-improve").click();
      await tab.getByTestId("accept").click();
      await expect(seed(sheet)).toHaveText(/^We can use the seed shelf/);
      await expect(warning).toHaveText(cannotSave);
      const asked: string[] = [];
      tab.once("dialog", dialog => { asked.push(dialog.type()); void dialog.accept(); });
      await tab.reload();
      await expect(sheet).toHaveAttribute("data-save-state", "unavailable");
      expect(asked).toEqual(["beforeunload"]);
      await expect(seed(sheet)).toHaveText(seedShelf);
      await expect(sheet.getByRole("listitem").last()).not.toContainText("Here.");
      await tab.close();
    }
  });
  await step("J9.5", async () => {
    const sheet = reopened.getByTestId("editor");
    await expect(sheet).toHaveAttribute("data-save-state", "saved");
    await reopened.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); }; });
    await typeAtEnd(reopened, " More.", 1);
    await passSaveDelay();
    await expect(sheet).toHaveAttribute("data-save-state", "unavailable");
    await expect(reopened.getByRole("banner").getByRole("alert")).toHaveText(cannotSave);
    await expect(sheet.getByRole("listitem").last()).toHaveText(/Kept\.(?: One\. Two\.| Two\. One\.) More\.$/);
    await cannotAsk(reopened, "3");
  });
  await step("J9.6", async () => {
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await page.evaluate(() => localStorage.setItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`, "{unreadable"));
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    const notice = page.getByRole("main").getByText("The previous draft was unreadable. A backup was kept and a new draft opened.");
    await expect(notice).toBeVisible();
    expect(await notice.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('[data-testid="editor"]')!.getBoundingClientRect().top)).toBe(true);
    await expect(editor.getByRole("heading", { level: 1 })).toHaveText("A shelf for spare seeds");
    await expect(editor.getByRole("listitem")).toHaveText(items);
    expect(await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.includes(":backup:")).map(([, kept]) => kept))).toEqual(["{unreadable"]);
  });
  const tab = await context.newPage(), sheet = await open(tab);
  await step("J9.7", async () => {
    const accept = tab.getByTestId("accept"), refine = tab.getByTestId("refine");
    const full = (on: boolean) => tab.evaluate(on => {
      const w = window as unknown as { allowedSetItem?: Storage["setItem"] };
      w.allowedSetItem ??= Storage.prototype.setItem;
      Storage.prototype.setItem = on ? () => { throw new DOMException("Full", "QuotaExceededError"); } : w.allowedSetItem;
    }, on);
    await caret(seed(sheet));
    await tab.keyboard.press("ControlOrMeta+k");
    await tab.getByTestId("quick-improve").click();
    await state(sheet, "pending");
    await full(true);
    await typeAtEnd(tab, " Full.");
    await passSaveDelay();
    await expect(sheet).toHaveAttribute("data-save-state", "unavailable");
    await state(sheet, "pending");
    await expect(accept).toBeDisabled();
    await expect(refine).toBeDisabled();
    await expect(tab.locator(".action-bar").getByText("Saving is blocked; see the notice at the top.")).toBeVisible();
    await full(false);
    await typeAtEnd(tab, " Room.", 1);
    await passSaveDelay();
    await expect(sheet).toHaveAttribute("data-save-state", "saved");
    await expect(accept).toBeEnabled();
    await expect(refine).toBeEnabled();
    await accept.click();
    await state(sheet, "idle");
    await expect(seed(sheet)).toHaveText(/^We can use the seed shelf/);
    await expect(sheet.getByRole("listitem").last()).toHaveText(`${items[1]} Full. Room.`);
  });
  await step("J9.8", async () => {
    await tab.keyboard.press("ControlOrMeta+z");
    await expect(seed(sheet)).toHaveText(seedShelf);
    await passSaveDelay();
    await expect(sheet).toHaveAttribute("data-save-state", "saved");
    await caret(seed(sheet));
    await tab.keyboard.press("ControlOrMeta+k");
    await tab.getByTestId("quick-improve").click();
    await state(sheet, "pending");
    const other = await context.newPage(), theirs = await open(other);
    await typeAtEnd(other, " Another sentence.");
    await passSaveDelay();
    await expect(theirs).toHaveAttribute("data-save-state", "saved");
    const before = await draft(other);
    await tab.keyboard.press("ControlOrMeta+Enter");
    await state(sheet, "idle");
    await expect(seed(sheet)).toHaveText(/^We can use the seed shelf/);
    const after = await draft(tab);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.markdown.split(" Another sentence.")).toHaveLength(2);
    await tab.keyboard.press("ControlOrMeta+z");
    await expect(seed(sheet)).toHaveText(seedShelf);
    await passSaveDelay();
    await expect(sheet).toHaveAttribute("data-save-state", "saved");
    expect((await draft(other)).markdown).toBe(before.markdown);
    await expect(theirs.getByRole("listitem").last()).toHaveText(/ Another sentence\.$/);
    await tab.reload();
    await expect(sheet).toHaveAttribute("data-save-state", "saved");
    await expect(sheet.getByRole("listitem").last()).toHaveText(/ Another sentence\.$/);
  });
  await step("J9.9", async () => {
    await caret(seed(sheet));
    await tab.keyboard.press("ControlOrMeta+k");
    await tab.getByTestId("quick-improve").click();
    await state(sheet, "pending");
    const writer = await context.newPage(), theirs = await open(writer);
    await typeAtEnd(writer, " A newer sentence.");
    await passSaveDelay();
    await expect(theirs).toHaveAttribute("data-save-state", "saved");
    // The save can't merge an unreadable history. The newest saved copy itself is intact.
    await tab.evaluate(() => {
      const key = `chiri:document:${localStorage.getItem("chiri:current-document")}`;
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name) {
        const raw = get.call(this, name);
        return raw && name === key ? JSON.stringify({ ...JSON.parse(raw), sync: "unreadable" }) : raw;
      };
    });
    await tab.getByTestId("accept").click();
    await expect(tab.getByRole("banner").getByRole("alert")).toHaveText("A newer version was saved. Open this address in a new tab to see it.");
    await state(sheet, "pending");
    await expect(tab.getByTestId("reject")).toBeEnabled();
    const fresh = await context.newPage();
    await fresh.goto(tab.url());
    const savedSheet = fresh.getByTestId("editor");
    await expect(savedSheet).toHaveAttribute("data-save-state", "saved");
    await expect(savedSheet.getByRole("listitem").last()).toHaveText(/ A newer sentence\.$/);
    await tab.getByTestId("reject").click();
    await state(sheet, "idle");
  });
});

test("Stage 10: keys, long passages and small screens", async ({ page }) => {
  const editor = await open(page), prompt = page.getByTestId("prompt"), refine = page.getByTestId("refine");
  const removed = editor.getByRole("deletion"), added = editor.getByRole("insertion");
  const start = await draft(page);
  await step("J10.1", async () => {
    await page.keyboard.press("Tab");
    await expect(editor).toBeFocused();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(prompt).toBeFocused();
    await expect(editor.locator("mark").first()).toHaveText("A shelf for spare seeds");
    await expect(editor.locator("mark").last()).toHaveText(items[1]!);
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await expect(editor).toBeFocused();
    await send(page, "Improve");
    await state(editor, "pending");
    await expect(added).toHaveText(["Several", "can use", "Several"]); // The first is in the lead, which names “A number of”.
    await expect(refine).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(editor).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(refine).toBeFocused();
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await expect(editor.locator("ins, del")).toHaveCount(0);
    await send(page, "noop");
    await state(editor, "failed");
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    expect(await draft(page)).toEqual(start);
  });
  await step("J10.2", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await send(page, "Improve");
    await state(editor, "pending");
    await expect(page.getByRole("textbox", { name: "Document text" })).toBeVisible();
    await expect(page.getByRole("main").locator('[role="status"][aria-live="polite"]')).toHaveText("Suggestion ready: Demo mode: tightened the wording.");
    const group = page.getByRole("group", { name: "Suggestion", exact: true });
    await expect(group.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
    await expect(group.getByRole("button", { name: "Reject", exact: true })).toBeVisible();
  });
  await step("J10.3", async () => {
    const mark = page.getByRole("banner").getByText("Chiri", { exact: true });
    await mark.click();
    await expect(editor).not.toBeFocused();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(refine).toBeFocused();
    await mark.click();
    await expect(refine).not.toBeFocused();
    await page.keyboard.press("ControlOrMeta+Enter");
    await state(editor, "idle");
    await expect(seed(editor)).toHaveText(/^We can use the seed shelf/);
    await expect.poll(async () => (await draft(page)).revision).toBe(start.revision + 1);
  });
  /** One evaluation after the bar has settled: where the bar, the passage and its first change are. */
  const layout = async () => {
    await settled(editor);
    return page.evaluate(() => {
      const bar = document.querySelector(".action-bar")!, box = bar.getBoundingClientRect(), under = document.querySelector("header")!.getBoundingClientRect().bottom;
      const passage = document.querySelector('[data-testid="editor"] > p:has(del, ins)')!.getBoundingClientRect();
      const change = document.querySelector('[data-testid="editor"] :is(del, ins)')!.getClientRects()[0]!;
      return {
        fixed: getComputedStyle(bar).position === "fixed", atFoot: box.bottom <= innerHeight && box.bottom > innerHeight - 40,
        fullWidth: box.left === 0 && Math.round(box.right) === document.documentElement.clientWidth,
        firstChangeInView: change.top >= under && change.bottom <= box.top, passageInView: passage.top >= under && passage.bottom <= box.top,
      };
    });
  };
  await step("J10.4", async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    const banner = page.getByRole("banner");
    await expect.poll(async () => {
      const mark = (await banner.getByText("Chiri", { exact: true }).boundingBox())!, title = (await banner.getByText("A shelf for spare seeds", { exact: true }).boundingBox())!;
      return title.y >= mark.y + mark.height - 1;
    }).toBe(true);
    // Once from where the page stands, and once with the paragraph already low on screen: as low as it can end while the
    // bar asks without moving it, one gap above that bar, which the reply then makes taller.
    let lowest = 0;
    for (const low of [false, true]) {
      if (low) {
        await page.keyboard.press("Escape");
        await state(editor, "idle");
        // The shorter starter lead leaves too little page above the passage at 740 to reach the lowest spot; at 640 the docked bar, and that spot, stand 100px higher.
        await page.setViewportSize({ width: 360, height: 640 }); lowest -= 100;
        await seed(editor).evaluate((el, end) => scrollBy(0, el.getBoundingClientRect().bottom - end), lowest - 1);
        expect(Math.abs(await seed(editor).evaluate(el => el.getBoundingClientRect().bottom) - (lowest - 1))).toBeLessThan(1);
      }
      // Far across the line from the first click, which the editor would otherwise read as a double-click on a word.
      await (low ? caretAtEnd(seed(editor)) : caret(seed(editor)));
      const asked = await page.evaluate(() => scrollY);
      await page.keyboard.press("ControlOrMeta+k");
      await state(editor, "prompting");
      if (low) expect(await page.evaluate(() => scrollY)).toBe(asked);
      else {
        await settled(editor);
        lowest = await page.locator(".action-bar").evaluate(bar =>
          bar.getBoundingClientRect().top - parseFloat(getComputedStyle(bar.closest(".ProseMirror-widget")!).marginBlockStart));
      }
      await page.locator(".action-bar").getByRole("button", { name: "Tone", exact: true }).click();
      await page.getByTestId("quick-formal").click();
      await state(editor, "pending");
      await expect(added).toHaveCount(3);
      expect(await preview(seed(editor))).toBe("We can use the seed shelf adjacent to the kitchen door this spring. Several neighbors have contributed beans and peas in small paper bags. Collect a handful to start a row of your own.");
      expect(await layout(), low ? "with the paragraph low on screen" : "from where the page stood")
        .toEqual({ fixed: true, atFoot: true, fullWidth: true, firstChangeInView: true, passageInView: true });
    }
    // The page moved only by the overlap: the last line now ends where the bar begins.
    expect(await seed(editor).evaluate(el => document.querySelector(".action-bar")!.getBoundingClientRect().top - el.getBoundingClientRect().bottom)).toBeLessThan(1);
  });
  await step("J10.5", async () => {
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    await page.setViewportSize({ width: 1280, height: 720 });
    await seed(editor).click({ clickCount: 3, position: { x: 4, y: await lineY(seed(editor), 1) } });
    await expect.poll(() => copied(editor)).toMatch(/^We can use the seed shelf.* row of your own\.$/);
    const paragraph = await copied(editor);
    await caretAtEnd(seed(editor));
    for (let pasted = 0; pasted < 12; pasted++) await paste(editor, paragraph);
    await expect(seed(editor)).toHaveText(paragraph.repeat(13));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-shorten").click();
    await state(editor, "pending");
    await expect(removed).not.toHaveCount(0);
    expect(await layout()).toMatchObject({ fixed: false, atFoot: true, firstChangeInView: true, passageInView: false });
    expect(await page.evaluate(() => {
      scrollTo(0, document.body.scrollHeight);
      const bar = document.querySelector(".action-bar")!.getBoundingClientRect();
      return bar.top >= document.querySelector('[data-testid="editor"] > p:has(del, ins)')!.getBoundingClientRect().bottom && bar.bottom <= innerHeight;
    })).toBe(true);
    await page.mouse.wheel(0, -10_000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => page.evaluate(() => {
      const selection = getSelection();
      const line = selection?.getRangeAt(0).getClientRects()[0];
      const bar = document.querySelector(".action-bar")!, gap = parseFloat(getComputedStyle(bar).rowGap);
      return selection?.isCollapsed && !!line && line.top >= document.querySelector("header")!.getBoundingClientRect().bottom + gap &&
        line.bottom <= bar.getBoundingClientRect().top - gap;
    })).toBe(true);
  });
  await step("J10.6", async () => {
    const paperLighterThanInk = () => page.evaluate(() => {
      const brightness = (colour: string) => colour.match(/\d+/g)!.slice(0, 3).reduce((sum, channel) => sum + Number(channel), 0);
      const { backgroundColor, color } = getComputedStyle(document.body);
      return brightness(backgroundColor) > brightness(color);
    });
    expect(await page.evaluate(() => document.documentElement.dataset.theme ?? "system")).toBe("system");
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await paperLighterThanInk()).toBe(false);
    await page.emulateMedia({ colorScheme: "light" });
    expect(await paperLighterThanInk()).toBe(true);
  });
  await step("J10.7", async () => {
    const theme = page.getByRole("banner").getByRole("button", { name: "Theme", exact: true });
    const choice = (name: string) => page.getByRole("radio", { name, exact: true });
    const look = () => page.evaluate(() => ({
      theme: document.documentElement.dataset.theme ?? "system", desk: getComputedStyle(document.body).backgroundColor,
      pen: getComputedStyle(document.querySelector(".wordmark")!, "::before").backgroundColor,
      accept: getComputedStyle(document.querySelector('[data-testid="accept"]') ?? document.body).backgroundColor,
    }));
    await theme.click();
    for (const name of ["System", "Paper", "Slate", "Newsprint", "Lamplight"]) await expect(choice(name)).toBeVisible();
    await expect(choice("System")).toBeChecked();
    await state(editor, "pending");
    await choice("Lamplight").check();
    expect(await look()).toEqual({ theme: "lamplight", desk: "rgb(13, 21, 34)", pen: "rgb(233, 194, 131)", accept: "rgb(233, 194, 131)" });
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    expect(await look()).toMatchObject({ theme: "lamplight", desk: "rgb(13, 21, 34)" });
    await theme.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowUp");
    await expect(choice("Newsprint")).toBeFocused();
    await expect(choice("Newsprint")).toBeChecked();
    expect((await look()).theme).toBe("newsprint");
    for (const mod of ["Control", "Meta"]) {
      await page.keyboard.press(`${mod}+Enter`);
      await expect(choice("Newsprint")).toBeFocused();
    }
    await page.keyboard.press("Enter");
    await expect(choice("Newsprint")).toBeHidden();
    await expect(theme).toBeFocused();
    await theme.click();
    await choice("System").check();
    await page.keyboard.press("Escape");
    await expect(choice("System")).toBeHidden();
    expect((await look()).theme).toBe("system");
    // Following the system again: a dark system brings the night desk back.
    await page.emulateMedia({ colorScheme: "dark" });
    expect((await look()).desk).toBe("rgb(16, 22, 21)");
    await page.emulateMedia({ colorScheme: "light" });
  });
  await step("J10.8", async () => {
    await state(editor, "idle");
    const lastItem = editor.getByRole("listitem").last(), show = page.getByTestId("show");
    const release = await hold(page);
    let scrolled = 0;
    try {
      await caret(seed(editor), 2);
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByTestId("quick-shorten").click();
      await state(editor, "generating");
      await caretAtEnd(lastItem);
      await page.keyboard.type(" Noted.");
      scrolled = await page.evaluate(() => scrollY);
    } finally { release(true); }
    await state(editor, "pending");
    await settled(editor);
    // The page does not scroll; the bar above the list only takes its pending shape.
    expect(await page.evaluate(() => scrollY)).toBe(scrolled);
    await expect(lastItem).toBeInViewport({ ratio: 1 });
    expect(await layout()).toMatchObject({ firstChangeInView: false });
    await expect(show).toHaveText("Show change");
    await expect(show).toBeInViewport({ ratio: 1 });
    // On the decisions' row, just before Accept.
    const [offered, accept] = await Promise.all([show.boundingBox(), page.getByTestId("accept").boundingBox()]);
    expect(Math.abs(offered!.y - accept!.y)).toBeLessThan(0.5);
    expect(offered!.x + offered!.width).toBeLessThanOrEqual(accept!.x);
    await show.click();
    expect(await layout()).toMatchObject({ firstChangeInView: true });
    await expect(show).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Suggestion" })).toBeFocused();
    await caretAtEnd(seed(editor));
    await page.keyboard.type(" Edited.");
    await state(editor, "stale");
    await expect(page.getByTestId("refine")).toBeEnabled();
    await frames(page);
    expect(await layout()).toMatchObject({ firstChangeInView: false });
    await expect(show).toHaveCount(0);
    await page.keyboard.press("Escape");
    await state(editor, "idle");

    const instructions = editor.getByRole("paragraph").first();
    const releaseAbove = await hold(page);
    try {
      await caret(instructions);
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByTestId("quick-shorten").click();
      await state(editor, "generating");
      await page.mouse.wheel(0, 10_000);
      await expect(lastItem).toBeInViewport();
      await caretAtEnd(lastItem);
      await page.keyboard.type(" More notes.");
    } finally { releaseAbove(true); }
    await state(editor, "pending");
    await expect(editor).toBeFocused();
    await expect(lastItem).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("accept")).not.toBeInViewport();
    await expect(show).toHaveText("Show change");
    await expect(show).toBeInViewport({ ratio: 1 });
    const floating = (await show.boundingBox())!;
    await page.mouse.click(floating.x + floating.width / 2, floating.y + floating.height / 2);
    await page.keyboard.press("Tab");
    await expect(show).toHaveCount(0);
    await expect(page.getByTestId("accept")).toBeFocused();
    await settled(editor);
    expect(await editor.evaluate(el => {
      const change = el.querySelector("del, ins")!;
      const text = document.createTreeWalker(change, NodeFilter.SHOW_TEXT).nextNode();
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      const line = (text ? range : change).getClientRects()[0]!;
      return line.top >= document.querySelector("header")!.getBoundingClientRect().bottom &&
        line.bottom <= document.querySelector(".action-bar")!.getBoundingClientRect().top;
    })).toBe(true);
  });
  await step("J10.9", async () => {
    await page.keyboard.press("Escape");
    await state(editor, "idle");
    const lead = editor.getByRole("paragraph").first();
    await caret(lead);
    // The lead's first three words as they stand: J10.3 accepted an Improve of the whole note, the lead's named words too.
    const words = (await lead.innerText()).split(" ").slice(0, 3).join(" ");
    expect(words).toBe("Select Several below");
    for (let selecting = 0; selecting < words.length; selecting++) await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => selected(page)).toBe(words);
    await expect(page.getByTestId("ask")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("ask")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(prompt).toBeFocused();
    await page.keyboard.press("Escape");
    await state(editor, "idle");
  });
});

test("Stage 11: choose a model", async ({ page }) => {
  const luna = { id: "openai/gpt-6-luna", name: "GPT Luna" };
  const haiku = { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5" };
  await page.route("**/api/models", route => route.fulfill({ json: { provider: "OpenRouter", default: luna.id, models: [luna, haiku] } }));
  await page.route("**/api/suggestions", async route => {
    // Exercise the real demo edit with the selected model stubbed only at the HTTP boundary.
    const { model, ...request } = route.request().postDataJSON();
    expect(model).toBe(haiku.id);
    const response = await route.fetch({ postData: request }), { suggestion } = await response.json();
    await route.fulfill({ response, json: { suggestion: { ...suggestion, model } } });
  });
  await step("J11.4", async () => {
    const editor = await open(page), passage = seed(editor);
    const menu = page.getByRole("button", { name: luna.name, exact: true });
    const group = page.getByRole("group", { name: "Model", exact: true });
    await menu.click();
    await expect(group.getByRole("radio", { name: luna.name, exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    const radio = group.getByRole("radio", { name: haiku.name, exact: true });
    await expect(radio).toBeFocused();
    await expect(group.getByText("Passed nearly all our test edits", { exact: true })).toBeVisible();
    await expect(radio).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: haiku.name, exact: true })).toBeFocused();
    await caret(passage);
    await send(page, "Improve");
    await state(editor, "pending");
    const reason = await page.locator("#suggestion-reason").textContent();
    expect(reason).toMatch(/^Claude Haiku 5\.5 · .+/);
    await expect(page.getByTestId("refine")).toHaveAccessibleDescription(reason!);
    await passage.click();
    await page.keyboard.type("x");
    await state(editor, "stale");
    const notice = `${outOfDate} · ${haiku.name}`;
    await expect(page.getByTestId("refine")).toHaveAccessibleDescription(notice);
    await expect(page.locator("main").getByRole("status").filter({ hasText: outOfDate })).toHaveText(notice);
  });
});

test("Stage 12: documents by address", async ({ page, context }) => {
  await context.route("**/api/collaboration/**", route => route.abort()); // The refusal and discard in J12.5 are this tab's alone.
  const editor = await open(page), header = page.getByRole("banner"), main = page.getByRole("main");
  const heard = page.getByTestId("announcement");
  const waiting = "Waiting for the document. You can edit when a writer with a copy opens it.";
  const missingSheet = main.getByRole("heading", { name: waiting });
  const address = new URL(page.url()).pathname, missing = address.slice(0, -1) + (address.endsWith("0") ? "1" : "0");
  const line = editor.getByRole("paragraph").filter({ hasText: "We utilize very clear words." });
  let seedSwap = "", second: Page | undefined;
  await step("J12.1", async () => {
    expect(address).toMatch(/^\/d\/[0-9a-f-]{36}$/);
    expect(address.startsWith("/d/")).toBe(true);
    await expect(page).toHaveTitle("A shelf for spare seeds - Chiri");
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    expect(new URL(page.url()).pathname).toBe(address);
    const other = await context.newPage();
    await open(other);
    expect(new URL(other.url()).pathname).toBe(address);
    await expect(other.getByTestId("editor").getByRole("heading", { level: 1 })).toHaveText("A shelf for spare seeds");
    await other.close();
  });
  await step("J12.2", async () => {
    const before = await page.evaluate(() => Object.keys(localStorage).sort());
    await page.goto(missing);
    await expect(missingSheet).toBeVisible();
    await expect(main.locator('[data-collab="waiting"]')).toBeVisible();
    await expect(header.getByText(waiting, { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`${waiting} - Chiri`);
    expect(await missingSheet.evaluate(el => ["ctrlKey", "metaKey"].map(mod => el.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", [mod]: true, bubbles: true, cancelable: true }),
    )))).toEqual([true, true]);
    expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(before);
  });
  await step("J12.3", async () => {
    await main.getByRole("button", { name: "New document", exact: true }).click();
    await expect(page).not.toHaveURL(missing);
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    seedSwap = new URL(page.url()).pathname;
    expect(seedSwap).toMatch(/^\/d\/[0-9a-f-]{36}$/);
    expect(seedSwap).not.toBe(address);
    await expect(editor).toHaveText("");
    await expect(editor).toBeFocused();
    await expect(header.getByText("Untitled document", { exact: true })).toBeVisible();
    await expect(page).toHaveTitle("Untitled document - Chiri");
    await page.keyboard.type("# Seed swap");
    await page.keyboard.press("Enter");
    await page.keyboard.type("We utilize very clear words.");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(header.getByText("Seed swap", { exact: true })).toBeVisible();
    await expect(page).toHaveTitle("Seed swap - Chiri");
  });
  await step("J12.4", async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    const caretAt = await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.from);
    await page.goBack();
    await expect(missingSheet).toBeVisible();
    await expect(heard).toHaveText(`Saved “Seed swap”. Closed the suggestion in “Seed swap”. ${waiting}`);
    await page.goForward();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    expect(new URL(page.url()).pathname).toBe(seedSwap);
    await expect(heard).toHaveText("Opened “Seed swap”.");
    await state(editor, "idle");
    await expect(editor.locator("ins, del, .action-bar")).toHaveCount(0);
    await expect(line).toHaveText("We utilize very clear words.");
    await expect(editor).toBeFocused();
    expect(await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.from)).toBe(caretAt);
  });
  await step("J12.5", async () => {
    second = await context.newPage();
    await second.goto(seedSwap);
    const there = second.getByTestId("editor");
    await expect(there).toHaveAttribute("data-save-state", "saved");
    await caretAtEnd(there.getByRole("paragraph").filter({ hasText: "We utilize very clear words." }));
    await second.keyboard.type(" Bring envelopes.");
    await expect(there).toHaveAttribute("data-save-state", "saved");
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("chiri:document:")) throw new DOMException("Full", "QuotaExceededError");
        set.call(this, key, value);
      };
    });
    await caretAtEnd(line);
    await page.keyboard.type(" Mine.");
    await expect(editor).toHaveAttribute("data-save-state", "unavailable");
    await expect(header.getByRole("alert")).toHaveText(cannotSave);
    await page.goBack();
    const guard = header.getByRole("group", { name: "This draft has edits that are not saved." });
    await expect(guard).toBeVisible();
    await expect(line).toHaveText("We utilize very clear words. Mine.");
    const stay = guard.getByRole("button", { name: "Stay" }), leave = guard.getByRole("button", { name: "Leave without saving" });
    await expect(stay).toBeFocused();
    await expect(leave).toBeVisible();
    for (const key of ["ControlOrMeta+k", "ControlOrMeta+Enter", "ControlOrMeta+o"]) {
      await page.keyboard.press(key);
      await expect(stay).toBeFocused();
    }
    await page.keyboard.press("Shift+Tab");
    await expect(leave).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(stay).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(guard).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(seedSwap);
    await expect(line).toHaveText("We utilize very clear words. Mine.");
  });
  await step("J12.6", async () => {
    await page.goBack();
    await header.getByRole("button", { name: "Leave without saving" }).click();
    await expect(missingSheet).toBeVisible();
    await expect(heard).toHaveText(`Left “Seed swap” without saving. ${waiting}`);
  });
  await step("J12.7", async () => {
    await header.getByRole("link", { name: "Chiri", exact: true }).click();
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(page).toHaveURL(seedSwap);
    await expect(header.getByText("Seed swap", { exact: true })).toBeVisible();
    await expect(line).toHaveText("We utilize very clear words. Bring envelopes.");
    await expect(heard).toHaveText("Opened “Seed swap”.");
    const original = await draft(page), blocks = await editor.locator(":scope > *").count();
    await page.goto(missing);
    await expect(missingSheet).toBeVisible();
    await header.getByRole("link", { name: "Chiri", exact: true }).focus();
    await page.keyboard.down("Enter");
    await expect(editor).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(editor.locator(":scope > *")).toHaveCount(blocks);
    expect(await draft(page)).toEqual(original);
    await second!.close();
  });
  await step("J12.8", async () => {
    const blocked = await context.newPage();
    await blocked.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } }));
    await blocked.goto(seedSwap);
    await expect(blocked.getByRole("main").getByRole("heading", { name: "Can't read documents in this browser." })).toBeVisible();
    await expect(blocked.getByRole("main")).not.toContainText("Documents are kept in the browser that wrote them.");
    await blocked.close();
  });
});

test("Stage 13: finding and making documents", async ({ page, context, browser }) => {
  const editor = await open(page), header = page.getByRole("banner"), heard = page.getByTestId("announcement");
  const control = header.getByRole("button", { name: /^Document, / });
  const slip = page.getByRole("dialog", { name: "Documents", exact: true });
  const list = slip.getByRole("listbox", { name: "Other documents" }), marked = list.getByRole("option", { selected: true });
  const row = (words: string) => list.getByRole("option").filter({ hasText: words });
  const address = () => new URL(page.url()).pathname, starter = address();
  const caretNow = () => editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.from);
  const opened = async (at: string) => {
    await expect(page).toHaveURL(at);
    await expect(editor).toHaveAttribute("data-save-state", "saved");
  };
  let seedSwap = "", letter = "", blank = "", caretInNote = 0;
  await step("J13.1", async () => {
    await expect(header.getByRole("button", { name: "Document, A shelf for spare seeds", exact: true })).toHaveText("A shelf for spare seeds");
    await caretAtEnd(seed(editor));
    caretInNote = await caretNow();
    await page.keyboard.press("ControlOrMeta+o");
    await expect(slip.getByRole("combobox", { name: "Find a document, or name a new one" })).toBeFocused();
    await expect(slip.getByText("Ctrl/⌘ O", { exact: true })).toBeVisible();
    await expect(slip.getByText("A shelf for spare seeds", { exact: true })).toBeVisible();
    await expect(slip.getByText("This document", { exact: true })).toBeVisible();
    await expect(slip.getByText("No other documents yet.")).toBeVisible();
    await expect(list.getByRole("option")).toHaveText(["New document"]);
    await expect(marked).toHaveText("New document");
  });
  await step("J13.2", async () => {
    await page.keyboard.down("Enter");
    await expect(page).not.toHaveURL(starter);
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    seedSwap = address();
    expect(seedSwap).toMatch(/^\/d\/[0-9a-f-]{36}$/);
    await expect(editor).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(editor.locator(":scope > *")).toHaveCount(1);
    const title = editor.getByRole("heading", { level: 1 });
    await expect(title).toHaveText("");
    expect(await title.evaluate(heading => getComputedStyle(heading).borderBottomStyle)).toBe("dashed");
    // The title line is drawn, not written: the new document is still empty at revision 0.
    expect(await draft(page)).toMatchObject({ markdown: "", revision: 0 });
    await expect(control).toHaveText("Untitled document");
    await expect(page).toHaveTitle("Untitled document - Chiri");
    await page.keyboard.type("Seed swap");
    await page.keyboard.press("Enter");
    await page.keyboard.type("We utilize very clear words.");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await expect(title).toHaveText("Seed swap");
    await expect(control).toHaveText("Seed swap");
    expect((await draft(page)).markdown).toBe("# Seed swap\n\nWe utilize very clear words.");
  });
  await step("J13.3", async () => {
    await page.keyboard.press("ControlOrMeta+o");
    await expect(list.getByRole("option")).toHaveText(["A shelf for spare seedsJust now", "New document"]);
    await expect(marked).toHaveText("A shelf for spare seedsJust now");
    await page.keyboard.press("Enter");
    await opened(starter);
    await expect(editor).toBeFocused();
    expect(await caretNow()).toBe(caretInNote);
    await expect(heard).toHaveText("Saved “Seed swap”. Opened “A shelf for spare seeds”.");
  });
  await step("J13.4", async () => {
    const before = await draft(page);
    await page.keyboard.press("ControlOrMeta+o");
    await page.keyboard.type("SWAP");
    await expect(list.getByRole("option").first()).toHaveText(/^Seed swap/);
    await expect(row("Seed swap")).toHaveCount(1);
    await expect(row("A shelf for spare seeds")).toHaveCount(0);
    await expect(marked).toHaveText(/^Seed swap/);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("swäp");
    await expect(marked).toHaveText(/^Seed swap/);
    await page.keyboard.press("Escape");
    await expect(slip).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(await caretNow()).toBe(caretInNote);
    expect(await draft(page)).toEqual(before);
    await expect(page).toHaveURL(starter);
  });
  await step("J13.5", async () => {
    await page.keyboard.press("ControlOrMeta+o");
    await page.keyboard.type("Letter to the council");
    await expect(slip.getByText("No document has that name.")).toBeVisible();
    const named = list.getByRole("option", { name: "New document “Letter to the council”", exact: true });
    await expect(named).toHaveAttribute("aria-selected", "false");
    await expect(named.getByText("↓ Enter")).toBeVisible();
    await page.keyboard.press("Enter");
    await frames(page);
    await expect(slip).toBeVisible();
    await expect(page).toHaveURL(starter);
    await page.keyboard.press("ArrowDown");
    await expect(named).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(starter);
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    letter = address();
    await expect(editor.getByRole("heading", { level: 1 })).toHaveText("Letter to the council");
    await expect(page).toHaveTitle("Letter to the council - Chiri");
    expect(await editor.evaluate(el => {
      const { selection: { $from }, doc } = (el as TiptapEditorHTMLElement).editor!.state;
      return [doc.childCount, $from.index(0), $from.parent.type.name, $from.parent.content.size];
    })).toEqual([2, 1, "paragraph", 0]);
  });
  await step("J13.6", async () => {
    await page.keyboard.press("ControlOrMeta+o");
    await expect(marked).toHaveText(/^A shelf for spare seeds/);
    await page.keyboard.press("ArrowUp");
    await expect(marked).toHaveText("New document");
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(letter);
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    blank = address();
    await expect(control).toHaveText("Untitled document");
    await page.keyboard.press("ControlOrMeta+o");
    await expect(marked).toHaveText(/^Letter to the council/);
    await expect(list.getByRole("option")).toHaveCount(4);
    await page.keyboard.press("Enter");
    await opened(letter);
    await page.keyboard.press("ControlOrMeta+o");
    await expect(marked).toHaveCount(1);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await opened(blank);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(key => /^chiri:document:[^:]+$/.test(key)).length)).toBe(4);
  });
  await step("J13.7", async () => {
    await page.keyboard.press("ControlOrMeta+o");
    await page.keyboard.type("Seed swap");
    await expect(marked).toHaveText(/^Seed swap/);
    await page.keyboard.press("Enter");
    await opened(seedSwap);
    const title = editor.getByRole("heading", { level: 1 });
    await caretAtEnd(title);
    for (let left = "Seed swap".length; left > 0; left--) await page.keyboard.press("Backspace");
    await expect(control).toHaveText("Untitled document");
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await page.keyboard.press("ControlOrMeta+o");
    await row("A shelf for spare seeds").click();
    await opened(starter);
    await page.keyboard.press("ControlOrMeta+o");
    const untitled = row("We utilize very clear words.");
    await expect(untitled).toContainText("Untitled document");
    await expect(untitled).toHaveAccessibleName(/^Untitled document ?: We utilize very clear words\./);
    await page.keyboard.type("clear words");
    await expect(list.getByRole("option")).toHaveCount(2);
    await expect(marked).toContainText("We utilize very clear words.");
    await page.keyboard.press("Escape");
    await expect(slip).toHaveCount(0);
  });
  await step("J13.8", async () => {
    await caret(seed(editor));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await state(editor, "pending");
    await page.keyboard.press("ControlOrMeta+o");
    await expect(slip.getByText("Leaving drops the suggestion. The text stays as it is.")).toBeVisible();
    const original = await draft(page), blocks = await editor.locator(":scope > p").count();
    await page.keyboard.down("Control");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Control");
    await page.keyboard.press("Escape");
    await expect(slip).toHaveCount(0);
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(editor.locator(":scope > p")).toHaveCount(blocks);
    expect(await draft(page)).toEqual(original);
    await state(editor, "pending");
    await page.keyboard.press("Escape");
    await state(editor, "idle");
  });
  await step("J13.9", async () => {
    const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    const tab = await phone.newPage();
    await open(tab);
    await tab.getByRole("banner").getByRole("button", { name: /^Document, / }).tap();
    const docked = tab.getByRole("dialog", { name: "Documents", exact: true });
    await expect(docked).toBeFocused();
    // Measured once the dock has arrived.
    expect(await docked.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
      const box = el.getBoundingClientRect();
      return [box.left, box.width, Math.round(box.bottom)];
    })).toEqual([0, 360, 740]);
    await expect(docked.getByRole("option", { selected: true })).toHaveCount(0);
    await expect(docked.getByRole("combobox")).not.toBeFocused();
    await tab.touchscreen.tap(180, 200);
    await expect(docked).toHaveCount(0);
    const text = tab.getByTestId("editor"), original = await draft(tab), blocks = await text.locator(":scope > *").count();
    await text.locator(":scope > p").first().tap();
    await tab.getByRole("banner").getByRole("button", { name: /^Document, / }).tap();
    await expect(docked).toBeFocused();
    await tab.keyboard.down("Enter");
    await expect(docked.getByRole("combobox")).toBeFocused();
    await tab.keyboard.press("Escape");
    await expect(text).toBeFocused();
    await tab.keyboard.down("Enter");
    await tab.keyboard.up("Enter");
    await expect(text.locator(":scope > *")).toHaveCount(blocks);
    expect(await draft(tab)).toEqual(original);
    await phone.close();
  });
  await step("J13.10", async () => {
    // As this browser keeps them: one saved yesterday, and one saved before save times were kept.
    await page.evaluate(day => {
      const record = (id: string, markdown: string) => ({ id, revision: 0, markdown });
      localStorage.setItem("chiri:document:11111111-1111-4111-8111-111111111111",
        JSON.stringify({ ...record("11111111-1111-4111-8111-111111111111", "# Seed order\n\nPeas."), savedAt: Date.now() - day }));
      localStorage.setItem("chiri:document:22222222-2222-4222-8222-222222222222", JSON.stringify(record("22222222-2222-4222-8222-222222222222", "# Garden plan")));
    }, 86_400_000);
    await page.keyboard.press("ControlOrMeta+o");
    await expect(row("Seed order")).toHaveText("Seed orderYesterday");
    await expect(row("Garden plan")).toHaveText("Garden planEarlier");
    await page.keyboard.press("Escape");
    const empty = await browser.newPage();
    await empty.goto(`/d/${starter.slice(3, -1)}${starter.endsWith("0") ? "1" : "0"}`);
    await expect(empty.getByRole("main").getByRole("heading", { name: "Waiting for the document. You can edit when a writer with a copy opens it." })).toBeVisible();
    await empty.keyboard.press("ControlOrMeta+o");
    await expect(empty.getByRole("dialog", { name: "Documents", exact: true }).getByText("No documents yet.")).toBeVisible();
    await empty.close();
    // Slow to come: another tab holds this browser's documents while this page opens them.
    const holder = await context.newPage();
    await holder.goto(starter);
    await expect(holder.getByTestId("editor")).toHaveAttribute("data-save-state", "saved");
    await holder.evaluate(() => { void navigator.locks.request("chiri:documents", () => new Promise(resolve => { (window as { release?: unknown }).release = resolve; })); });
    await page.reload();
    await expect(editor).toHaveAttribute("data-save-state", "opening");
    await page.keyboard.press("ControlOrMeta+o");
    await expect(slip.getByRole("status").filter({ hasText: "Loading documents" })).toBeAttached();
    await expect(list.locator("[aria-busy=true] > [aria-hidden=true]")).toHaveCount(3);
    await expect(marked).toHaveCount(0);
    await holder.evaluate(() => (window as unknown as { release: () => void }).release());
    // Once the list and this note are in, the others show, and the note itself is not among them.
    await expect(row("Garden plan")).toBeVisible();
    await expect(row("A shelf for spare seeds")).toHaveCount(0);
    await holder.close();
    await page.keyboard.press("Escape");
    // Unreadable: this browser refuses to name what its storage holds.
    await expect(editor).toHaveAttribute("data-save-state", "saved");
    await page.evaluate(() => { Storage.prototype.key = () => { throw new DOMException("Denied", "SecurityError"); }; });
    await page.keyboard.press("ControlOrMeta+o");
    await expect(slip.getByText("Can't read documents in this browser.")).toBeVisible();
    await expect(marked).toHaveText("New document");
  });
});

test("Stage 14: writing together", async ({ page, context, browser }) => {
  // Each browser is given Blue or Green as its ink; the walk fixes which is which so that the colours it checks are exact.
  await context.addInitScript(() => localStorage.setItem("chiri:writer", "Blue"));
  // Chromium's offline mode leaves an open event stream alone: J14.6 ends it as a stopped server does, with its error event.
  await context.addInitScript(() => {
    const streams: EventSource[] = [];
    Object.assign(window, { streams });
    window.EventSource = class extends window.EventSource {
      constructor(...args: ConstructorParameters<typeof EventSource>) { super(...args); streams.push(this); }
    };
  });
  const invite = "Anyone with this link can edit this document.";
  const editor = await open(page), header = page.getByRole("banner"), line = header.locator("[data-connection]"), heard = page.getByTestId("presence");
  const link = header.getByRole("button", { name: "Copy link", exact: true });
  const linkFeedback = header.locator('[aria-live="polite"][aria-atomic="true"]');
  // Each writer's entry and the other writers' marks, as the roster of the header holds them.
  const roster = (where: Page) => where.getByRole("banner").getByRole("list", { name: "Writers here" });
  const mine = (where: Page) => roster(where).locator("li[data-own] > button"), pens = (where: Page) => roster(where).locator("li[data-other]:not([data-overflow]) > button");
  let address = "";
  await step("J14.1", async () => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await expect(editor).toHaveAttribute("data-collab", "connected");
    await expect(mine(page)).toContainText("You as Guest");
    await expect(mine(page)).toContainText("Add your name");
    await expect(line.locator("[data-alone]")).toHaveText("Just you so far.");
    await expect(link).toHaveAccessibleDescription(invite);
    await expect(header.locator("[data-save]")).toHaveText("Saved");
    await expect(line.locator("[data-save]")).toHaveCount(0);
    for (let i = 0; i < 12 && !await link.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(linkFeedback.filter({ hasText: "Link copied." })).toBeVisible();
    await expect(header.getByRole("button", { name: /^Document, / })).toHaveAttribute("aria-expanded", "false");
    address = await page.evaluate(() => navigator.clipboard.readText());
    expect(address).toBe(page.url());
    await page.evaluate(() => {
      const write = navigator.clipboard.writeText;
      navigator.clipboard.writeText = async () => {
        navigator.clipboard.writeText = write;
        throw new DOMException("Clipboard access denied", "NotAllowedError");
      };
    });
    await page.keyboard.press("Enter");
    await expect(linkFeedback.filter({ hasText: "Couldn't copy the link. Copy it from the address bar." })).toBeVisible();
    // The entry invites a name in place; the first key goes into its field.
    await mine(page).click();
    const field = page.getByRole("dialog", { name: "Your name" }).getByLabel("Your name");
    await expect(field).toBeFocused();
    await expect(page.getByRole("dialog", { name: "Your name" })).toContainText("Everyone here sees it. This browser keeps it.");
    await page.keyboard.type("Ana");
    await page.getByRole("button", { name: "Set name" }).click();
    await expect(mine(page)).toHaveText("You as Ana");
  });
  const guest = await browser.newContext();
  try {
    await guest.addInitScript(() => localStorage.setItem("chiri:writer", "Green"));
    const other = await guest.newPage(), theirs = other.getByTestId("editor");
    await step("J14.2", async () => {
      await other.goto(address);
      await expect(theirs).toHaveAttribute("data-collab", "connected");
      await expect(seed(theirs)).toHaveText(seedShelf);
      await expect(pens(page)).toHaveCount(1);
      await expect(pens(page).locator("bdi")).toHaveText("Guest");
      await expect(pens(page)).toHaveAttribute("data-tone", "green");
      await expect(mine(other)).toContainText("You as Guest");
      await expect(pens(other).locator("bdi")).toHaveText("Ana");
      await expect(link).toHaveCount(0);
      await expect(mine(page)).toBeFocused();
      await expect(heard).toHaveText("Guest joined. Editing with Guest.");
      await expect(other.getByTestId("presence")).toHaveText("Editing with Ana.");
    });
    const mark = editor.locator(".writer-caret");
    await step("J14.3", async () => {
      await caret(seed(theirs));
      for (let i = 0; i < 6; i++) await other.keyboard.press("Shift+ArrowRight");
      await expect(editor.locator(".writer-selection")).toHaveText("We are");
      await expect(mark).toHaveAttribute("data-writer", "Guest");
      const label = mark.locator(".writer-flag");
      await expect(label).toBeVisible();
      expect(await label.evaluate(el => [getComputedStyle(el, "::after").content, el.getBoundingClientRect().bottom - el.parentElement!.getBoundingClientRect().top])).toEqual(['"Guest"', 0]);
      await other.keyboard.press("ArrowRight");
      for (const key of " too") {
        await other.keyboard.type(key);
        await expect.poll(() => mark.evaluate(el => document.getAnimations().filter(animation => {
          const target = (animation.effect as KeyframeEffect).target;
          return target === el || !!target?.closest(".writer-selection");
        }).length)).toBe(0);
      }
      await expect(seed(editor)).toHaveText(seedShelf.replace("We are", "We are too"));
      await expect(label).toBeHidden();
      const pen = (await mark.boundingBox())!;
      await page.mouse.move(pen.x + 1, pen.y + pen.height / 2);
      await expect(label).toBeVisible();
    });
    await step("J14.4", async () => {
      await caret(editor.getByRole("heading"));
      await page.keyboard.press("ControlOrMeta+a");
      const words = await copied(editor);
      expect(words).toContain("We are too able to make use of the seed shelf");
      expect(words).not.toContain("Guest");
      expect(await editor.ariaSnapshot()).not.toContain("Guest");
      await mine(other).click();
      await expect(other.getByRole("dialog", { name: "Your name" }).getByLabel("Your name")).toBeFocused();
      await other.keyboard.type("Mina");
      await other.getByRole("button", { name: "Set name" }).click(); await other.keyboard.press("ArrowRight");
      await expect(mine(other)).toHaveText("You as Mina");
      await expect(pens(page).locator("bdi")).toHaveText("Mina");
      await expect(heard).toHaveText("Guest is now Mina. Editing with Mina.");
      await expect(mark).toHaveAttribute("data-writer", "Mina");
      const selection = () => editor.evaluate(el => { const { from, to } = (el as TiptapEditorHTMLElement).editor!.state.selection; return [from, to]; });
      const own = await selection();
      await pens(page).click();
      await expect(mark).toBeInViewport(); expect(await selection()).toEqual(own);
      await page.keyboard.press("ArrowLeft"); await expect(editor).toBeFocused();
      await expect(pens(page)).toHaveAttribute("aria-label", "Go to Mina");
      // A writer who has left the text has no caret to go to, and the mark says so.
      await other.getByRole("button", { name: "Theme" }).click(); await other.keyboard.press("Escape");
      await expect(pens(page)).toHaveAttribute("aria-label", "Mina — no caret in the text");
      await expect(mine(page)).toHaveAttribute("title", "Change your name");
    });
    await step("J14.5", async () => {
      await guest.close();
      await expect(line.locator("[data-alone]")).toHaveText("Just you so far.");
      await expect(link).toHaveAccessibleDescription(invite);
      await expect(heard).toHaveText("Mina left. Just you so far.");
      await expect(mark).toHaveCount(0);
      await expect(editor.locator(".writer-selection")).toHaveCount(0);
    });
  } finally { await guest.close().catch(() => {}); }
  await step("J14.6", async () => {
    await context.setOffline(true);
    await page.evaluate(() => { for (const stream of (window as unknown as { streams: EventSource[] }).streams) stream.dispatchEvent(new Event("error")); });
    await expect(line).toHaveText("Reconnecting. Keep writing. We'll try to send your saved edits.");
    await expect(roster(page)).toHaveCount(0); // While the connection is down nobody is shown as here.
    await expect(line).toHaveText("Offline. Keep writing. We'll try to send your saved edits when you reconnect.", { timeout: 10_000 });
    await expect(line).toHaveCSS("font-weight", "550");
    await caretAtEnd(editor.getByRole("listitem").last());
    await page.keyboard.type(" Kept.");
    await expect(editor.getByRole("listitem").last()).toHaveText(`${items[1]} Kept.`);
    await expect(header.locator("[data-save]")).toHaveText("Saved");
    await context.setOffline(false);
    await expect(line.locator("[data-alone]")).toHaveText("Just you so far.", { timeout: 20_000 });
    await expect(link).toHaveAccessibleDescription(invite);
  });
});
