import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { themeKey, themes } from "../src/design/themes";

const named = themes.filter(theme => theme !== "system");
const worn = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme ?? "system");
const desk = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const menu = (page: Page) => page.getByRole("button", { name: copy["theme.label"], exact: true });
const choice = (page: Page, theme: (typeof themes)[number]) => page.getByRole("radio", { name: copy[`theme.${theme}`], exact: true });
const records = (page: Page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])));

async function open(page: Page, state = "saved") {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", state);
  return editor;
}

async function pending(page: Page) {
  const editor = await open(page);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("quick-improve").click();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.locator(".action-bar").evaluate(async el => { await Promise.all(el.getAnimations().map(animation => animation.finished)); });
  return editor;
}

test("the system look is the default; a chosen theme is remembered apart from the document and worn from the first frame", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  // Sample what each frame is about to paint, from the first moment there is a body to paint.
  await page.addInitScript(() => {
    const frames: string[] = [];
    Object.assign(window, { frames });
    const sample = () => { if (document.body) frames.push(document.documentElement.dataset.theme ?? "system"); requestAnimationFrame(sample); };
    requestAnimationFrame(sample);
  });
  await open(page);
  const stored = await records(page);
  expect(await worn(page)).toBe("system");
  const day = await desk(page);
  await page.emulateMedia({ colorScheme: "dark" });
  const night = await desk(page);
  expect(night).not.toBe(day);
  await menu(page).click();
  await expect(choice(page, "system")).toBeChecked();
  await choice(page, "paper").check();
  expect(await desk(page)).toBe(day);
  await choice(page, "lamplight").check();
  await expect(choice(page, "lamplight")).toBeChecked();
  expect(await worn(page)).toBe("lamplight");
  const lamplight = await desk(page);
  expect([day, night]).not.toContain(lamplight);
  // The viewer's preference is one entry of its own; every document record stays byte for byte as it was.
  expect(await records(page)).toEqual({ ...stored, [themeKey]: "lamplight" });

  await page.reload();
  await expect(page.getByTestId("editor")).toHaveAttribute("data-save-state", "saved");
  const frames = await page.evaluate(() => (window as unknown as { frames: string[] }).frames);
  expect(frames.length).toBeGreaterThan(0);
  expect([...new Set(frames)]).toEqual(["lamplight"]);
  expect(await desk(page)).toBe(lamplight);
  await menu(page).click();
  await expect(choice(page, "lamplight")).toBeChecked();
  await choice(page, "system").check();
  expect(await worn(page)).toBe("system");
  expect(await desk(page)).toBe(night);
});

test("the theme list works from the keyboard after the manuscript, and Esc closes it without rejecting a suggestion", async ({ page }) => {
  const editor = await pending(page);
  await page.mouse.move(0, 0);
  await page.getByTestId("reject").focus();
  // After the manuscript and its bar, Tab reaches the masthead's menus.
  for (let i = 0; i < 4 && !await menu(page).evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
  await expect(menu(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: copy["theme.label"], exact: true })).toBeVisible();
  await expect(choice(page, "system")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(choice(page, "paper")).toBeChecked();
  expect(await worn(page)).toBe("paper");
  await page.keyboard.press("ArrowDown");
  await expect(choice(page, "slate")).toBeFocused();
  expect(await worn(page)).toBe("slate");
  // The whole palette lands at once: no key or field is left easing out of the last theme.
  expect(await choice(page, "lamplight").evaluate(radio => {
    (radio as HTMLInputElement).click();
    const accept = getComputedStyle(document.querySelector('[data-testid="accept"]')!).backgroundColor;
    return { easing: document.getAnimations().length, accept, pen: getComputedStyle(document.querySelector(".wordmark")!, "::before").backgroundColor };
  })).toEqual({ easing: 0, accept: "rgb(233, 194, 131)", pen: "rgb(233, 194, 131)" });
  await choice(page, "slate").check();
  // A held arrow takes one step, not one per repeat: the page never flashes between light and dark.
  await page.keyboard.down("ArrowDown");
  await page.keyboard.down("ArrowDown");
  await page.keyboard.down("ArrowDown");
  await page.keyboard.up("ArrowDown");
  await expect(choice(page, "newsprint")).toBeChecked();
  expect(await worn(page)).toBe("newsprint");
  // Enter keeps the choice and closes the list, back on its button; Esc does the same. Neither touches the suggestion.
  await page.keyboard.press("Enter");
  await expect(choice(page, "newsprint")).toBeHidden();
  await expect(menu(page)).toBeFocused();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.keyboard.press("Enter");
  await expect(choice(page, "newsprint")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(choice(page, "newsprint")).toBeHidden();
  await expect(menu(page)).toBeFocused();
  await expect(editor).toHaveAttribute("data-session-state", "pending");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
  expect(await worn(page)).toBe("newsprint");
});

test("under forced colours the mark stays visible and only the chosen theme carries a tick", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page);
  const paint = await page.evaluate(() => ({
    mark: getComputedStyle(document.querySelector(".wordmark")!, "::before").backgroundColor,
    ground: getComputedStyle(document.querySelector("header")!).backgroundColor,
  }));
  expect(paint.mark).not.toBe(paint.ground);
  await menu(page).click();
  await choice(page, "slate").check();
  const ticks = await page.locator(".menu input[type=radio]").evaluateAll(radios => radios.map(radio => parseFloat(getComputedStyle(radio).borderLeftWidth) > 0));
  expect(ticks).toEqual([false, false, true, false, false]);
});

test("a list left open closes when focus moves on, so the next Esc reaches what has focus", async ({ page }) => {
  const editor = await open(page);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await menu(page).click();
  await expect(choice(page, "system")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await expect(choice(page, "system")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-session-state", "idle");
});

test("a theme chosen where the browser cannot store holds for the visit", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } }));
  const editor = await open(page, "unavailable");
  expect(await worn(page)).toBe("system");
  await menu(page).click();
  await choice(page, "newsprint").check();
  expect(await worn(page)).toBe("newsprint");
  await page.keyboard.press("Escape");
  await editor.click();
  await page.keyboard.insertText("Still writing. ");
  expect(await worn(page)).toBe("newsprint");
  await menu(page).click();
  await expect(choice(page, "newsprint")).toBeChecked();
  expect(errors).toEqual([]);
});

for (const theme of named) {
  test(`${theme}: a tracked change is struck and underlined, and each wash stands off the paper`, async ({ page }) => {
    await page.addInitScript(([key, theme]) => localStorage.setItem(key!, theme!), [themeKey, theme]);
    const editor = await pending(page);
    expect(await worn(page)).toBe(theme);
    const marks = await editor.evaluate(el => {
      const read = (selector: string) => { const style = getComputedStyle(el.querySelector(selector)!); return [style.textDecorationLine, style.backgroundColor]; };
      return { del: read("del"), ins: read("ins"), paper: getComputedStyle(el.closest("main")!).backgroundColor };
    });
    expect(marks.del[0]).toBe("line-through");
    expect(marks.ins[0]).toBe("underline");
    expect(new Set([marks.del[1], marks.ins[1], marks.paper]).size).toBe(3);
  });
}

test("the slip has one even frame, and one pen line runs from the passage to its foot", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await pending(page);
  const frame = await page.locator(".action-bar").evaluate(el => {
    const block = el.closest(".ProseMirror-widget")!.previousElementSibling!;
    const line = (owner: Element) => {
      const style = getComputedStyle(owner, "::before"), box = owner.getBoundingClientRect(), edge = parseFloat(getComputedStyle(owner).borderLeftWidth);
      const top = box.top + edge + parseFloat(style.top);
      return { x: box.left + edge + parseFloat(style.left), top, bottom: top + parseFloat(style.height), width: style.borderLeftWidth, colour: style.borderLeftColor, opacity: style.opacity };
    };
    const style = getComputedStyle(el);
    return {
      passage: line(block), slip: line(el), block: block.getBoundingClientRect().toJSON(), bar: el.getBoundingClientRect().toJSON(),
      widths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
      colours: new Set([style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor]).size,
      slipEdge: getComputedStyle(block, "::after").content,
    };
  });
  expect(frame.widths).toEqual(["1px", "1px", "1px", "1px"]);
  expect(frame.colours).toBe(1);
  expect(frame.slipEdge).toBe("none");
  expect(frame.passage).toMatchObject({ width: "2px", opacity: "1" });
  expect(frame.slip).toMatchObject({ width: "2px", colour: frame.passage.colour, opacity: "1" });
  expect(frame.slip.x).toBeCloseTo(frame.passage.x, 1);
  expect(frame.passage.top).toBeCloseTo(frame.block.top, 1);
  // No gap between the two strokes, and the line ends with the slip.
  expect(frame.slip.top).toBeCloseTo(frame.passage.bottom, 1);
  expect(frame.slip.bottom).toBeCloseTo(frame.bar.bottom, 1);
});

// Every pen-line stroke beside the marked blocks and the slip, in page order, once the bar has settled.
function strokes(page: Page) {
  return page.locator(".action-bar").evaluate(async bar => {
    await Promise.all(document.getAnimations().map(animation => animation.finished));
    const line = (owner: Element) => {
      const style = getComputedStyle(owner, "::before"), box = owner.getBoundingClientRect(), frame = getComputedStyle(owner);
      const top = box.top + parseFloat(frame.borderTopWidth) + parseFloat(style.top);
      return { tag: owner.tagName, x: box.left + parseFloat(frame.borderLeftWidth) + parseFloat(style.left), top, bottom: top + parseFloat(style.height),
        shown: style.content !== "none" && style.opacity === "1", clips: frame.overflowX !== "visible" };
    };
    return [...bar.closest('[data-testid="editor"]')!.children].filter(block => !block.contains(bar)).concat(bar).map(line).filter(stroke => stroke.shown);
  });
}

async function expectOneLine(page: Page, tags: string[]) {
  const lines = await strokes(page);
  expect(lines.map(line => line.tag)).toEqual(tags);
  // A block that clipped its overflow would hide its own stroke in the margin.
  expect(lines.filter(line => line.clips).map(line => line.tag)).toEqual([]);
  for (const [i, line] of lines.entries()) {
    expect(line.x, line.tag).toBeCloseTo(lines[0]!.x, 1);
    if (i) expect(line.top, `${line.tag} after ${lines[i - 1]!.tag}`).toBeLessThanOrEqual(lines[i - 1]!.bottom + 0.05);
  }
}

for (const width of [1280, 360]) {
  test(`at ${width}px the pen line keeps one axis and one stroke across paragraphs, lists, quotations, rules, fences and whole-block changes, and leaves out an unchanged block`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const slip = width > 640 ? ["FORM"] : [];
    const editor = await open(page);
    const target = async (markdown: string) => editor.evaluate((el, markdown) => {
      const tiptap = (el as TiptapEditorHTMLElement).editor!;
      tiptap.commands.setContent(markdown, { contentType: "markdown" });
      const doc = tiptap.state.doc, from = doc.child(0).nodeSize + 1;
      tiptap.commands.setTextSelection({ from, to: doc.content.size - doc.lastChild!.nodeSize - 2 });
      tiptap.view.focus();
    }, `Outside the passage.\n\n${markdown}\n\nOutside again.`);
    // A model's answer for exactly the target sent, whether or not the demo has a rule for it.
    const reply = (replacement: string) => page.route("**/api/suggestions", route => {
      const { documentId, baseRevision, markdown, target, instruction, history } = route.request().postDataJSON();
      return route.fulfill({ json: { suggestion: { id: "reply", documentId, baseRevision, target, original: markdown.slice(target.from, target.to),
        replacement, rationale: "Tightened the wording.", instruction, history } } });
    }, { times: 1 });

    // Asking: every block of the target, a quotation that ends in a rule, a rule inside its proof mark, a fence.
    await target("We utilize very clear words.\n\n- We utilize a list item.\n- A second item stays.\n\n> We utilize a quotation.\n>\n> ---\n\nWe utilize the end.\n\n---\n\n```\nwe.utilize(code)\n```");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByTestId("prompt")).toBeFocused();
    await expectOneLine(page, ["P", "UL", "BLOCKQUOTE", "P", "MARK", "PRE", ...slip]);
    await page.keyboard.press("Escape");

    // Pending: a struck rule, a new paragraph after it, a list changed in place and a struck quotation.
    await target("We utilize very clear words.\n\n---\n\n- We utilize a list item.\n- A second item stays.\n\n> We utilize a quotation.");
    await reply("We use clear words.\n\nA whole new paragraph arrives here.\n\n- We use a list item.\n- A second item stays.\n- A third item is added.");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await expectOneLine(page, ["P", "DEL", "INS", "UL", "DEL", ...slip]);
    await page.keyboard.press("Escape");

    // Pending: a quotation that ends in a rule, a list whose last item holds a quotation, a paragraph and a fence,
    // each changed in place. What they hold stays inside them, and the quotation's own rule ends with its words.
    await target("> We utilize a quotation.\n>\n> ---\n\n- We utilize an item.\n\n  > A quotation inside it.\n\nWe utilize words.\n\n```\nwe.utilize(code)\n```");
    await reply("> We use a quotation.\n>\n> ---\n\n- We use an item.\n\n  > A quotation inside it.\n\nWe use words.\n\n```\nwe.use(code)\n```");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await expectOneLine(page, ["BLOCKQUOTE", "UL", "P", "PRE", ...slip]);
    expect(await editor.locator(":scope > blockquote").evaluate(quote => quote.getBoundingClientRect().bottom - quote.lastElementChild!.getBoundingClientRect().bottom)).toBeLessThan(1);
    await page.keyboard.press("Escape");

    // Pending: the line marks what changed, so an unchanged block in the middle of the passage carries none.
    await target("We utilize words.\n\nThis one stays as it is.\n\nWe utilize more words.");
    await reply("We use words.\n\nThis one stays as it is.\n\nWe use more words.");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("quick-improve").click();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    const marked = await strokes(page);
    expect(marked.map(line => line.tag)).toEqual(["P", "P", ...slip]);
    expect(marked[1]!.top).toBeGreaterThan(marked[0]!.bottom);
  });
}

test("on a phone the dock's top edge is its only pen line", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await pending(page);
  const dock = await page.locator(".action-bar").evaluate(el => {
    const style = getComputedStyle(el);
    return { position: style.position, widths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
      line: getComputedStyle(el, "::before").content, footer: getComputedStyle(el.closest("main")!, "::after").content };
  });
  expect(dock).toEqual({ position: "fixed", widths: ["2px", "0px", "0px", "0px"], line: "none", footer: "none" });
});

test("a key that is off is a hollow blank, not a dashed box, and turning on or off never moves the row", async ({ page }) => {
  const editor = await open(page);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  // Read each state once its 140 ms fill has settled.
  const look = (key: ReturnType<Page["locator"]>) => key.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
    const style = getComputedStyle(el);
    return { border: style.borderTopStyle, fill: style.backgroundColor, cursor: style.cursor, width: el.getBoundingClientRect().width };
  });
  const ask = page.locator(".action-bar button[type=submit]");
  await expect(ask).toBeDisabled();
  const off = await look(ask);
  expect(off).toMatchObject({ border: "solid", fill: "rgba(0, 0, 0, 0)", cursor: "not-allowed" });
  await page.getByTestId("prompt").fill("Warmer");
  await expect(ask).toBeEnabled();
  const live = await look(ask);
  expect(live.fill).not.toBe("rgba(0, 0, 0, 0)");
  expect(live.width).toBe(off.width);
  await page.getByTestId("prompt").fill("fail:GeneratorRateLimited");
  await page.getByTestId("prompt").press("Enter");
  const retry = page.getByTestId("retry");
  await expect(retry).toBeEnabled();
  const again = await look(retry);
  await page.getByTestId("refine").fill(" ");
  await expect(retry).toBeDisabled();
  expect((await look(retry)).width).toBe(again.width);
});

for (const theme of themes) {
  test(`${theme}: a field that is off is greyed toward the ink, not only given a lighter edge, and its words stay readable`, async ({ page }) => {
    if (theme !== "system") await page.addInitScript(([key, theme]) => localStorage.setItem(key!, theme!), [themeKey, theme]);
    const editor = await pending(page), refine = page.getByTestId("refine");
    await refine.fill("shorter");
    // Read each state once its 140 ms fill has settled: mid-way, the colour is an interpolation in another space.
    const look = () => refine.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
      const luminance = (color: string) => {
        // A mixed colour computes as color(srgb r g b) on 0 to 1; a plain one as rgb(r, g, b) on 0 to 255. Anything else is not read.
        if (!/^(rgb\(|color\(srgb )/.test(color)) throw new Error(`unread colour ${color}`);
        const scale = color.startsWith("color(") ? 1 : 255;
        const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map(v => Number(v) / scale).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const ratio = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
      const style = getComputedStyle(el), placeholder = getComputedStyle(el, "::placeholder").color, ink = getComputedStyle(document.body).color;
      return {
        fill: style.backgroundColor, edge: style.borderTopColor, words: ratio(style.color, style.backgroundColor),
        placeholder: ratio(placeholder, style.backgroundColor), ink: ratio(ink, style.backgroundColor),
      };
    });
    const on = await look();
    // Storage fills up and the next keystroke's save fails: the field waits.
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); }; });
    await editor.getByRole("listitem").last().click();
    await page.keyboard.type(" Full.");
    await expect(refine).toBeDisabled();
    const off = await look();
    // Greyed toward the ink in light and dark alike: its ground moves closer to the text colour than an enabled field's.
    expect(off.fill).not.toBe(on.fill);
    expect(off.ink).toBeLessThan(on.ink / 1.1);
    expect(off.edge).not.toBe(on.edge);
    expect(off.words).toBeGreaterThanOrEqual(4.5);
    expect(off.placeholder).toBeGreaterThanOrEqual(4.5);
  });
}

for (const width of [360, 1280]) {
  test(`Theme closes when focus leaves its list or the page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await open(page);
    const trigger = menu(page), system = choice(page, "system"), paper = choice(page, "paper");
    for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(system).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(paper).toBeFocused();
    await expect(paper).toBeChecked();
    await page.evaluate(() => window.addEventListener("blur", () => { document.body.dataset.leftPage = "true"; }, { once: true }));
    const writers = page.locator("header [data-connection=connected] li[data-own] > button"); // This writer's own entry opens the roster's first stop.
    await expect(writers).toBeVisible(); // Saving can finish before the room has connected.
    await page.keyboard.press("Tab");
    await expect(writers).toBeFocused(); await expect(paper).toBeHidden();
    const invite = page.getByRole("button", { name: "Copy link", exact: true });
    await page.keyboard.press("Tab");
    await expect(invite).toBeFocused();
    await page.keyboard.press("Tab");
    await expect.poll(() => page.evaluate(() => ({ focused: document.hasFocus(), left: document.body.dataset.leftPage })))
      .toEqual({ focused: false, left: "true" });
    await expect(paper).toBeHidden();
    await page.keyboard.press("Shift+Tab");
    await expect(invite).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(writers).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(trigger).toBeFocused();
    await expect(paper).toBeHidden();
    await expect.poll(() => worn(page)).toBe("paper");

    await page.keyboard.press("Enter");
    await expect(paper).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(trigger).toBeFocused();
    await expect(paper).toBeHidden();
    await expect.poll(() => worn(page)).toBe("paper");
  });
}

test.describe("phone masthead hit areas", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  test("Chiri has its own 44px square and the title and Theme keep theirs", async ({ page }) => {
    await open(page);
    const distances = await page.getByRole("banner").evaluate(header => {
      const targets = [header.querySelector(".wordmark")!, header.querySelector("button[aria-haspopup=dialog]")!, header.querySelector(".menu-button")!];
      const bottom = header.getBoundingClientRect().bottom;
      const heights = targets.map(() => new Uint8Array(innerWidth));
      const squares = targets.map((): { x: number; top: number } | null => null);
      let overlaps = 0, spill = 0;
      for (let y = 0; y + 0.5 < bottom + 12; y++) {
        const runs = [0, 0, 0];
        for (let x = 0; x < innerWidth; x++) {
          const hits = document.elementsFromPoint(x + 0.5, y + 0.5).filter(el => targets.includes(el));
          if (hits.length > 1) overlaps++;
          if (hits.length && y + 0.5 >= bottom) spill++;
          targets.forEach((target, i) => {
            runs[i] = hits.includes(target) ? runs[i]! + 1 : 0;
            const column = heights[i]!;
            column[x] = runs[i]! >= 44 ? column[x]! + 1 : 0;
            if (column[x] === 44 && !squares[i]) squares[i] = { x: x - 21, top: y - 43 };
          });
        }
      }
      return { overlaps, spill, squares };
    });
    expect(distances).toMatchObject({ overlaps: 0, spill: 0 });
    expect(distances.squares).not.toContain(null);
    const [mark, , theme] = distances.squares;
    // Hit the extended home area with touch. We are already at home, so the trusted click leaves this draft alone.
    const home = page.getByRole("link", { name: copy.wordmark });
    await home.evaluate(el => el.addEventListener("click", event => { if (event.isTrusted) el.setAttribute("data-tapped", "true"); }, { once: true }));
    await page.touchscreen.tap(mark!.x, mark!.top + 4);
    await expect(home).toHaveAttribute("data-tapped", "true");
    // Tap in Theme's invisible reach, and again to close it without reopening.
    await page.touchscreen.tap(theme!.x, theme!.top + 4);
    await expect(choice(page, "system")).toBeVisible();
    await page.touchscreen.tap(theme!.x, theme!.top + 4);
    await expect(choice(page, "system")).toBeHidden();
    await page.keyboard.press("ArrowDown");
    await expect(choice(page, "system")).toBeHidden();
    await expect.poll(() => worn(page)).toBe("system");
  });
});

for (const pointer of ["fine", "coarse"] as const) {
  test.describe(`${pointer} pointer at 360px`, () => {
    test.use({ hasTouch: pointer === "coarse", viewport: { width: 360, height: 740 } });
    test("the theme menu keeps the masthead's ordinary height, a second menu fits beside it, and its target is full size", async ({ page }) => {
      await open(page);
      const header = page.getByRole("banner");
      // The longest provider name is the tightest case for the first row.
      await header.getByText(copy["demo.badge"], { exact: true }).evaluate((el, text) => { el.textContent = text; }, copy["provider.openrouter"]);
      const measured = await menu(page).evaluate((button, badgeText) => {
        const banner = button.closest("header")!, tools = button.parentElement!, mark = banner.querySelector(".wordmark")!;
        const height = () => banner.getBoundingClientRect().height;
        const withMenu = height();
        tools.style.display = "none";
        const without = height();
        tools.style.display = "";
        // A second menu of the same kind, as the document list will add.
        const second = tools.appendChild(button.cloneNode(true) as HTMLElement);
        const range = document.createRange();
        range.selectNodeContents(mark);
        const text = range.getBoundingClientRect(), badge = [...banner.children].find(el => el.textContent === badgeText)!.getBoundingClientRect();
        const first = button.getBoundingClientRect(), added = second.getBoundingClientRect();
        const result = {
          withMenu, without, withTwo: height(),
          oneRow: Math.abs(added.top - first.top) < 1 && Math.abs(first.top + first.height / 2 - (text.top + text.height / 2)) < first.height / 2,
          apart: text.right <= badge.left && badge.right <= Math.min(first.left, added.left), inside: added.right <= banner.getBoundingClientRect().right,
        };
        second.remove();
        return result;
      }, copy["provider.openrouter"]);
      expect(measured.withMenu).toBe(measured.without);
      expect(measured.withTwo).toBe(measured.without);
      expect(measured).toMatchObject({ oneRow: true, apart: true, inside: true });
      // The document's title keeps the whole second line except its save state.
      const room = await header.evaluate(banner => {
        const style = getComputedStyle(banner), save = banner.querySelector("[data-save]")!.getBoundingClientRect();
        const title = [...banner.children].find(el => el.textContent === "A shelf for spare seeds")!.getBoundingClientRect();
        return { title: title.width, rest: banner.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - save.width - parseFloat(style.columnGap) };
      });
      expect(room.title).toBeGreaterThanOrEqual(room.rest - 1);
      // Compact to the eye, the full control size to the hand.
      expect(await menu(page).evaluate(button => {
        const box = button.getBoundingClientRect(), reach = parseFloat(getComputedStyle(button).minWidth) / 2 - 1;
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        return [y - reach, y + reach].every(at => button.contains(document.elementFromPoint(x, at)));
      })).toBe(true);
      await menu(page).click();
      await expect(choice(page, "system")).toBeInViewport({ ratio: 1 });
      await expect(choice(page, "lamplight")).toBeInViewport({ ratio: 1 });
    });
  });
}
