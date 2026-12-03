import { expect, test, type Page, type Route } from "@playwright/test";
import { Schema } from "effect";
import { SuggestionRequest } from "../src/domain/request";

const first = { id: "demo/first", name: "First model" }, second = { id: "demo/second", name: "DeepSeek V4.1 Flash" };
const list = (models = [first, second]) => ({ provider: "Demo mode", models, default: first.id });
const button = (page: Page, { name }: typeof first) => page.getByRole("button", { name, exact: true });
const radio = (page: Page, { name }: typeof first) => page.getByRole("radio", { name, exact: true });
const sent = (page: Page) => page.waitForRequest(req => req.url().endsWith("/api/suggestions"));
const respond = async (route: Route) => {
  const { documentId, baseRevision, markdown, target, instruction, history, model } = Schema.decodeUnknownSync(SuggestionRequest)(route.request().postDataJSON());
  await route.fulfill({ json: { suggestion: { id: "mock-reply", documentId, baseRevision, target, original: markdown.slice(target.from, target.to),
    replacement: "A plainer sentence.", rationale: "Remove filler.", instruction, history, model } } });
};

test("the model menu fits both mastheads, takes real keys and remembers the writer's next model", async ({ page }) => {
  let offers = [first, second];
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route("**/api/models", async route => { await promise; await route.fulfill({ json: list(offers) }); });
  await page.route("**/api/suggestions", respond);
  await page.goto("/");
  const editor = page.getByTestId("editor"), header = page.getByRole("banner");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await expect(header.getByText("Demo mode", { exact: true })).toBeVisible();
  const footprint = async (width: number) => {
    await page.setViewportSize({ width, height: 800 });
    return header.evaluate(el => [el.getBoundingClientRect().height, document.documentElement.scrollWidth]);
  };
  const desktop = await footprint(1280), phone = await footprint(360);
  expect(phone[1]).toBe(360);
  resolve();
  await button(page, first).focus();
  await page.keyboard.press("Enter");
  await expect(radio(page, first)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(radio(page, second)).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(button(page, second)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(radio(page, second)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, second)).toBeFocused();
  await button(page, second).click();
  await expect(radio(page, second)).toBeFocused();
  const bounds = await radio(page, second).locator("..").boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(360);
  await page.keyboard.press("Escape");
  expect(await footprint(360)).toEqual(phone);
  expect(await footprint(1280)).toEqual(desktop);
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  const post = sent(page);
  await page.keyboard.press("Enter");
  expect((await post).postDataJSON().model).toBe(second.id);
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
  await expect(page.getByTestId("accept")).toHaveAccessibleDescription(`${second.name} · Remove filler.`);
  await page.reload();
  await expect(button(page, second)).toBeVisible();
  offers = [first, { id: "demo/third", name: "Other model" }];
  await page.reload();
  await expect(button(page, first)).toBeVisible();
  await expect(header.getByRole("alert")).toHaveCount(0);
});

test("another tab cannot redirect a submitted request while its model list loads", async ({ page, context }) => {
  const peer = await context.newPage();
  await peer.route("**/api/models", route => route.fulfill({ json: list() }));
  await peer.goto("/");
  await button(peer, first).click();
  await expect(radio(peer, first)).toBeFocused();
  await peer.keyboard.press("ArrowDown");
  await peer.keyboard.press("Enter");
  await expect(button(peer, second)).toBeFocused();

  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route("**/api/models", async route => { await promise; await route.fulfill({ json: list() }); });
  await page.route("**/api/suggestions", respond);
  await page.goto("/");
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  const post = sent(page);
  await page.keyboard.press("Enter");
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  await peer.keyboard.press("Enter");
  await expect(radio(peer, second)).toBeFocused();
  await peer.keyboard.press("ArrowUp");
  await peer.keyboard.press("Enter");
  await expect(button(peer, first)).toBeFocused();
  resolve();
  expect((await post).postDataJSON().model).toBe(second.id);
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
  await expect(button(page, first)).toBeVisible();
});

test("failed discovery cannot spend on a different model, and the next lookup restores the menu", async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  let available = true;
  await page.route("**/api/models", async route => {
    if (available) return route.fulfill({ json: list() });
    await promise;
    await route.fulfill({ status: 503 });
  });
  await page.route("**/api/suggestions", respond);
  await page.goto("/");
  await button(page, first).click();
  await expect(radio(page, first)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(button(page, second)).toBeFocused();
  available = false;
  await page.reload();
  const editor = page.getByTestId("editor");
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await editor.getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  const generate = sent(page);
  await page.keyboard.press("Enter");
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  resolve();
  expect((await generate).postDataJSON().model).toBe(second.id);
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
  await expect(page.getByTestId("accept")).toHaveAccessibleDescription(`${second.name} · Remove filler.`);
  await expect(page.getByRole("status", { name: "" }).filter({ hasText: "Suggestion ready:" })).toHaveText(`Suggestion ready: ${second.name} · Remove filler.`);
  available = true;
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.keyboard.type("Shorter");
  const refine = sent(page);
  await page.keyboard.press("Enter");
  expect((await refine).postDataJSON().model).toBe(second.id);
  await expect(button(page, second)).toBeVisible();
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
});

test("a legacy choice can be used without reading its identifier as a model name", async ({ page }) => {
  await page.addInitScript(id => localStorage.setItem("chiri.model", id), second.id);
  let available = false;
  await page.route("**/api/models", route => available ? route.fulfill({ json: list() }) : route.fulfill({ status: 503 }));
  await page.route("**/api/suggestions", respond);
  await page.goto("/");
  await page.getByTestId("editor").getByRole("paragraph").filter({ hasText: "seed shelf" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  const post = sent(page);
  await page.keyboard.press("Enter");
  expect((await post).postDataJSON().model).toBe(second.id);
  await expect(page.locator("#suggestion-reason")).toHaveText("Remove filler.");
  await expect(page.getByTestId("accept")).toHaveAccessibleDescription("Remove filler.");
  await expect(page.getByRole("status").filter({ hasText: "Suggestion ready:" })).toHaveText("Suggestion ready: Remove filler.");
  available = true;
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.keyboard.type("Shorter");
  const refine = sent(page);
  await page.keyboard.press("Enter");
  expect((await refine).postDataJSON().model).toBe(second.id);
  await expect(button(page, second)).toBeVisible();
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
});

test("a different choice cannot relabel a waiting reply; Refine and Regenerate each use the current model", async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route("**/api/models", route => route.fulfill({ json: list() }));
  await page.route("**/api/suggestions", async route => { await promise; await respond(route); });
  await page.goto("/");
  const editor = page.getByTestId("editor"), passage = editor.getByRole("paragraph").filter({ hasText: "seed shelf" });
  await expect(editor).toHaveAttribute("data-save-state", "saved");
  await passage.click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("prompt")).toBeFocused();
  await page.keyboard.type("Improve");
  const generate = sent(page);
  await page.keyboard.press("Enter");
  expect((await generate).postDataJSON().model).toBe(first.id);
  await button(page, first).click();
  await expect(radio(page, first)).toBeFocused();
  await radio(page, second).check();
  await page.keyboard.press("Escape");
  await expect(button(page, second)).toBeFocused();
  await expect(editor).toHaveAttribute("data-session-state", "generating");
  resolve();
  await expect(page.locator("#suggestion-reason")).toHaveText(`${first.name} · Remove filler.`);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("refine")).toBeFocused();
  await page.keyboard.type("Shorter");
  const refine = sent(page);
  await page.keyboard.press("Enter");
  expect((await refine).postDataJSON()).toMatchObject({ model: second.id, history: [{ instruction: "Improve", replacement: "A plainer sentence." }] });
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
  await button(page, second).click();
  await expect(radio(page, second)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  await expect(button(page, first)).toBeFocused();
  await expect(page.locator("#suggestion-reason")).toHaveText(`${second.name} · Remove filler.`);
  await passage.click();
  await page.keyboard.type("x");
  await expect(editor).toHaveAttribute("data-session-state", "stale");
  const regenerate = sent(page);
  await page.getByTestId("regenerate").click();
  expect((await regenerate).postDataJSON().model).toBe(first.id);
  await expect(page.locator("#suggestion-reason")).toHaveText(`${first.name} · Remove filler.`);
});

const trial = [
  { id: "openai/gpt-6.1-terra", name: "GPT 6.1 Terra", note: "Slower in our tests" },
  { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", note: "Quick in our tests" },
  { id: "openai/gpt-6-luna", name: "GPT Luna", note: "Low cost in our tests" },
  { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", note: "Passed nearly all our test edits" },
  { id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5", note: "Cost more in our tests" },
  { id: "mistralai/mistral-small-2603", name: "Mistral Small", note: "Struggled on our test edits" },
] as const;
const unmeasured = { id: "demo/long", name: "Another model with a longer name" };
const nameless = { id: "demo/unnamed", name: "demo/unnamed" };

for (const width of [1280, 360]) test.describe(`model menu at ${width}px`, () => {
  test.use({ viewport: { width, height: 800 }, hasTouch: width === 360 });

  test("shows which control opens, what was measured, and the choice without widening the masthead", async ({ page }) => {
    const [terra, flash, luna, haiku, sonnet, mistral] = trial;
    const { promise, resolve } = Promise.withResolvers<void>();
    await page.route("**/api/models", async route => {
      await promise;
      await route.fulfill({ json: { provider: "Demo mode", default: terra.id, models: [terra, unmeasured, flash, luna, haiku,
        { id: sonnet.id, name: sonnet.id }, { id: mistral.id, name: mistral.id }, nameless] } });
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByTestId("editor")).toHaveAttribute("data-collab", "connected");
    const header = page.getByRole("banner"), presence = header.locator("[data-connection]");
    const badge = header.getByText("Demo mode", { exact: true });
    const measure = () => header.evaluate(el => ({ height: el.getBoundingClientRect().height, width: document.documentElement.scrollWidth }));
    await expect(presence).toBeVisible();
    await expect(badge).toBeVisible();
    const before = await measure();
    resolve();
    const trigger = button(page, terra), group = page.getByRole("group", { name: "Model", exact: true });
    await expect(trigger).toHaveAccessibleDescription("Choose a model for your next suggestion.");
    for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveCSS("outline-style", "solid");
    await expect(trigger).toHaveCSS("outline-width", "2px");
    expect(await trigger.evaluate(el => getComputedStyle(el, "::before").borderRightStyle)).toBe("solid");
    await page.keyboard.press("Space");
    await expect(radio(page, terra)).toBeFocused();
    await expect(radio(page, terra)).toBeChecked();
    for (const model of trial) await expect(radio(page, model)).toHaveAccessibleDescription(model.note);
    await expect(radio(page, unmeasured).locator("..")).toHaveText(unmeasured.name);
    await expect(group).not.toContainText(nameless.id);
    await expect(group.getByRole("radio", { name: "Model 8", exact: true })).toBeVisible();

    // The explicitly polite, atomic announcement changes once per choice and not when reopening or closing.
    const status = header.getByRole("status").filter({ hasText: /for your next suggestion\./ });
    const changes = await header.evaluateHandle(el => {
      const changed: string[] = [];
      new MutationObserver(records => {
        for (const record of records) {
          const region = (record.target instanceof Element ? record.target : record.target.parentElement)?.closest('[role="status"]');
          if (region?.textContent?.endsWith(" for your next suggestion.")) changed.push(region.textContent);
        }
      }).observe(el, { childList: true, characterData: true, subtree: true });
      return changed;
    });
    await page.keyboard.press("ArrowDown");
    await expect(radio(page, unmeasured)).toBeFocused();
    await expect(radio(page, unmeasured)).toBeChecked();
    await expect(status).toHaveText(`${unmeasured.name} for your next suggestion.`);
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toHaveAttribute("aria-atomic", "true");
    await page.keyboard.press("Enter");
    const long = button(page, unmeasured), theme = button(page, { id: "system", name: "Theme" });
    await expect(long).toBeFocused();
    await expect(group).toBeHidden();
    await expect(presence).toBeVisible();
    expect(await measure()).toEqual(before);
    expect(before.width).toBe(width);
    await expect(header.getByText("Saved", { exact: true })).toBeVisible();
    const [modelBox, themeBox, titleBox, markBox] = await Promise.all([
      long.boundingBox(), theme.boundingBox(), header.getByRole("button", { name: /^Document,/ }).boundingBox(),
      header.getByRole("link", { name: "Chiri", exact: true }).boundingBox(),
    ]);
    expect(modelBox!.y).toBeCloseTo(themeBox!.y, 0);
    expect(modelBox!.x + modelBox!.width).toBeLessThan(themeBox!.x);
    if (width === 360) {
      expect(titleBox!.y).toBeGreaterThan(modelBox!.y);
      const touch = await long.evaluate(modelButton => {
        const banner = modelButton.closest("header")!, folio = banner.querySelector<HTMLElement>("[data-connection]")!;
        const keys = [modelButton, banner.querySelector("button[aria-haspopup=dialog]")!, banner.querySelector(".wordmark")!,
          [...banner.querySelectorAll(".menu-button")].find(key => key.textContent === "Theme")!];
        const measureTargets = () => {
          const bottom = banner.getBoundingClientRect().bottom;
          const heights = keys.map(() => new Uint8Array(innerWidth));
          const squares: ({ x: number; top: number } | null)[] = keys.map(() => null);
          let overlaps = 0, spill = 0;
          for (let y = 0; y + 0.5 < bottom + 44; y++) {
            const runs = keys.map(() => 0);
            for (let x = 0; x < innerWidth; x++) {
              const stack = document.elementsFromPoint(x + 0.5, y + 0.5);
              const hits = keys.filter(key => stack.includes(key));
              if (hits.length > 1) overlaps++;
              if (hits.length && y + 0.5 >= bottom) spill++;
              keys.forEach((key, i) => {
                runs[i] = hits.length === 1 && hits[0] === key ? runs[i]! + 1 : 0;
                const column = heights[i]!;
                column[x] = runs[i]! >= 44 ? column[x]! + 1 : 0;
                if (column[x] === 44 && !squares[i]) squares[i] = { x: x - 21, top: y - 43 };
              });
            }
          }
          return { overlaps, spill, squares, bottom };
        };
        const withFolio = measureTargets();
        // Shared storage can have no presence line. Exercise that footprint without a database.
        folio.hidden = true;
        const withoutFolio = measureTargets();
        folio.hidden = false;
        return { withFolio, withoutFolio };
      });
      expect(touch.withoutFolio.bottom).toBeLessThan(touch.withFolio.bottom);
      for (const layout of [touch.withFolio, touch.withoutFolio]) {
        expect(layout).toMatchObject({ overlaps: 0, spill: 0 });
        expect(layout.squares).not.toContain(null);
      }
      const target = touch.withFolio.squares[0]!;
      await page.touchscreen.tap(target.x, target.top + 4);
      await expect(radio(page, unmeasured)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(long).toBeFocused();
    } else expect(titleBox!.y).toBeCloseTo(modelBox!.y, 0);
    expect(markBox!.x).toBeLessThan(modelBox!.x);

    await page.keyboard.press("Tab");
    await expect(theme).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(long).toBeFocused();
    await page.mouse.move(1, 200);
    const rest = await long.evaluate(el => getComputedStyle(el).borderColor);
    await long.hover();
    await expect(long).not.toHaveCSS("border-color", rest);
    await page.mouse.down();
    await expect(long).not.toHaveCSS("box-shadow", "none");
    await page.mouse.up();
    await expect(radio(page, unmeasured)).toBeFocused();
    const slip = (await group.boundingBox())!;
    expect(slip.x).toBeGreaterThanOrEqual(0);
    expect(slip.x + slip.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Space");
    await expect(radio(page, unmeasured)).toBeChecked();
    await radio(page, flash).locator("..").click();
    await expect(radio(page, flash)).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(button(page, flash)).toBeFocused();
    await expect(group).toBeHidden();
    await expect(status).toHaveText(`${flash.name} for your next suggestion.`);
    expect(await changes.jsonValue()).toEqual([`${unmeasured.name} for your next suggestion.`, `${flash.name} for your next suggestion.`]);
    await changes.dispose();
  });
});
