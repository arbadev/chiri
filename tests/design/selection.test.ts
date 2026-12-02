import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";
import { themes } from "../../src/design/themes";

const css = ["design/tokens.css", "design/base.css", "adapters/inbound/editor/editor-surface.module.css"]
  .map(path => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8")).join("\n");
// The system look by day and by night, then every named theme against the opposite system scheme.
const looks: { theme?: string; colorScheme: "light" | "dark" }[] = [{ colorScheme: "light" }, { colorScheme: "dark" },
  ...themes.filter(theme => theme !== "system").map(theme => ({ theme, colorScheme: theme === "paper" || theme === "newsprint" ? "dark" as const : "light" as const }))];

it("selecting proof never replaces its ink, including unchanged words during refinement", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${css}</style>
      <article class="writing" data-session-state="generating"><p class="stale"><mark>keep <del>old</del></mark><ins>new</ins></p></article>
      <article class="writing" data-session-state="pending"><p><del>old</del><ins><strong>new</strong></ins></p>
        <ins><pre><code>new fence</code></pre></ins><p><del><code>old term</code></del></p></article>
      <span id="proof-wash" style="color: color-mix(in srgb, var(--selection-wash) 20%, transparent)"></span>`);
    const desks: string[] = [];
    for (const look of looks) {
      await page.emulateMedia({ colorScheme: look.colorScheme });
      desks.push(await page.evaluate(theme => {
        if (theme) document.documentElement.dataset.theme = theme;
        return getComputedStyle(document.body).backgroundColor;
      }, look.theme));
      const inks = await page.evaluate(() => [...document.querySelectorAll(".stale :is(mark, ins, del)")].map(el => {
        const selected = getComputedStyle(el, "::selection");
        return [getComputedStyle(el).color, selected.color, selected.backgroundColor];
      }));
      for (const [normal, selected, wash] of inks) {
        expect(selected).toBe(normal);
        expect(wash).toMatch(/^rgba\(.+, 0\.\d+\)$/);
      }
      const tracking = await page.evaluate(() => [...document.querySelectorAll('[data-session-state="pending"] :is(ins, del, strong)')].map(el => {
        const selection = getComputedStyle(el, "::selection");
        return selection.backgroundColor === getComputedStyle(document.querySelector("#proof-wash")!).color && selection.color === getComputedStyle(el).color;
      }));
      expect(tracking).toEqual([true, true, true, true, true]);
      const codeGrounds = await page.locator(".writing :is(ins, del) :is(code, pre)").evaluateAll(nodes => nodes.map(el => getComputedStyle(el).backgroundColor));
      expect(codeGrounds).toEqual(Array(3).fill("rgba(0, 0, 0, 0)"));
    }
    // A named theme wins over the system: Paper under a dark system is the day desk, Slate under a light one the night desk.
    const [day, night, paper, slate, ...added] = desks;
    expect([paper, slate]).toEqual([day, night]);
    expect(new Set([day, night, ...added]).size).toBe(2 + added.length);
  } finally { await browser.close(); }
});
