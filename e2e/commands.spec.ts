import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { commandCopy, copy } from "../src/adapters/inbound/editor/copy";
import { asked, connected, editor as writing, marks, pair } from "./collaboration-helpers";
import { selectText } from "./select-text";

// AI-6: "/" gives the co-author a command by name, in the manuscript and in Ask AI's own fields, and the tone choices are
// commands too. Keys are pressed straight after each change of state, as a writer presses them.

const seedShelf = "We are able to make use of the seed shelf by the kitchen door this spring. A number of neighbors have left beans and peas in small paper bags. Take a handful in order to start a row of your own.";
const editor = (page: Page) => page.getByTestId("editor");
const state = (page: Page, name: string) => expect(editor(page)).toHaveAttribute("data-session-state", name);
const seed = (page: Page) => editor(page).getByRole("paragraph").filter({ hasText: "seed shelf by" });
const field = (page: Page) => page.getByRole("combobox");
const options = (page: Page) => page.getByRole("listbox", { name: copy["commands.label"] }).getByRole("option");
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!).markdown as string);
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString());
const named = (ids: (keyof typeof commandCopy)[]) => ids.map(id => new RegExp(`^${commandCopy[id].label}/${id}`));

async function open(page: Page) {
  await page.goto("/");
  await expect(editor(page)).toHaveAttribute("data-save-state", "saved");
  // Selecting within a frame of load loses the bubble menu in development (Strict Mode's delayed cleanup).
  await page.waitForTimeout(400);
}

/** A new empty line under the seed-shelf paragraph, with the caret on it. */
async function emptyLine(page: Page) {
  const block = editor(page).locator(":scope > p").nth(1), { width, height } = (await block.boundingBox())!;
  await block.click({ position: { x: width - 3, y: height - 3 } });
  await page.keyboard.press("Enter");
  await expect(editor(page).locator(":scope > p").nth(2)).toHaveText("");
}

/** The line under the seed-shelf paragraph; while it is asked about, a mark holds it. */
const line = (page: Page) => editor(page).locator("p").nth(2);
/** Select words in a block, whatever comes before them in it (another writer's caret, say). */
const selectWords = (block: ReturnType<Page["locator"]>, words: string) => block.evaluate((el, words) => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const at = node.textContent!.indexOf(words);
    if (at >= 0) return void getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
  }
  throw new Error("Words not found");
}, words);

test("on an empty line, / lists the commands for an empty line; typing narrows them and Enter runs one", async ({ page }) => {
  await open(page);
  const before = await stored(page), sent = asked(page);
  await emptyLine(page);
  await page.keyboard.type("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("/");
  await expect(field(page)).toHaveAttribute("aria-expanded", "true");
  await expect(field(page)).toHaveAttribute("placeholder", copy["ask.idea"]);
  await expect(options(page)).toHaveText(named(["continue", "summary", "outline"]));
  // A screen reader hears the list open: a polite status says how many commands it holds.
  await expect(page.getByRole("status").filter({ hasText: copy["commands.count"].replace("{count}", "3") })).toHaveCount(1);
  // Demo mode has no rule for these: each says so before anyone waits for an answer.
  for (const option of await options(page).all()) await expect(option).toContainText(copy["commands.needsKey"]);
  await expect(page.getByRole("listbox").getByRole("group", { name: copy["commands.write"] })).toBeVisible();
  await expect(line(page)).toHaveText("");
  await page.keyboard.type("su");
  await expect(field(page)).toHaveValue("/su");
  await expect(options(page)).toHaveText(named(["summary"]));
  await expect(page.getByRole("status").filter({ hasText: copy["commands.countOne"].replace("{count}", "1") })).toHaveCount(1);
  await expect(field(page)).toHaveAttribute("aria-activedescendant", (await options(page).first().getAttribute("id"))!);
  await page.keyboard.press("Enter");
  await state(page, "failed");
  expect(sent.map(request => request.instruction)).toEqual(["/summary"]);
  await expect(page.getByTestId("failure-message")).toHaveText(copy.noChange);
  await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode has no rule for /summary; an API key enables real suggestions.");
  await expect(page.getByRole("combobox", { name: copy["ask.rephrase"] })).toHaveValue("/summary");
  await page.keyboard.press("Escape");
  await state(page, "idle");
  // The next letter is the line's first: what is stored there is that letter, never a slash.
  await page.keyboard.type("z");
  await expect.poll(() => stored(page)).toBe(before.replace("own.\n\n", "own.\n\nz\n\n"));
});

test("a slash that arrives as text alone, as from a phone keyboard or an input method, opens the list too", async ({ page }) => {
  await open(page);
  await emptyLine(page);
  await page.keyboard.insertText("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("/");
  await expect(options(page)).toHaveCount(3);
  await expect(line(page)).toHaveText("");
  await page.keyboard.insertText("out");
  await expect(options(page)).toHaveText(named(["outline"]));
});

test("over selected words a slash is a slash while a suggestion is open and while saving is refused; after a code mark too", async ({ page }) => {
  await open(page);
  const item = editor(page).getByRole("listitem").first();
  await selectText(seed(page), "A number of");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(page, "pending");
  // With no suggestion open these words would open Ask; with one open the slash replaces them.
  await selectText(item.getByRole("paragraph"), "variety");
  await page.keyboard.type("/");
  await expect(item).toHaveText("Write the / on the bag.");
  await state(page, "pending");
  await page.getByTestId("reject").click();
  await state(page, "idle");

  // Storage that refuses every write, as a full quota does: saving is blocked, and Ask with it.
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); }; });
  await selectText(item.getByRole("paragraph"), "/");
  await page.keyboard.type("seed");
  await expect(editor(page)).toHaveAttribute("data-save-state", "unavailable");
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/");
  await expect(seed(page)).toHaveText(seedShelf.replace("A number of", "/"));
  await state(page, "idle");
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("Try again asks about the passage as it is now: once the empty line has words, the list offers the commands for text", async ({ page }) => {
  await open(page);
  const sent = asked(page);
  await emptyLine(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("noop");
  await page.keyboard.press("Enter");
  await state(page, "failed");
  const rephrase = page.getByRole("combobox", { name: copy["ask.rephrase"] });
  await rephrase.fill("/");
  await expect(options(page)).toHaveText(named(["continue", "summary", "outline"]));
  await page.keyboard.press("Escape");
  await state(page, "failed");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  // The writer goes back to the line and writes on it (the caret is set there directly: this case is about the field).
  await editor(page).evaluate(el => {
    const { editor } = el as TiptapEditorHTMLElement;
    let at = 0;
    // Title, instructions, the seed-shelf paragraph, then the empty line.
    editor!.state.doc.forEach((node, offset, index) => { if (index === 3) at = offset + 1; });
    editor!.commands.setTextSelection(at);
    editor!.view.focus();
  });
  await page.keyboard.insertText("Beans");
  await expect(line(page)).toHaveText("Beans");
  await rephrase.fill("/sh");
  await expect(options(page)).toHaveText(named(["shorten"]));
  await expect(options(page)).not.toContainText(copy["commands.needsKey"]);
  await page.keyboard.press("Enter");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ instruction: "/shorten", target: { to: sent[1]!.target.from + "Beans".length } });
  expect(sent[1]!.target).not.toHaveProperty("emptyLine");
});

test("on an empty line after the code shortcut, a slash is code", async ({ page }) => {
  await open(page);
  await emptyLine(page);
  await page.keyboard.press("ControlOrMeta+e");
  await page.keyboard.type("/");
  await expect(line(page).locator("code")).toHaveText("/");
  await state(page, "idle");
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("on a selection, / lists the commands for text in their groups; the arrows move, Enter runs, and Accept and Undo work as before", async ({ page }) => {
  await open(page);
  const sent = asked(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("/");
  await expect(field(page)).toHaveAttribute("placeholder", copy["ask.placeholder"]);
  await expect(seed(page)).toHaveText(seedShelf);
  await expect(editor(page).locator("[data-selection-focus]")).toHaveText("A number of");
  await expect(options(page)).toHaveText(named(["improve", "shorten", "fix", "expand", "formal", "friendly", "confident", "plain", "bullets", "translate"]));
  const list = page.getByRole("listbox");
  for (const group of [copy["commands.edit"], copy["commands.tone"], copy["commands.shape"]]) await expect(list.getByRole("group", { name: group })).toBeVisible();
  await expect(list.getByRole("group", { name: copy["commands.write"] })).toHaveCount(0);
  const active = () => field(page).getAttribute("aria-activedescendant").then(id => page.locator(`[id="${id}"]`).textContent());
  await expect(options(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  expect(await active()).toMatch(/^Shorten/);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  expect(await active()).toMatch(/^Translate/);
  await page.keyboard.press("ArrowDown");
  expect(await active()).toMatch(/^Improve/);
  await page.keyboard.type("sh");
  await expect(options(page)).toHaveText(named(["shorten"]));
  await page.keyboard.press("Enter");
  await state(page, "pending");
  expect(sent.map(request => request.instruction)).toEqual(["/shorten"]);
  await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: trimmed a closing phrase and tightened the wording.");
  await expect(editor(page).locator("del").first()).toHaveText("A number of");
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.getByTestId("accept").click();
  await state(page, "idle");
  await expect.poll(() => stored(page)).toContain("Several neighbors have left beans and peas.");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => stored(page)).toContain(seedShelf);
});

test("Tab completes a command's name and the writer's own words follow it; the request carries the instruction as typed", async ({ page }) => {
  await open(page);
  const sent = asked(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/for");
  await expect(options(page)).toHaveText(named(["formal"]));
  await page.keyboard.press("Tab");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("/formal ");
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.type("keep the dates");
  await expect(field(page)).toHaveValue("/formal keep the dates");
  const request = page.waitForRequest(request => request.url().endsWith("/api/suggestions"));
  await page.keyboard.press("Enter");
  expect((await request).postDataJSON()).toMatchObject({ instruction: "/formal keep the dates", focus: "A number of", history: [] });
  await state(page, "pending");
  await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: used more formal wording.");
  await expect(editor(page).locator("ins")).toHaveText("contributed");
  expect(sent.map(request => request.instruction)).toEqual(["/formal keep the dates"]);
});

test("Esc closes the list with nothing typed and gives the next key to the text; a second slash types exactly one", async ({ page }) => {
  await open(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await state(page, "idle");
  await expect(editor(page)).toBeFocused();
  expect(await selected(page)).toBe("A number of");
  await page.keyboard.type("Some");
  await expect(seed(page)).toHaveText(seedShelf.replace("A number of", "Some"));

  await selectText(seed(page), "Some");
  await page.keyboard.type("//");
  await state(page, "idle");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("z");
  await expect(seed(page)).toHaveText(seedShelf.replace("A number of", "/z"));

  await emptyLine(page);
  await page.keyboard.type("/");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await state(page, "idle");
  await page.keyboard.type("x");
  await expect(line(page)).toHaveText("x");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("//");
  await page.keyboard.type("y");
  await expect(line(page)).toHaveText("/y");
  await expect.poll(() => stored(page)).toContain("\n\n/y\n\n");
  expect(await stored(page)).toContain(seedShelf.replace("A number of", "/z"));
});

test("the list shows only while its field has focus", async ({ page }) => {
  await open(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/");
  await expect(options(page)).toHaveCount(10);
  await editor(page).locator(":scope > p").first().click({ position: { x: 4, y: 8 } });
  await state(page, "prompting");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await field(page).click();
  await expect(options(page)).toHaveCount(10);
  await expect(field(page)).toHaveAttribute("aria-expanded", "true");
});

test("a slash in the middle of a sentence, in a code block or over code is a slash, as before", async ({ page }) => {
  await open(page);
  const block = editor(page).locator(":scope > p").nth(1), { width } = (await block.boundingBox())!;
  await block.click({ position: { x: width / 2, y: 8 } });
  await page.keyboard.type("/");
  await expect(block).toContainText("/");
  await state(page, "idle");
  await expect(page.getByRole("combobox")).toHaveCount(0);

  await emptyLine(page);
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  await page.keyboard.type("a/b");
  const code = editor(page).locator("pre code");
  await expect(code).toHaveText("a/b");
  // Over selected code, too: the slash replaces the code's letters.
  await editor(page).evaluate(el => {
    const { editor } = el as TiptapEditorHTMLElement, { to } = editor!.state.selection;
    editor!.commands.setTextSelection({ from: to - 3, to: to - 2 });
    editor!.view.focus();
  });
  await page.keyboard.type("/");
  await expect(code).toHaveText("//b");
  await state(page, "idle");

  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.type("Run `ab` here.");
  const span = editor(page).locator("p code");
  await expect(span).toHaveText("ab");
  await span.evaluate(el => getSelection()!.setBaseAndExtent(el.firstChild!, 0, el.firstChild!, 2));
  await page.keyboard.type("/");
  await expect(span).toHaveText("/");
  await state(page, "idle");
});

test("/bullets: a paragraph's proposal as a list shows as today's tracked change and is accepted and undone as one", async ({ page }) => {
  await open(page);
  // The demo has no rule for /bullets: answer as a real model would, with the paragraph as a list.
  const list = ["We can use the seed shelf by the kitchen door this spring.", "Several neighbors have left beans and peas in small paper bags.", "Take a handful to start a row of your own."];
  await page.route("**/api/suggestions", route => {
    const { documentId, baseRevision, markdown, target, instruction, history } = route.request().postDataJSON();
    return route.fulfill({ json: { suggestion: { id: "bullets-1", documentId, baseRevision, target, original: markdown.slice(target.from, target.to),
      replacement: list.map(item => `- ${item}`).join("\n"), rationale: "Set the three points as a list.", model: "deterministic-fake", instruction, history } } });
  }, { times: 1 });
  const sent = asked(page);
  await seed(page).click({ position: { x: 4, y: 8 } });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("/bul");
  await expect(options(page)).toHaveText(named(["bullets"]));
  await page.keyboard.press("Enter");
  await state(page, "pending");
  expect(sent.map(request => request.instruction)).toEqual(["/bullets"]);
  await expect(editor(page).locator("ins li")).toHaveText(list);
  await expect(editor(page).locator("del").first()).toContainText("We are able to make use of the seed shelf");
  await page.getByTestId("accept").click();
  await state(page, "idle");
  await expect(editor(page).locator("li")).toHaveText([...list, "Write the variety on the bag.", "Leave a few seeds for the next person."]);
  await expect.poll(() => stored(page)).toContain(list.map(item => `- ${item}`).join("\n"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => stored(page)).toContain(seedShelf);
});

test("a tone is one choice away by pointer and by keyboard, and sends exactly what typing it would", async ({ page }) => {
  await open(page);
  const sent = asked(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(field(page)).toBeFocused();
  const bar = page.locator(".action-bar"), tone = bar.getByRole("button", { name: copy["ask.tone"], exact: true });
  await expect(bar.getByRole("button")).toHaveText(["Ask", "Improve", "Shorten", "Tone", /^Cancel/]);
  await tone.click();
  const choices = page.locator(":popover-open").getByRole("button");
  await expect(choices).toHaveText(named(["formal", "friendly", "confident", "plain"]));
  await expect(choices.nth(0)).not.toContainText(copy["commands.needsKey"]);
  for (const i of [1, 2, 3]) await expect(choices.nth(i)).toContainText(copy["commands.needsKey"]);
  await choices.nth(0).click();
  await state(page, "pending");
  expect(sent.map(request => request.instruction)).toEqual(["/formal"]);
  await expect(editor(page).locator("ins")).toHaveText("contributed");
  await page.keyboard.press("Escape");
  await state(page, "idle");

  // From the keyboard: Tab to Tone, open it, arrow to Friendly, Enter.
  await selectText(seed(page), "A number of");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(field(page)).toBeFocused();
  // Ask waits for words, so Tab passes from the field to Improve, Shorten and Tone.
  for (const key of ["quick-improve", "quick-shorten"]) {
    await page.keyboard.press("Tab");
    await expect(page.getByTestId(key)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(tone).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("quick-formal")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("quick-friendly")).toBeFocused();
  await page.keyboard.press("Enter");
  await state(page, "failed");
  expect(sent.map(request => request.instruction)).toEqual(["/formal", "/friendly"]);
  await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode has no rule for /friendly; an API key enables real suggestions.");
  // The typed words "fix tone" are still free text the demo knows.
  await page.getByRole("combobox").fill("fix tone");
  await page.keyboard.press("Enter");
  await state(page, "pending");
  expect(sent.at(-1)!.instruction).toBe("fix tone");
  await expect(editor(page).locator("ins")).toHaveText("contributed");
});

test("a command refines a pending draft, a written one too; in Refine, Esc closes the list and keeps the suggestion", async ({ page }) => {
  await open(page);
  const sent = asked(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await state(page, "pending");
  const refine = page.getByTestId("refine");
  await expect(refine).toBeFocused();
  await page.keyboard.type("/sho");
  await expect(refine).toHaveAttribute("aria-expanded", "true");
  await expect(options(page)).toHaveText(named(["shorten"]));
  await page.keyboard.press("Escape");
  await expect(refine).toHaveAttribute("aria-expanded", "false");
  await state(page, "pending");
  await expect(refine).toHaveValue("/sho");
  await page.keyboard.type("rter");
  await expect(options(page)).toHaveText(named(["shorten"]));
  await page.keyboard.press("Enter");
  await state(page, "pending");
  expect(sent.map(({ instruction, history }) => [instruction, history.length])).toEqual([["/improve", 0], ["/shorter", 1]]);
  await expect(page.locator("#suggestion-reason")).toHaveText("Demo mode: trimmed a closing phrase.");
  await page.keyboard.press("Escape");
  await state(page, "idle");

  await emptyLine(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("Label the seed jars for the shelf");
  await page.keyboard.press("Enter");
  await state(page, "pending");
  await expect(editor(page).locator("ins > p")).toHaveText("Demo: Label the seed jars for the shelf");
  // The demo can only shorten its own placeholder: every other command says so before it is sent.
  await page.keyboard.type("/");
  await expect(options(page).filter({ hasText: copy["commands.needsKey"] })).toHaveCount(9);
  await expect(options(page).nth(1)).toHaveText(/^Shorten/);
  await expect(options(page).nth(1)).not.toContainText(copy["commands.needsKey"]);
  await page.keyboard.type("shorter");
  await page.keyboard.press("Enter");
  await expect(editor(page).locator("ins > p")).toHaveText("Demo: Label the seed jars");
  expect(sent.at(-1)).toMatchObject({ instruction: "/shorter", history: [{ instruction: "Label the seed jars for the shelf" }] });
});

test("a name no command answers to says so, and Enter sends the words as they are; a long one is still held", async ({ page }) => {
  await open(page);
  const sent = asked(page);
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/zz");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  const none = copy["commands.none"].replace("{name}", "/zz");
  await expect(page.locator("p").filter({ hasText: none })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: none })).toHaveCount(1);
  await page.keyboard.press("Enter");
  await state(page, "failed");
  expect(sent.map(request => request.instruction)).toEqual(["/zz"]);
  await page.keyboard.press("Escape");
  await state(page, "idle");

  await selectText(seed(page), "A number of");
  await page.keyboard.type("/");
  await page.keyboard.insertText(`formal ${"a".repeat(500)}`);
  await expect(page.locator("#suggestion-limit")).toHaveText("8 characters over the 500-character limit.");
  await page.keyboard.press("Enter");
  await state(page, "prompting");
  expect(sent).toHaveLength(1);
});

test("a command's request fails, refuses and goes stale exactly as typed words do", async ({ page }) => {
  await open(page);
  await page.route("**/api/suggestions", route => route.fulfill({ status: 422, json: { error: { _tag: "GeneratorRefused", message: "x" } } }), { times: 1 });
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/formal");
  await page.keyboard.press("Enter");
  await state(page, "failed");
  await expect(page.getByTestId("failure-message")).toHaveText(copy["error.refused"]);
  await expect(page.getByRole("combobox", { name: copy["ask.placeholder"] })).toHaveValue("/formal");
  await page.keyboard.press("Escape");
  await state(page, "idle");

  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/suggestions", async route => { await held; await route.continue(); }, { times: 1 });
  await selectText(seed(page), "A number of");
  await page.keyboard.type("/improve");
  await page.keyboard.press("Enter");
  await state(page, "generating");
  await seed(page).click({ position: { x: 4, y: 8 } });
  await page.keyboard.type("Q");
  release();
  await state(page, "stale");
  await expect(page.getByTestId("stale-notice")).toHaveText(copy["stale.notice"]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("the list opens over the dock, inside the window, with full touch targets and no sideways scroll", async ({ page }) => {
    await open(page);
    await emptyLine(page);
    await page.keyboard.type("/");
    await expect(field(page)).toBeFocused();
    await expect(options(page)).toHaveCount(3);
    const dock = await page.locator(".action-bar").boundingBox(), list = await page.getByRole("listbox").boundingBox();
    expect(dock!.y + dock!.height).toBeGreaterThan(700);
    expect(list!.y + list!.height).toBeLessThanOrEqual((await field(page).boundingBox())!.y);
    expect(list!.x).toBeGreaterThanOrEqual(0);
    expect(list!.x + list!.width).toBeLessThanOrEqual(360);
    for (const option of await options(page).all()) expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth)).toBeLessThanOrEqual(360);
    // The question and its slash hint fit the field.
    expect(await field(page).evaluate(el => {
      const input = el as HTMLInputElement, style = getComputedStyle(input), context = document.createElement("canvas").getContext("2d")!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return context.measureText(input.placeholder).width <= input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    })).toBe(true);
    await page.getByRole("option").first().tap();
    await state(page, "failed");
  });
});

test("two writers: one writer's list changes nothing for the other, and only the asker sees the suggestion", async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { a, b } = await pair(page, guest, baseURL), sent = asked(a);
    const textOf = (p: Page) => p.evaluate(() => (document.querySelector('[data-testid="editor"]') as TiptapEditorHTMLElement).editor!.getText());
    const before = await textOf(b);
    await writing(a).getByText("we utilize maps.").click();
    await selectWords(writing(a).getByText("we utilize maps."), "utilize");
    await a.keyboard.type("/");
    await expect(a.getByRole("combobox")).toBeFocused();
    await expect(a.getByRole("listbox")).toBeVisible();
    await a.keyboard.type("im");
    // B keeps typing while A's list is up; A's slash and A's words never reach B.
    const end = (await writing(b).getByText("other words.").boundingBox())!;
    await b.mouse.click(end.x + end.width - 3, end.y + end.height / 2);
    await b.keyboard.type(" B1");
    await expect.poll(() => textOf(a)).toContain("other words. B1");
    expect(await textOf(b)).toBe(before.replace("other words.", "other words. B1"));
    await a.keyboard.press("Enter");
    await expect(writing(a)).toHaveAttribute("data-session-state", "pending");
    expect(sent.map(request => request.instruction)).toEqual(["/improve"]);
    expect(await marks(a)).not.toEqual([]);
    expect(await marks(b)).toEqual([]);
    await expect(writing(b)).toHaveAttribute("data-session-state", "idle");
    await connected(b);
    expect(await textOf(b)).not.toContain("/");
  } finally { await guest.close(); }
});

