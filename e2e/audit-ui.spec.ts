import { expect, test, type Page } from "@playwright/test";

async function open(page: Page) {
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expect(editor).toHaveAttribute("data-collab", "connected");
  return editor;
}

async function paste(page: Page, text: string) {
  await page.evaluate(text => navigator.clipboard.writeText(text), text);
  await page.keyboard.press("ControlOrMeta+v");
}

async function ask(page: Page, instruction: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(instruction);
  await page.keyboard.press("Enter");
}

function readingPosition(page: Page, subject: "caret" | "change") {
  return page.evaluate(subject => {
    const range = document.createRange();
    if (subject === "caret") {
      const selection = getSelection();
      if (selection?.isCollapsed && selection.focusNode) range.setStart(selection.focusNode, selection.focusOffset);
    } else {
      const change = document.querySelector("del, ins");
      const text = change && document.createTreeWalker(change, NodeFilter.SHOW_TEXT).nextNode();
      if (text) range.selectNodeContents(text);
    }
    const line = range.getClientRects()[0];
    const bar = document.querySelector(".action-bar")!;
    const top = document.querySelector("header")!.getBoundingClientRect().bottom;
    const bottom = Math.min(innerHeight, bar.getBoundingClientRect().top);
    const gap = parseFloat(getComputedStyle(bar).rowGap);
    return { readable: !!line && line.height > 0 && line.top >= top && line.bottom <= bottom,
      spaced: !!line && line.height > 0 && line.top >= top + gap && line.bottom <= bottom - gap,
      line: line && [line.top, line.bottom], top, bottom, gap };
  }, subject);
}

async function expectSettledCaret(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => {
    const bar = document.querySelector(".action-bar")!;
    let y = scrollY, top = bar.getBoundingClientRect().top, lastMove = performance.now();
    const afterLayout = (now: number) => {
      const barTop = bar.getBoundingClientRect().top;
      if (y !== scrollY || top !== barTop) { y = scrollY; top = barTop; lastMove = now; }
      if (now - lastMove > 100) resolve();
      else requestAnimationFrame(afterLayout);
    };
    requestAnimationFrame(afterLayout);
  }));
  await expect.poll(() => readingPosition(page, "caret")).toMatchObject({ readable: true, spaced: true });
}

for (const width of [1280, 360]) test.describe(`UI audit at ${width}px`, () => {
  const phone = width === 360;
  test.use({ viewport: { width, height: phone ? 740 : 720 }, isMobile: phone, hasTouch: phone,
    permissions: ["clipboard-read", "clipboard-write"] });

  for (const returning of ["Shift+Tab", "Documents"]) test(`returning to a long passage via ${returning} reveals the caret before and after the next key`, async ({ page }) => {
    const editor = await open(page);
    const paragraph = editor.getByRole("paragraph").filter({ hasText: "seed shelf" });
    const original = await paragraph.innerText();
    const box = (await paragraph.boundingBox())!;
    await paragraph.click({ position: { x: box.width - 3, y: box.height - 3 } });
    await paste(page, (` ${original}`).repeat(14));
    await ask(page, "Improve");
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await page.keyboard.type("r");
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => readingPosition(page, "caret")).toMatchObject({ readable: true });
    if (returning === "Documents") {
      await page.mouse.move(width / 2, 380);
      await page.mouse.wheel(0, -8000);
      await expect.poll(() => readingPosition(page, "caret")).toMatchObject({ readable: false });
      const before = await page.evaluate(() => scrollY);
      await page.keyboard.press("ControlOrMeta+o");
      const title = page.getByRole("button", { name: /^Document, / });
      await expect(title).toHaveAttribute("aria-expanded", "true");
      await page.mouse.wheel(0, 300);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
      await page.keyboard.press("Escape");
      await expect(editor).toBeFocused();
      await expect.poll(() => readingPosition(page, "caret")).toMatchObject({ readable: true });
    }
    await expectSettledCaret(page);
    await page.keyboard.press("X");
    await expect(editor).toHaveAttribute("data-session-state", "stale");
    await expect(paragraph).toContainText("X");
    await expectSettledCaret(page);
  });

  for (const wheel of ["a wheel scroll", "a live wheel glide"]) test(`Show change still reveals the line after immediate Tab following ${wheel}`, async ({ page }) => {
    const editor = await open(page);
    const paragraph = editor.getByRole("paragraph").filter({ hasText: "seed shelf" });
    const original = await paragraph.innerText();
    await paragraph.click();
    await paste(page, (` ${original}`).repeat(21));
    const reply = Promise.withResolvers<void>();
    await page.route("**/api/suggestions", async route => { await reply.promise; await route.continue(); }, { times: 1 });
    await editor.getByRole("paragraph").first().click();
    await ask(page, "Shorten");
    await expect(editor).toHaveAttribute("data-session-state", "generating");
    await page.mouse.move(width / 2, 400);
    await page.mouse.wheel(0, 8000);
    const last = editor.getByRole("listitem").last();
    await expect(last).toBeInViewport();
    await last.click();
    await page.keyboard.type(" Still writing.");
    reply.resolve();
    await expect(editor).toHaveAttribute("data-session-state", "pending");
    await page.keyboard.type(" Yes.");
    const show = page.getByTestId("show");
    await expect(show).toBeInViewport({ ratio: 1 });
    if (!phone) await expect(show).toHaveAttribute("data-floating-show", "");
    if (wheel === "a live wheel glide") {
      const box = (await show.boundingBox())!;
      const before = await show.evaluate(button => {
        let moving = false;
        document.addEventListener("scroll", () => { moving = true; }, { passive: true });
        document.addEventListener("scrollend", () => { moving = false; });
        button.addEventListener("click", event => {
          document.body.dataset.clickedDuringGlide = String(event.isTrusted && moving);
        }, { once: true });
        return scrollY;
      });
      const cdp = await page.context().newCDPSession(page);
      await Promise.all([
        cdp.send("Input.synthesizeScrollGesture", {
          x: width / 2, y: 400, yDistance: 420, speed: 650, gestureSourceType: "mouse",
        }),
        page.waitForFunction(y => scrollY !== y, before).then(async () => {
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          await page.keyboard.press("Tab");
        }),
      ]);
      await expect(page.locator("body")).toHaveAttribute("data-clicked-during-glide", "true");
    } else {
      await show.click();
      await page.keyboard.press("Tab");
    }
    await expect(show).toHaveCount(0);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await readingPosition(page, "change")).toMatchObject({ readable: true });
    await expect(page.getByTestId("accept")).toBeFocused();
  });

  for (const kind of ["Ask", "Refine"]) test(`${kind} holds the entire instruction until it fits`, async ({ page }) => {
    const editor = await open(page);
    await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
    if (kind === "Refine") {
      await ask(page, "Improve");
      await expect(editor).toHaveAttribute("data-session-state", "pending");
    } else await page.keyboard.press("ControlOrMeta+k");
    const field = page.getByTestId(kind === "Refine" ? "refine" : "prompt");
    const state = kind === "Refine" ? "pending" : "prompting";
    await expect(field).toBeFocused();
    const sent: string[] = [];
    page.on("request", request => { if (request.url().endsWith("/api/suggestions")) sent.push(request.postDataJSON().instruction); });
    const keep = "Keep the practical details. ".repeat(18) + "Do not change the dates or the unit prices.";
    const limit = keep.slice(47);
    const warning = "47 characters over the 500-character limit.";
    await paste(page, keep);
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue(keep);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(new RegExp(warning));
    await expect(page.getByRole("alert").filter({ hasText: warning })).toBeVisible();
    await expect(editor).toHaveAttribute("data-session-state", state);
    expect(sent).toEqual([]);
    await page.keyboard.press("ControlOrMeta+a");
    await paste(page, limit);
    await expect(page.getByRole("alert").filter({ hasText: warning })).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(() => sent).toEqual([limit]);
  });

  test("the invitation copies this address without opening Documents", async ({ page }) => {
    await open(page);
    const link = page.getByRole("button", { name: "Copy link", exact: true });
    const title = page.getByRole("button", { name: /^Document, / });
    await expect(link).toHaveAccessibleDescription("Anyone with this link can edit this document.");
    const [linkBox, titleBox] = await Promise.all([link.boundingBox(), title.boundingBox()]);
    expect(linkBox!.height).toBeGreaterThanOrEqual(phone ? 44 : 34);
    expect(linkBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height);
    if (phone) await link.tap();
    else {
      for (let i = 0; i < 12 && !await link.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      await page.keyboard.press("Enter");
    }
    await expect(page.locator('[aria-live="polite"][aria-atomic="true"]').filter({ hasText: "Link copied." })).toBeVisible();
    await expect(title).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  });

  for (const name of ["model", "theme"]) test(`the ${name} menu takes its first arrow on the checked item`, async ({ page }) => {
    const offers = [{ id: "demo/first", name: "First model" }, { id: "demo/second", name: "Second model" }];
    await page.route("**/api/models", route => route.fulfill({ json: { provider: "Demo mode", models: offers, default: offers[0]!.id } }));
    await open(page);
    const trigger = page.getByRole("button", { name: name === "model" ? /^(First|Second) model$/ : "Theme", exact: true });
    await expect(trigger).toBeVisible();
    for (let i = 0; i < 12 && !await trigger.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    const menu = page.locator(".menu").filter({ has: page.locator(`input[name=${name}]`) });
    await menu.evaluate(menu => {
      // Capture before the component's toggle handler: native opening has already run its focus steps.
      menu.addEventListener("toggle", event => {
        if ((event as ToggleEvent).newState === "open") {
          menu.setAttribute("data-audit-open-focus", String(menu.querySelector(":checked") === document.activeElement));
        } else menu.removeAttribute("data-audit-open-focus");
      }, { capture: true });
    });
    for (let i = 0; i < 16; i++) {
      const checked = menu.locator("input:checked");
      const previous = await checked.inputValue();
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      await expect(menu).toHaveAttribute("data-audit-open-focus", "true");
      await expect(checked).not.toHaveValue(previous);
      await expect(checked).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(menu).not.toHaveAttribute("data-audit-open-focus");
    }
  });
});
