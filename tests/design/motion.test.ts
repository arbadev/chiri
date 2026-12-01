import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

it("reduced motion removes the bar and diff entrances and all control transitions", async () => {
  const css = ["tokens", "base"].map(name => readFileSync(new URL(`../../src/design/${name}.css`, import.meta.url), "utf8")).join("\n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    await page.setContent(`<style>${css}</style><div class="action-bar"><input><button>Ask</button></div><p><mark>a</mark><del>b</del><ins>c</ins></p>`);
    const read = () => page.evaluate(() => ({
      marks: [...document.querySelectorAll(".action-bar, mark, del, ins")].map(el => getComputedStyle(el).animationName),
      controls: [...document.querySelectorAll("input, button")].map(el => getComputedStyle(el).transitionDuration),
    }));
    const regular = await read();
    expect(regular.marks.every(name => name !== "none")).toBe(true);
    expect(regular.controls.every(value => parseFloat(value) > 0)).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await read()).toEqual({ marks: Array(4).fill("none"), controls: ["0s", "0s"] });
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  } finally {
    await browser.close();
  }
});
