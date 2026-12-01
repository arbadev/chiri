import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

it("selecting proof never replaces its ink, including unchanged words during refinement", async () => {
  const css = ["design/tokens.css", "design/base.css", "adapters/inbound/editor/editor-surface.module.css"]
    .map(path => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8")).join("\n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${css}</style>
      <article class="writing" data-session-state="generating"><p class="stale"><mark>keep <del>old</del></mark><ins>new</ins></p></article>
      <article class="writing" data-session-state="pending"><p><del>old</del><ins><strong>new</strong></ins></p>
        <ins><pre><code>new fence</code></pre></ins><p><del><code>old term</code></del></p></article>
      <span id="proof-wash" style="color: color-mix(in srgb, var(--selection-wash) 20%, transparent)"></span>`);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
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
  } finally { await browser.close(); }
});
