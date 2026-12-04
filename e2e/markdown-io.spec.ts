import { expect, test, type Locator, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { themes } from "../src/design/themes";

const sample = "# Field notes\n\nBring **two** bottles and [a map](https://example.org/map).\n\n- Paper\n  - Pencil\n\n1. Walk\n2. Rest\n\n> Watch the sky.\n\n```ts\nconst n = 2\n```\n\n---";

async function start(page: Page, markdown: string) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.evaluate((el, md) => (el as TiptapEditorHTMLElement).editor!.commands.setContent(md, { contentType: "markdown" }), markdown);
  await expectStored(page, markdown);
  return editor;
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem(`chiri:document:${localStorage.getItem("chiri:current-document")}`)!));
const expectStored = (page: Page, markdown: string) => expect.poll(() => stored(page)).toMatchObject({ markdown });
const shape = (editor: Locator) => editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.getJSON());
const paste = (editor: Locator, plain: string, html?: string, vscode?: string) => editor.evaluate((el, { plain, html, vscode }) => {
  const data = new DataTransfer();
  data.setData("text/plain", plain);
  if (html) data.setData("text/html", html);
  if (vscode) data.setData("vscode-editor-data", vscode);
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, { plain, html, vscode });

async function unchangedOnReload(page: Page, editor: Locator, markdown: string) {
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expectStored(page, markdown);
  const record = await stored(page), doc = await shape(editor);
  await page.reload();
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  expect(await shape(editor)).toEqual(doc);
  expect(await stored(page)).toEqual(record);
  await expect(editor).toHaveAttribute("data-revision", String(record.revision));
}

test("plain-text paste builds Markdown blocks and reloads without rewriting them", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, sample);
  for (const [selector, text] of [["h1", "Field notes"], ["strong", "two"], ["a", "a map"], ["ul ul li", "Pencil"], ["ol li:last-child", "Rest"], ["blockquote", "Watch the sky."], ["pre code.language-ts", "const n = 2"]] as const) {
    await expect(editor.locator(selector)).toHaveText(text);
  }
  await expect(editor.locator("hr")).toHaveCount(1);
  await unchangedOnReload(page, editor, sample);
});

test("VS Code Markdown with syntax-coloured HTML pastes as editable blocks", async ({ page }) => {
  const editor = await start(page, "");
  await editor.press("ControlOrMeta+a");
  const text = "# Pasted title\n- one\n- two\n> quoted";
  await paste(editor, text, `<pre><span style="color:#800080">${text}</span></pre>`, JSON.stringify({ mode: "markdown" }));
  await expect(editor.locator("h1")).toHaveText("Pasted title");
  await expect(editor.locator("ul li")).toHaveText(["one", "two"]);
  await expect(editor.locator("blockquote")).toHaveText("quoted");
  await unchangedOnReload(page, editor, "# Pasted title\n\n- one\n- two\n\n> quoted");
});

test("VS Code plaintext pastes as prose", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "A prose paragraph.", "<pre>A prose paragraph.</pre>", JSON.stringify({ mode: "plaintext" }));
  await expect(editor.locator(":scope > p")).toHaveText("A prose paragraph.");
  await unchangedOnReload(page, editor, "A prose paragraph.");
});

test("VS Code TypeScript keeps its code block and language", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "const n = 2", "<pre>const n = 2</pre>", JSON.stringify({ mode: "typescript" }));
  await expect(editor.locator("pre code.language-typescript")).toHaveText("const n = 2");
});

test("a VS Code Markdown URL pasted over words links them using the plain text", async ({ page }) => {
  const editor = await start(page, "Selected words");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "https://example.org/map", "<span>different rich flavour</span>", JSON.stringify({ mode: "markdown" }));
  await expect(editor.locator("a")).toHaveText("Selected words");
  await expectStored(page, "[Selected words](https://example.org/map)");
});

test("malformed VS Code metadata still pastes ordinary rich HTML without an error", async ({ page }) => {
  const editor = await start(page, "");
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await paste(editor, "# Plain flavour", "<em>rich flavour</em>", "{");
  await expect(editor.locator("em")).toHaveText("rich flavour");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "", "<strong>HTML only</strong>", "{");
  await expect(editor.locator("strong")).toHaveText("HTML only");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "code?", "<em>rich text</em>", JSON.stringify({ mode: 42 }));
  await expect(editor.locator("em")).toHaveText("rich text");
  expect(errors).toEqual([]);
});

test("different nested list markers keep separate lists after pasting and reloading", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "- Parent\n  - A\n  * B\n  - C");
  await expect(editor.locator("li > ul")).toHaveCount(3);
  await unchangedOnReload(page, editor, "- Parent\n  - A\n  * B\n  - C");
});

test("pasting soft-wrapped Markdown alone keeps a single paragraph", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  const paragraph = "line one\nline two\nline three";
  await paste(editor, paragraph);
  await expect(editor.locator(":scope > p")).toHaveCount(1);
  await unchangedOnReload(page, editor, "line one line two line three");
});

test("inline Markdown stays in its line, unsafe destinations stay out, and rich paste uses HTML", async ({ page }) => {
  const editor = await start(page, "Before after");
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.setTextSelection(7));
  await paste(editor, " and **inline** [paste](unlisted:note)");
  await expect(editor.locator(":scope > p")).toHaveText("Before and inline paste after");
  await expect(editor.locator("strong")).toHaveText("inline");
  await expect(editor.locator("a")).toHaveCount(0);
  await paste(editor, "# Plain flavour", "<em> rich</em>");
  await expect(editor.locator("em")).toHaveText("rich");
  await expect(editor.locator("h1")).toHaveCount(0);
});

test("standalone blocks keep their structure and pasted Markdown is interpreted only once", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "# Title");
  await expect(editor.locator(":scope > h1")).toHaveText("Title");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "3. **One**\n4. \\*\\*literal\\*\\*");
  await expect(editor.locator(":scope > ol")).toHaveAttribute("start", "3");
  await expect(editor.locator("li strong")).toHaveText("One");
  await expect(editor.locator("li").last()).toHaveText("**literal**");
  await unchangedOnReload(page, editor, "3. **One**\n4. \\*\\*literal\\*\\*");
});

test("plain prose and code paste are not reinterpreted by external paste rules", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "Score = * 5 * 7");
  await expect(editor.locator("p")).toHaveText("Score = * 5 * 7");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "We use **amy**@example.com\n\nThanks.");
  await expect(editor.locator("a")).toHaveCount(0);
  await editor.press("ControlOrMeta+a");
  await paste(editor, "```ts\nbeforeafter\n```");
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.setTextSelection(7));
  await paste(editor, "1. Alpha\n2. Beta");
  await expect(editor.locator("ol")).toHaveCount(0);
  await unchangedOnReload(page, editor, "```ts\nbefore1. Alpha\n2. Betaafter\n```");
});

test("multiline paste in an inline code span uses the same spaces before and after reload", async ({ page }) => {
  const editor = await start(page, "`beforeafter`");
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.setTextSelection(7));
  await paste(editor, "1. Alpha\r\n2. Beta");
  await expect(editor.locator("code")).toHaveJSProperty("textContent", "before1. Alpha 2. Betaafter");
  await unchangedOnReload(page, editor, "`before1. Alpha 2. Betaafter`");
});

test("unsupported table cells and image syntax survive as text alongside supported blocks", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "# Notes\n\n| A | B |\n|---|---|\n| one | two |\n\n![Map](map.png)");
  await expect(editor.locator("h1")).toHaveText("Notes");
  await expect(editor).toContainText("| one | two |");
  await expect(editor).toContainText("![Map](map.png)");
  await expect(editor.locator("table,img")).toHaveCount(0);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await unchangedOnReload(page, editor, "# Notes\n\n| A | B |\n|---|---|\n| one | two |\n\n!\\[Map\\](map.png)");
});

test("copy supplies canonical Markdown and rich HTML for whole and partial selections", async ({ page }) => {
  const editor = await start(page, sample);
  const copy = () => editor.evaluate(el => {
    const data = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return { plain: data.getData("text/plain"), html: data.getData("text/html") };
  });
  await editor.press("ControlOrMeta+a");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const all = await copy();
  expect(all.plain).toBe((await stored(page)).markdown);
  expect(all.html).toContain("<strong>two</strong>");
  await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!, from = e.state.doc.firstChild!.nodeSize + 1;
    e.commands.setTextSelection({ from, to: from + "Bring two bottles a".length });
  });
  const part = await copy();
  expect(part.plain).toBe("Bring **two** bottles a");
  expect(part.html).toContain("<strong>two</strong>");
});

test("copying part of a numbered list keeps the selected item numbers", async ({ page }) => {
  const editor = await start(page, "3. Three\n4. Four\n5. Five");
  const plain = await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!, list = e.state.doc.firstChild!;
    e.commands.setTextSelection({ from: list.firstChild!.nodeSize + 3, to: e.state.doc.content.size - 3 });
    const data = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/plain");
  });
  expect(plain).toBe("4. Four\n5. Five");
});

test("copying a nested item does not include its unselected outer label", async ({ page }) => {
  const editor = await start(page, "1. Outer\n   1. First\n   2. Inner");
  await expect(editor.locator("ol ol li").last()).toHaveText("Inner");
  const copied = await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!;
    e.state.doc.descendants((node, pos) => { if (node.text === "Inner") e.commands.setTextSelection({ from: pos, to: pos + node.nodeSize }); });
    const data = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/plain");
  });
  expect(copied).toBe("2. Inner");
});

const clipboard = (editor: Locator) => editor.evaluate(el => {
  const data = new DataTransfer();
  el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
  return { plain: data.getData("text/plain"), html: data.getData("text/html") };
});

test("part or all of a code block copies as literal code without fences", async ({ page }) => {
  const editor = await start(page, "```sh\nnpm run gate\n```");
  const code = editor.locator("pre code");
  await code.click({ clickCount: 3 });
  const whole = await clipboard(editor);
  expect(whole.plain).toBe("npm run gate");
  expect(whole.html).toContain('<code class="language-sh">npm run gate</code>');
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.setTextSelection({ from: 5, to: 8 }));
  expect((await clipboard(editor)).plain).toBe("run");
  await editor.press("ControlOrMeta+a");
  expect((await clipboard(editor)).plain).toBe("```sh\nnpm run gate\n```");
});

test("words copy with their marks, not their enclosing heading, list or quote", async ({ page }) => {
  const editor = await start(page, "# Field notes\n\n- A pencil\n\n3. A **map** for [home](https://example.org/map)\n\n> Pale sky tonight");
  await editor.locator("h1").click({ clickCount: 3 });
  const heading = await clipboard(editor);
  expect(heading.plain).toBe("# Field notes");
  expect(heading.html).toContain("<h1");
  for (const [selector, words, expected] of [
    ["h1", "notes", "notes"], ["ul p", "pencil", "pencil"], ["blockquote p", "sky", "sky"],
    ["ol strong", "map", "**map**"], ["ol a", "home", "[home](https://example.org/map)"],
  ] as const) {
    await editor.evaluate((el, [selector, words]) => {
      const e = (el as TiptapEditorHTMLElement).editor!, node = el.querySelector(selector)!.firstChild!;
      const from = e.view.posAtDOM(node, node.textContent!.indexOf(words));
      e.commands.setTextSelection({ from, to: from + words.length });
    }, [selector, words] as const);
    expect((await clipboard(editor)).plain).toBe(expected);
  }
});

async function propose(page: Page, editor: Locator, replacement: string, expected = "pending") {
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement } } });
  }, { times: 1 });
  await editor.getByText("We utilize maps.").click();
  await editor.press("ControlOrMeta+k");
  // The reply first goes through the dev server, which under load can take longer than an assertion's timeout.
  const answered = page.waitForResponse(response => response.url().endsWith("/api/suggestions"));
  await page.getByTestId("quick-improve").click();
  await answered;
  await expect(editor).toHaveAttribute("data-session-state", expected);
}

test("a context-only list reply is no change and does not move the revision", async ({ page }) => {
  const editor = await start(page, "- A\n\n* We utilize maps.");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  const record = await stored(page);
  await propose(page, editor, "- We utilize maps.", "failed");
  await expect(page.getByTestId("failure-message")).toContainText("No change");
  await expect(page.getByTestId("accept")).toHaveCount(0);
  expect(await stored(page)).toEqual(record);
});

for (const [caseName, source, replacement, accepted] of [
  ["empty replacement", "Before\n\nWe utilize maps.\n\nAfter", "", "Before\n\nAfter"],
  ["two surviving empty paragraphs", "\n\nWe utilize maps.\n\n", "", "\n\n&nbsp;"],
  ["joining both list edges", "3. Start\n\nWe utilize maps.\n\n1. End", "1. Middle", "3. Start\n4. Middle\n5. End"],
  ["untouched list suffix", "We utilize maps.\n\nKeep\n\n- A\n\n* B", "", "Keep\n\n- A\n\n* B"],
  ["distinct ordered lists", "We utilize maps.", "1. Start\n\n[split]: /notes\n\n7. End", "1. Start\n\n[//]: #\n\n7. End"],
  ["intentionally separate lists", "We utilize maps.", "- Paper\n\n* Pencil", "- Paper\n\n* Pencil"],
  ["editing one already separate list", "- We utilize maps.\n\n* Pencil", "- Paper", "- Paper\n\n* Pencil"],
] as const) test(`${caseName}: accept has the stored shape before and after reload`, async ({ page }) => {
  const editor = await start(page, source);
  await propose(page, editor, replacement);
  if (caseName === "joining both list edges") {
    await expect(editor.locator("ins ol")).toHaveAttribute("start", "4");
    await expect(editor.locator(":scope > ol").last().locator("li").first()).toHaveAttribute("value", "5");
  }
  const revision = Number(await editor.getAttribute("data-revision"));
  await page.getByTestId("accept").click();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(editor).toHaveAttribute("data-revision", String(revision + 1));
  if (caseName === "empty replacement") await expect(editor.locator(":scope > p")).toHaveText(["Before", "After"]);
  if (caseName === "two surviving empty paragraphs") await expect(editor.locator(":scope > p")).toHaveText(["", ""]);
  if (caseName === "joining both list edges") await expect(editor.locator(":scope > ol")).toHaveCount(1);
  if (caseName === "distinct ordered lists") await expect(editor.locator(":scope > ol")).toHaveCount(2);
  if (replacement.startsWith("-")) await expect(editor.locator(":scope > ul")).toHaveText(["Paper", "Pencil"]);
  await unchangedOnReload(page, editor, accepted);
});

test("an empty paragraph's storage marker is a writing point, never prose to edit", async ({ page }) => {
  const editor = await start(page, "\n\n&nbsp;\n\n&nbsp;");
  const notice = page.getByRole("status").filter({ hasText: "Nothing to edit here. Put the cursor in some text, or select a few words." });
  await editor.locator("p").nth(1).click();
  await editor.press("ControlOrMeta+k");
  const prompt = page.getByRole("combobox", { name: "What to write? / for commands" });
  await expect(prompt).toBeFocused();
  await expect(page.getByTestId("quick-improve")).toHaveCount(0);
  await prompt.fill("Something about seedlings");
  const asked = page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
  await prompt.press("Enter");
  expect((await asked).postDataJSON().target).toEqual({ from: 2, to: 8, emptyLine: true });
  await expect(editor.locator("ins")).toHaveText("Demo: Something about seedlings");
  await page.getByTestId("reject").click();
  await expect(editor).toBeFocused();
  await editor.press("ControlOrMeta+a");
  await editor.press("ControlOrMeta+k");
  await expect(notice).toBeVisible();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(page.getByTestId("prompt")).toHaveCount(0);
});

test("a whole new passage keeps its blocks and its proof marks in every theme; Accept and one undo touch only that line", async ({ page }) => {
  const source = "# Notes\n\n\n\nKeep **this** note.", replacement = "## Tools\n\nUse this at the bench.\n\n- Paper\n- Pen\n\n```ts\nconst ink = 'blue';\n```";
  const editor = await start(page, source), original = await shape(editor), record = await stored(page);
  await page.route("**/api/suggestions", async route => {
    const { suggestion } = await (await route.fetch()).json();
    await route.fulfill({ json: { suggestion: { ...suggestion, replacement, rationale: "Added a short guide to the bench tools." } } });
  }, { times: 1 });
  await editor.locator(":scope > p").first().click();
  await editor.press("ControlOrMeta+k");
  await page.getByTestId("prompt").fill("A guide to the bench tools");
  await page.getByTestId("prompt").press("Enter");
  await expect(editor.locator("ins > h2")).toHaveText("Tools");
  await expect(editor.locator("ins > p")).toHaveText("Use this at the bench.");
  await expect(editor.locator("ins > ul li")).toHaveText(["Paper", "Pen"]);
  await expect(editor.locator("ins > pre code.language-ts")).toHaveText("const ink = 'blue';");
  await expect(editor.locator("del")).toHaveCount(0);
  await expect(page.locator("#suggestion-reason")).toHaveText("Added a short guide to the bench tools.");
  for (const theme of themes) {
    await page.evaluate(theme => { if (theme === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; }, theme);
    const insert = editor.locator("ins").first();
    await expect(insert).toHaveCSS("text-decoration-line", "underline");
    await expect(insert).toHaveCSS("border-inline-start-style", "double");
    const [wash, paper] = await insert.evaluate(async el => {
      // The first ink-in frame deliberately uses the paper colour.
      await Promise.all(el.getAnimations().map(animation => animation.finished));
      return [getComputedStyle(el).backgroundColor, getComputedStyle(el.closest("main")!).backgroundColor];
    });
    expect(wash, theme).not.toBe(paper);
    expect(wash, theme).not.toBe("rgba(0, 0, 0, 0)");
  }
  expect(await shape(editor)).toEqual(original);
  expect(await stored(page)).toEqual(record);
  await page.getByTestId("accept").click();
  await expectStored(page, `# Notes\n\n${replacement}\n\nKeep **this** note.`);
  const accepted = await shape(editor);
  expect(accepted.content?.map(node => node.type)).toEqual(["heading", "heading", "paragraph", "bulletList", "codeBlock", "paragraph"]);
  expect([accepted.content?.[0], accepted.content?.at(-1)]).toEqual([original.content?.[0], original.content?.at(-1)]);
  await editor.press("ControlOrMeta+z");
  await expectStored(page, source);
  expect(await shape(editor)).toEqual(original);
});

for (const fits of [true, false]) {
  test(`a 20,000-unit new ordered list ${fits ? "is accepted" : "is declined"} when the canonical lists ${fits ? "fit" : "exceed"} 100,000 units`, async ({ page }) => {
    const source = (fits ? "" : "a".repeat(79_984) + "\n\n") + "1. Intro\n\n", replacement = "1. " + "x".repeat(19_997);
    const editor = await start(page, source);
    await page.route("**/api/suggestions", async route => {
      const { suggestion } = await (await route.fetch()).json();
      await route.fulfill({ json: { suggestion: { ...suggestion, replacement } } });
    }, { times: 1 });
    await editor.locator(":scope > p").last().click();
    await editor.press("ControlOrMeta+k");
    await page.getByTestId("prompt").fill("An ordered list");
    await page.getByTestId("prompt").press("Enter");
    if (!fits) {
      await expect(editor).toHaveAttribute("data-session-state", "failed");
      await expect(page.getByTestId("accept")).toHaveCount(0);
      await expectStored(page, source);
      return;
    }
    await expect(editor.locator("ins > ol")).toHaveCount(1);
    await page.getByTestId("accept").click();
    await expectStored(page, source + "[//]: #\n\n" + replacement);
    await expect(editor.locator(":scope > ol")).toHaveCount(2);
    await editor.press("ControlOrMeta+z");
    await expectStored(page, source);
  });
}

test("inside a list, an empty item still edits the list as a block", async ({ page }) => {
  const editor = await start(page, "- Beans");
  await editor.getByText("Beans").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(editor.locator("li")).toHaveText(["Beans", ""]);
  await editor.press("ControlOrMeta+k");
  await expect(page.getByRole("combobox", { name: "What to change? / for commands" })).toBeFocused();
  await expect(page.getByTestId("quick-improve")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
});

test("after the last list item, Enter twice makes a trailing empty line to write on", async ({ page }) => {
  const editor = await start(page, "- Beans");
  await editor.getByText("Beans").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expectStored(page, "- Beans\n\n");
  await page.keyboard.press("ControlOrMeta+k");
  const idea = page.getByRole("combobox", { name: "What to write? / for commands" });
  await expect(idea).toBeFocused();
  await idea.fill("Label the jars");
  await idea.press("Enter");
  await expect(editor.locator("ins")).toHaveText("Demo: Label the jars");
  await page.getByTestId("reject").click();
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("Mine.");
  await expectStored(page, "- Beans\n\nMine.");
});

test("rejecting a list continuation restores the original numbering", async ({ page }) => {
  const editor = await start(page, "3. Start\n\nWe utilize maps.\n\n7. End");
  await propose(page, editor, "1. Middle");
  await page.getByTestId("reject").click();
  await expect(editor.locator(":scope > ol").last()).toHaveAttribute("start", "7");
  await expect(editor.locator(":scope > ol").last().locator("li").first()).not.toHaveAttribute("value");
});

test("removing the paragraph between two lists joins them in the same undo step", async ({ page }) => {
  const editor = await start(page, "- Left\n\nWe utilize maps.\n\n- Right");
  const original = await shape(editor);
  await propose(page, editor, "");
  await page.getByTestId("accept").click();
  await expect(editor.locator(":scope > ul")).toHaveCount(1);
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expectStored(page, "- Left\n- Right");
  await editor.press("ControlOrMeta+z");
  expect(await shape(editor)).toEqual(original);
});

test("pending inserted links are inert but keep their destination on accept", async ({ page, context }) => {
  const editor = await start(page, "We utilize maps.");
  await propose(page, editor, "Read [the map](https://example.org/map).");
  const link = editor.locator("ins a");
  await expect(link).toHaveText("the map");
  await expect(link).not.toHaveAttribute("href", /.+/);
  await link.click();
  expect(context.pages()).toHaveLength(1);
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.getByTestId("accept").click();
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.org/map");
});

for (const flavour of ["coloured lines", "one styled span"]) test(`styled Markdown paste: ${flavour}`, async ({ page }) => {
  const editor = await start(page, "");
  const text = "# Trip notes\n\nBring **two** bottles and [a map](https://example.org/map).\n\n- First item\n- Second item\n\n> A quote.";
  const body = flavour === "coloured lines"
    ? text.split("\n").map(line => `<div><span style="color:navy">${line || "<br>"}</span></div>`).join("")
    : `<span style="color:navy;white-space:pre">${text}</span>`;
  await paste(editor, text, `<html><head><meta charset="utf-8"></head><body>${body}</body></html>`);
  await expect(editor.locator(":scope > h1")).toHaveText("Trip notes");
  await expect(editor.locator(":scope > p strong")).toHaveText("two");
  const link = editor.locator(":scope > p a");
  await expect(link).toHaveText("a map");
  await expect(link).toHaveAttribute("href", "https://example.org/map");
  await expect(editor.locator(":scope > ul li")).toHaveText(["First item", "Second item"]);
  await expect(editor.locator(":scope > blockquote")).toHaveText("A quote.");
  await unchangedOnReload(page, editor, text);
});

for (const [html, node] of [
  ["<p>rich</p>", "p"], ["<h2>rich</h2>", "h2"], ["<ul><li>rich</li></ul>", "ul li"],
  ["<pre>rich</pre>", "pre code"], ['<a href="https://example.org/map">rich</a>', "a"],
  ["<strong>rich</strong>", "strong"], ["<em>rich</em>", "em"],
] as const) test(`rich HTML paste preserves ${node}`, async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "# Plain flavour", `<div>${html}</div>`);
  await expect(editor.locator(node)).toHaveText("rich");
});

test("a URL in styled plain text links the selected words", async ({ page }) => {
  const editor = await start(page, "Selected words");
  await editor.press("ControlOrMeta+a");
  await paste(editor, "https://example.org/map", "<span>different rich flavour</span>");
  await expectStored(page, "[Selected words](https://example.org/map)");
});

test("a VS Code language is preserved without an HTML flavour", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "const n = 2", undefined, JSON.stringify({ mode: "typescript" }));
  await expect(editor.locator("pre code.language-typescript")).toHaveText("const n = 2");
});

test("a VS Code language takes priority over styling-only HTML", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "const n = 2", '<span style="color:navy">const n = 2</span>', JSON.stringify({ mode: "typescript" }));
  await expect(editor.locator("pre code.language-typescript")).toHaveText("const n = 2");
});

test("Markdown with code inside a link, a list and a quote pastes as blocks and reloads unchanged", async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  const text = "# Getting started\n\nInstall the package and call [`createEditor`](https://example.com/api#createEditor) once.\n\n1. Run `npm install`.\n2. Open the page.\n\n> Tip: keep the dev server running.\n\n```sh\nnpm run dev\n```";
  await paste(editor, text);
  await expect(editor.locator("h1")).toHaveText("Getting started");
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.com/api#createEditor");
  await expect(editor.locator("a code")).toHaveText("createEditor");
  await expect(editor.locator("ol li code")).toHaveText("npm install");
  await expect(editor.locator("blockquote")).toHaveText("Tip: keep the dev server running.");
  await expect(editor.locator("pre code")).toHaveText("npm run dev");
  await unchangedOnReload(page, editor, text);
});

for (const [markdown, selector, stored] of [
  ["Run **`npm run dev`** first.", "strong code", "Run **`npm run dev`** first."],
  ["Set *`strict`* on.", "em code", "Set *`strict`* on."],
  ["Drop ~~`flag`~~ now.", "s code", "Drop ~~`flag`~~ now."],
  ["Run **npm `run` dev** first.", "strong code", "Run **npm `run` dev** first."],
  ["Call [`api`][a] once.\n\n[a]: https://example.com/api", "a code", "Call [`api`](https://example.com/api) once."],
] as const) test(`code inside another mark pastes and reloads unchanged: ${markdown.split("\n")[0]}`, async ({ page }) => {
  const editor = await start(page, "Replace me");
  await editor.press("ControlOrMeta+a");
  await paste(editor, markdown);
  await expect(editor.locator(selector)).toHaveCount(1);
  await unchangedOnReload(page, editor, stored);
});

test("typing inside code that shares its text with a link or bold keeps both marks", async ({ page }) => {
  const editor = await start(page, "See [`useEditor`](https://example.com/api) and **`npm ci`**.");
  for (const [word, at] of [["useEditor", 3], ["npm ci", 4]] as const) {
    await editor.evaluate((el, [word, at]) => {
      const e = (el as TiptapEditorHTMLElement).editor!;
      e.state.doc.descendants((node, pos) => { if (node.text === word) e.commands.setTextSelection(pos + at); });
    }, [word, at] as const);
    await editor.press("X");
  }
  await expect(editor.locator("a code")).toHaveText("useXEditor");
  await expect(editor.locator("strong code")).toHaveText("npm Xci");
  await unchangedOnReload(page, editor, "See [`useXEditor`](https://example.com/api) and **`npm Xci`**.");
});

test("an accepted reply with code inside italics is stored as shown and reloads unchanged", async ({ page }) => {
  const editor = await start(page, "We utilize maps.");
  await propose(page, editor, "We use *`maps`* here.");
  await page.getByTestId("accept").click();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await expect(editor.locator("em code")).toHaveText("maps");
  await unchangedOnReload(page, editor, "We use *`maps`* here.");
  await expect(editor.locator("em code")).toHaveText("maps");
});

test("rich HTML with a code-formatted link keeps the address", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "Call createEditor once.", '<p>Call <a href="https://example.com/api"><code>createEditor</code></a> once.</p>');
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.com/api");
  await expect(editor.locator("a code")).toHaveText("createEditor");
  await unchangedOnReload(page, editor, "Call [`createEditor`](https://example.com/api) once.");
});

for (const key of ["at the line end", "Enter"] as const) test(`a paste after inline code at the end of a line is Markdown (${key})`, async ({ page }) => {
  const editor = await start(page, "Install with `npm ci`");
  await editor.evaluate(el => (el as TiptapEditorHTMLElement).editor!.commands.focus("end"));
  if (key === "Enter") await editor.press("Enter");
  await paste(editor, "# Next\n\n- a");
  await expect(editor.locator("h1")).toHaveText("Next");
  await expect(editor.locator("li")).toHaveText("a");
  await unchangedOnReload(page, editor, "Install with `npm ci`\n\n# Next\n\n- a");
});

test("copying part of a table kept as text copies its text with line ends", async ({ page }) => {
  const table = "| a | b |\n|---|---|\n| 1 | 2 |";
  const editor = await start(page, table);
  await editor.evaluate((el, [from, to]) => (el as TiptapEditorHTMLElement).editor!.commands.setTextSelection({ from, to }), [1 + table.indexOf("b"), 2 + table.indexOf("1")] as const);
  expect((await clipboard(editor)).plain).toBe("b |\n|---|---|\n| 1");
  await editor.press("ControlOrMeta+a");
  expect((await clipboard(editor)).plain).toBe(table);
});

test("bold applied to part of inline code is stored outside the code and reads back as bold code", async ({ page }) => {
  const editor = await start(page, "Run `npm run dev` now.");
  await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!;
    e.state.doc.descendants((node, pos) => { if (node.text === "npm run dev") e.chain().focus().setTextSelection({ from: pos + 4, to: pos + 7 }).run(); });
  });
  await editor.press("ControlOrMeta+b");
  await expectStored(page, "Run `npm` **`run`** `dev` now.");
  await page.reload();
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expect(editor.locator("code")).toHaveText(["npm", "run", "dev"]);
  await expect(editor.locator("strong code")).toHaveText("run");
  await unchangedOnReload(page, editor, "Run `npm` **`run`** `dev` now.");
});

test("rich HTML with a link inside code keeps the link and the code", async ({ page }) => {
  const editor = await start(page, "");
  await paste(editor, "Call Element.querySelector() once.", '<p>Call <code><a href="https://example.com/x">Element</a>.querySelector()</code> once.</p>');
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.com/x");
  await unchangedOnReload(page, editor, "Call [`Element`](https://example.com/x)`.querySelector()` once.");
  await expect(editor.locator("code")).toHaveText(["Element", ".querySelector()"]);
});

test("an accepted reply with a link over part of a code span is stored as shown", async ({ page }) => {
  const editor = await start(page, "We utilize maps.");
  await propose(page, editor, "Call [`api`](https://example.com/api)`()` here.");
  await page.getByTestId("accept").click();
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  await unchangedOnReload(page, editor, "Call [`api`](https://example.com/api)`()` here.");
  await expect(editor.locator("a code")).toHaveText("api");
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.com/api");
});

test("headings ending in a space and number signs keep them when typed or pasted as HTML, after a reload", async ({ page }) => {
  const editor = await start(page, "");
  await editor.click();
  await editor.pressSequentially("# C# ##");
  await editor.press("Enter");
  await editor.pressSequentially("## Issue #");
  await editor.press("Enter");
  await paste(editor, "Release #", "<h3>Release #</h3>");
  const shown = async () => {
    await expect(editor.locator("h1, h2, h3")).toHaveText(["C# ##", "Issue #", "Release #"]);
    await expect(page.getByRole("banner")).toContainText("C# ##");
  };
  await shown();
  await unchangedOnReload(page, editor, "# C# \\##\n\n## Issue \\#\n\n### Release \\#");
  await shown();
});

test("a link whose address holds a space keeps it when typed, pasted as Markdown or as HTML, and copies as stored", async ({ page }) => {
  const editor = await start(page, "");
  await editor.click();
  await editor.pressSequentially("Read [the plan](<https://example.com/team plan.pdf>) first.");
  await editor.press("Enter");
  await paste(editor, "See [the notes](<https://example.com/meeting notes.md>).");
  await editor.press("Enter");
  await paste(editor, "Open the budget.", '<p>Open <a href="https://example.com/q3 budget.xlsx">the budget</a>.</p>');
  const links = editor.locator("a"), hrefs = ["https://example.com/team plan.pdf", "https://example.com/meeting notes.md", "https://example.com/q3 budget.xlsx"];
  const shown = async () => {
    await expect(links).toHaveText(["the plan", "the notes", "the budget"]);
    for (const [i, href] of hrefs.entries()) await expect(links.nth(i)).toHaveAttribute("href", href);
  };
  const markdown = "Read [the plan](<https://example.com/team plan.pdf>) first.\n\nSee [the notes](<https://example.com/meeting notes.md>).\n\nOpen [the budget](<https://example.com/q3 budget.xlsx>).";
  await shown();
  await unchangedOnReload(page, editor, markdown);
  await shown();
  await editor.press("ControlOrMeta+a");
  expect((await clipboard(editor)).plain).toBe(markdown);
  await editor.evaluate(el => {
    const e = (el as TiptapEditorHTMLElement).editor!, from = e.view.posAtDOM(el.querySelector("a")!.firstChild!, 0);
    e.commands.setTextSelection({ from, to: from + "the plan".length });
  });
  expect(await clipboard(editor)).toEqual({ plain: "[the plan](<https://example.com/team plan.pdf>)", html: expect.stringContaining('href="https://example.com/team plan.pdf"') });
});

test("typed link syntax that must not become a link stays text, and a typed angle-bracket address is the one a reload reads", async ({ page }) => {
  const editor = await start(page, "");
  await editor.click();
  const literal = ["![a](<b c>)", "\\[x](<a b>)", "`[x](<a b>)", "[x](<javascript:alert(1)>)"];
  for (const [i, typed] of [...literal, "[x](<a b\\>c>)", "[y](<https://example.com/a>)"].entries()) {
    if (i) await editor.press("Enter");
    await editor.pressSequentially(typed);
  }
  const links = editor.locator("a"), addresses = async () => {
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toHaveAttribute("href", "a b>c");
    await expect(links.nth(1)).toHaveAttribute("href", "https://example.com/a");
  };
  await expect(editor.locator(":scope > p")).toHaveText([...literal, "x", "y"]);
  await addresses();
  await unchangedOnReload(page, editor, "!\\[a\\](&lt;b c&gt;)\n\n\\\\\\[x\\](&lt;a b&gt;)\n\n\\`\\[x\\](&lt;a b&gt;)\n\n\\[x\\](&lt;javascript:alert(1)&gt;)\n\n[x](<a b\\>c>)\n\n[y](https://example.com/a)");
  await addresses();
});
