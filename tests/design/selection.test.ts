import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

it("selecting proof never replaces its ink, including unchanged words during refinement", async () => {
  const css = ["design/tokens.css", "design/base.css", "adapters/inbound/editor/editor-surface.module.css"]
    .map(path => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8")).join("\n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${css}</style><article class="writing" data-session-state="generating"><p class="stale"><mark>keep <del>old</del></mark><ins>new</ins></p></article>`);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const inks = await page.evaluate(() => [...document.querySelectorAll("mark, ins, del")].map(el => {
        const selected = getComputedStyle(el, "::selection");
        return [getComputedStyle(el).color, selected.color, selected.backgroundColor];
      }));
      for (const [normal, selected, wash] of inks) {
        expect(selected).toBe(normal);
        expect(wash).toMatch(/^rgba\(.+, 0\.\d+\)$/);
      }
    }
  } finally { await browser.close(); }
});
